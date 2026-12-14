// v1.1.5 - MỞ TRANG FACEBOOK NHANH + CHỊU LỖI.
//
// Bản cũ: page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 }). Facebook giữ kết nối / chạy script rất lâu nên sự
// kiện DOMContentLoaded có khi tới chậm hoặc không bao giờ tới -> chờ ĐỦ 60 giây rồi mới báo lỗi, và không thử lại
// (nhật ký 10/12/2026: nhiều lần "page.goto: Timeout 60000ms exceeded", 37 Page chạy > 3 tiếng).
// Cách mới:
//  - goto chỉ chờ tới lúc trình duyệt NHẬN phản hồi đầu tiên ('commit'), rồi tự kiểm tra vùng nội dung đã có chữ chưa
//    (thường 2-5 giây) -> đọc ngay, không chờ Facebook tải hết mọi thứ.
//  - Quá hạn (mặc định 25 giây) -> dừng tải (window.stop), về trang trắng, thử lại 1 lần. Vẫn lỗi mới báo lỗi.
//  - Chặn ảnh / video bằng CDP (Network.setBlockedURLs) thay cho page.route('**/*'): page.route làm Playwright TẮT bộ nhớ
//    đệm (cache) của trình duyệt -> MỖI lần mở trang lại tải lại vài MB JavaScript của Facebook (rất chậm, dễ quá hạn).
import { config } from './common.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Lỗi mạng / quá hạn tạm thời (thử lại được). */
export const isTransientNavError = (e) =>
  /Timeout \d+ms exceeded|ERR_TIMED_OUT|ERR_CONNECTION_(RESET|CLOSED|TIMED_OUT|ABORTED)|ERR_NETWORK_CHANGED|ERR_INTERNET_DISCONNECTED|ERR_HTTP2|ERR_EMPTY_RESPONSE|ERR_ABORTED|frame was detached|Navigation .*(interrupted|aborted)/i.test(
    String(e?.message ?? e ?? ''),
  );

/** Dòng đầu của lỗi, gọn cho nhật ký. */
export const shortError = (e) => String(e?.message ?? e ?? '').split('\n')[0].slice(0, 200);

/**
 * Trang đã có nội dung đọc được chưa. Trả true / false; trang giả trong test trả object -> coi như sẵn sàng.
 *
 * v1.1.8: bản cũ chỉ nhìn CHỮ (vùng chính > 150 ký tự, hoặc tải xong + > 300 ký tự). Tab Reels / Video là LƯỚI ẢNH (ảnh bị chặn
 * -> gần như không có chữ) và Facebook đẩy HTML dần nên document.readyState = 'loading' rất lâu -> trang ĐÃ có đủ reel mà bot vẫn
 * coi là "chưa hiện nội dung", chờ 12 giây, XOÁ trang rồi tải lại (nhật ký 11/12: "tải chậm ... thử lại" 2-5 lần / Page, 147-251
 * giây / Page). Nay sẵn sàng khi có 1 trong các dấu hiệu: link reel / video / bài viết, vùng chính có >= 4 link, vùng chính có
 * chữ, hoặc trang đã tải xong có chữ.
 */
export async function isContentReady(page) {
  const r = await page
    .evaluate(() => {
      const mainEl = document.querySelector('main, [role="main"]');
      const main = (mainEl?.innerText || '').trim().length;
      const body = (document.body?.innerText || '').trim().length;
      const mainLinks = mainEl ? mainEl.querySelectorAll('a[href]').length : 0;
      const targets = document.querySelectorAll('a[href*="/reel/"], a[href*="/videos/"], a[href*="/watch/?v="], a[href*="/posts/"], a[href*="story_fbid"], a[href*="/photo"]').length;
      return targets >= 2 || mainLinks >= 4 || main > 150 || (document.readyState !== 'loading' && body > 300);
    })
    .catch(() => null);
  return r !== false;
}

/** Trang có CHÚT nội dung (không trắng hẳn): có vùng chính, hoặc có chữ. Trang giả trong test: theo isContentReady. */
export async function hasSomeContent(page) {
  const r = await page
    .evaluate(() => !!document.querySelector('main, [role="main"]') || (document.body?.innerText || '').trim().length > 80)
    .catch(() => null);
  return r !== false;
}

/** Chờ tối đa `maxMs` tới khi trang có nội dung. Trả true nếu sẵn sàng. */
export async function waitForReady(page, maxMs = 12000, stepMs = 400) {
  const until = Date.now() + maxMs;
  for (;;) {
    if (await isContentReady(page)) return true;
    if (Date.now() >= until) return false;
    await sleep(stepMs);
  }
}

/** Dừng tải trang đang kẹt + về trang trắng (để lần mở sau không bị trang cũ chặn). */
export async function resetPage(page) {
  await page.evaluate(() => window.stop()).catch(() => {});
  await page.goto('about:blank', { timeout: 5000 }).catch(() => {});
}

/** Lỗi mở trang sau khi đã thử lại. `transient` = quá hạn / lỗi mạng (không phải link sai). */
export class NavError extends Error {
  constructor(message, { transient = true, attempts = 1 } = {}) {
    super(message);
    this.transient = transient;
    this.attempts = attempts;
  }
}

/**
 * Mở `url`, chờ nội dung (tối đa `readyMs`). Quá hạn / lỗi mạng / trang trống quá lâu -> dừng tải, thử lại (tối đa `retries` lần).
 * Trả { attempts, ready, ms }. `ready = false` khi lần thử cuối vẫn chưa thấy nội dung (vẫn trả về để người gọi chẩn đoán).
 * `stats` (tuỳ chọn) được cộng dồn: navs, retries, timeouts.
 */
export async function openUrl(page, url, { timeoutMs = config.navTimeoutSeconds * 1000, readyMs = 12000, retries = 1, log = null, label = 'Trang', stats = null } = {}) {
  const t0 = Date.now();
  let lastErr = null;
  for (let attempt = 0; attempt <= retries; attempt++) {
    if (stats) stats.navs = (stats.navs ?? 0) + 1;
    try {
      await page.goto(url, { waitUntil: 'commit', timeout: timeoutMs });
      const ready = await waitForReady(page, readyMs);
      if (ready || attempt === retries) return { attempts: attempt + 1, ready, ms: Date.now() - t0 };
      // v1.1.8: trang CÓ nội dung (chỉ chưa thấy dấu hiệu quen thuộc) -> đọc luôn, KHÔNG xoá trang tải lại (bản cũ tải lại mất
      // thêm 15-25 giây mà lần sau thường y hệt). Chỉ tải lại khi trang trắng hẳn.
      if (await hasSomeContent(page)) return { attempts: attempt + 1, ready: false, ms: Date.now() - t0 };
      lastErr = new Error(`trang trắng sau ${Math.round(readyMs / 1000)} giây`);
    } catch (e) {
      lastErr = e;
      if (!isTransientNavError(e)) throw new NavError(shortError(e), { transient: false, attempts: attempt + 1 });
      if (stats) stats.timeouts = (stats.timeouts ?? 0) + 1;
    }
    if (attempt < retries) {
      if (stats) stats.retries = (stats.retries ?? 0) + 1;
      log?.(`  ~ ${label} tải chậm (${shortError(lastErr)}) -> dừng tải, thử lại...`);
      await resetPage(page);
      await sleep(1000 + Math.random() * 1500);
    }
  }
  await resetPage(page);
  throw new NavError(`${shortError(lastErr)} (đã thử ${retries + 1} lần, ${Math.round((Date.now() - t0) / 1000)} giây)`, { transient: true, attempts: retries + 1 });
}

/** Mẫu link ảnh / video / font bị chặn khi quét (không cần cho số liệu). */
export const BLOCKED_URL_PATTERNS = [
  '*.jpg*',
  '*.jpeg*',
  '*.png*',
  '*.gif*',
  '*.webp*',
  '*.heic*',
  '*.mp4*',
  '*.m4a*',
  '*.m4v*',
  '*.webm*',
  '*.woff*',
  '*.ttf*',
  '*.otf*',
  '*://video*.fbcdn.net/*',
  '*://*.fbcdn.net/*/v/t*',
];

/**
 * Chặn tải ảnh / video / font. Ưu tiên CDP (giữ nguyên cache của trình duyệt); trình duyệt không hỗ trợ -> page.route như bản cũ.
 * Trả hàm gỡ chặn.
 */
export async function blockHeavyResources(page) {
  try {
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Network.enable');
    await cdp.send('Network.setBlockedURLs', { urls: BLOCKED_URL_PATTERNS });
    return async () => {
      await cdp.send('Network.setBlockedURLs', { urls: [] }).catch(() => {});
      await cdp.detach().catch(() => {});
    };
  } catch {
    const handler = (route) => {
      const t = route.request().resourceType();
      return t === 'image' || t === 'media' || t === 'font' ? route.abort() : route.continue();
    };
    await page.route('**/*', handler);
    return () => page.unroute('**/*', handler).catch(() => {});
  }
}

/** Bỏ dấu, chữ thường, chỉ giữ chữ + số -> so tên Page. */
export const normName = (s) =>
  String(s ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/gi, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

/**
 * Tên Page trên Facebook có KHỚP tên trong Workbase không (link Page trỏ nhầm sang Page khác?).
 * Khớp nếu 1 tên chứa tên kia, hoặc >= 1/2 số từ (của tên ngắn hơn) trùng nhau. Thiếu 1 trong 2 tên -> coi như khớp.
 */
export function namesMatch(a, b) {
  const x = normName(a);
  const y = normName(b);
  if (!x || !y) return true;
  // Chứa nguyên CỤM TỪ (không so chuỗi con: "a" không được coi là khớp "tiem vang").
  if (` ${x} `.includes(` ${y} `) || ` ${y} `.includes(` ${x} `)) return true;
  const wx = new Set(x.split(' '));
  const wy = new Set(y.split(' '));
  const [small, big] = wx.size <= wy.size ? [wx, wy] : [wy, wx];
  let same = 0;
  for (const w of small) if (big.has(w)) same++;
  return same * 2 >= small.size;
}

/**
 * Tiêu đề tab -> tên Page: bỏ số thông báo đầu tiêu đề "(5) ", "(20+) ", "(99+) " và đuôi " | Facebook". Chỉ còn "Facebook" / rỗng
 * -> null. (v1.2.3: trước chỉ bỏ "(5)", tiêu đề "(20+) Facebook" thành tên Page "(20+)" -> cảnh báo sai "trỏ nhầm Page" mọi Page.)
 */
export function nameFromTitle(title) {
  const t = String(title || '')
    .replace(/^\(\d+\+?\)\s*/, '')
    .replace(/\s*\|\s*Facebook\s*$/i, '')
    .trim();
  return t && t.toLowerCase() !== 'facebook' ? t.slice(0, 120) : null;
}

/** Tên đọc được nhưng không phải tên Page (chỉ là số thông báo / chữ Facebook) -> bỏ, không so khớp. */
export const bogusPageName = (n) => !n || /^\(?\d+\+?\)?$/.test(String(n).trim()) || /^(\(\d+\+?\)\s*)?facebook$/i.test(String(n).trim());

/** Tên Page đang mở (h1 vùng nội dung chính, thiếu thì lấy tiêu đề tab). null = không đọc được. */
export async function pageNameOf(page) {
  const r = await page
    .evaluate(() => {
      const outside = '[role="dialog"], [role="navigation"], [role="banner"], [role="complementary"]';
      const h1 = [...document.querySelectorAll('[role="main"] h1, h1')].find((e) => !e.closest(outside) && (e.innerText || '').trim());
      return { h1: (h1?.innerText || '').trim(), title: document.title || '' };
    })
    .catch(() => null);
  if (!r || typeof r !== 'object') return null;
  const name = r.h1 && !bogusPageName(r.h1) ? r.h1.slice(0, 120) : nameFromTitle(r.title);
  return name && !bogusPageName(name) ? name : null;
}
