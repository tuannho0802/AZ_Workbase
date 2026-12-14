// Đọc số liệu 1 Page Facebook bằng trình duyệt đã đăng nhập tài khoản theo dõi Page.
// Cách đọc (đã kiểm tra thực tế 26-27/11/2026 trên Page GIÁ VÀNG):
//  - Tab Video của Page: link từng video + số view làm tròn ("1,8K lượt xem") + follower ("849 người theo dõi").
//  - Trang /reel/<id>/: giờ đăng chính xác (publish_time trong script của trang), like và bình luận (aria-label).
//  - Danh sách video KHÔNG chắc theo thứ tự thời gian (Page có thể ghim video cũ lên đầu) -> mở từng video để lấy giờ đăng.
//  - 01/12/2026: Facebook để Reels ở tab RIÊNG (sk=reels_tab / /reels/). Page đăng chủ yếu Reels thì tab Video trống
//    -> bot cũ chỉ đọc tab Video nên ra "0 clip" và không tạo bài đăng nào. Giờ đọc CẢ tab Reels lẫn tab Video, gộp theo id.
//  - 01/12/2026 (bản quét NHANH): không mở từng reel nữa. Đọc JSON trang đã nhận (HTML ban đầu + phản hồi /api/graphql/
//    khi cuộn - xem fb-data.mjs), cuộn tới khi qua mốc thời gian cần quét thì dừng, chỉ mở reel khi dữ liệu thiếu.
//    Chỉ ĐỌC (lắng nghe trình duyệt), không gửi request riêng, không bấm gì. Không dùng class CSS (bị mã hoá, đổi liên tục):
//    DOM chỉ dựa vào link /reel/<id>, /videos/<id>, aria-label và chữ hiển thị.
import { config } from './common.mjs';
import { FIELD_KEYS, harvestPostTexts, harvestTexts, mayHavePostData, mayHaveVideoData, nearestEngagement } from './fb-data.mjs';
import { aboutTabUrl, BARE_COUNT_RE, pageFeedUrl, pageIdOf, parseCount, postIdFromUrl, postUrl, reelsTabUrl, videoIdFromUrl, videosTabUrl, postRefFromUrl, cleanPhotoUrl } from './kpi-time.mjs';
import { pickFollowers } from './followers.mjs';
import { createdDateIn } from './page-age.mjs';
import { HOW_TO_LOGIN } from './paths.mjs';
import { blockHeavyResources, openUrl, pageNameOf, shortError } from './nav.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// v1.1.5: nghỉ ngắn hơn giữa 2 lần mở reel / bài (1-2,5 giây, trước 1,5-4 giây) - vẫn đủ giống người xem.
const humanPause = () => sleep(1000 + Math.random() * 1500);

/** Phiên Facebook không dùng được: `kind` = 'logged_out' (bị đăng xuất) | 'checkpoint' (Facebook bắt xác minh / captcha / khoá). */
export class NotLoggedInError extends Error {
  constructor(message, kind = 'logged_out') {
    super(message);
    this.kind = kind;
  }
}

/**
 * v1.1.7 - Facebook GIỚI HẠN TỐC ĐỘ ("You're Temporarily Blocked - It looks like you were misusing this feature by going too
 * fast"): không phải phiên hỏng, chỉ cần CHẬM LẠI. kind = 'throttled' (kế thừa NotLoggedInError để mọi chỗ đang ném lỗi phiên
 * lên trên đều ném lỗi này lên - người gọi giảm số tab, nghỉ rồi quét lại Page đó, KHÔNG ghi số liệu thiếu).
 */
export class ThrottledError extends NotLoggedInError {
  constructor(message) {
    super(message, 'throttled');
  }
}
/**
 * v1.1.8 - TRÌNH DUYỆT BỊ ĐÓNG / SẬP giữa lượt (nhật ký 11/12: từ 10:54:59 mọi Page báo "Target page, context or browser has been
 * closed" -> 33 Page lỗi trong 4 phút vì bot vẫn dùng trình duyệt đã chết). Kế thừa NotLoggedInError để mọi chỗ đang ném lỗi phiên lên
 * trên đều ném lỗi này lên; runScan mở lại trình duyệt rồi quét lại Page dở.
 */
export class BrowserClosedError extends NotLoggedInError {
  constructor(message) {
    super(message, 'browser_closed');
  }
}
export const isBrowserClosedError = (e) =>
  e instanceof BrowserClosedError ||
  /Target page, context or browser has been closed|Target closed|Browser has been closed|browser has disconnected|Session closed|Browser closed|Protocol error.*(Target|Session) closed|has been closed/i.test(
    String(e?.message ?? e ?? ''),
  );
/** Lỗi phiên / bị chặn / trình duyệt chết -> ném lên (không coi là lỗi riêng của 1 tab / 1 reel). */
export function rethrowFatal(e) {
  if (e instanceof NotLoggedInError) throw e;
  if (isBrowserClosedError(e)) throw new BrowserClosedError(`Trình duyệt bị đóng / sập: ${String(e?.message ?? e).split('\n')[0].slice(0, 160)}`);
}
export const THROTTLE_TEXT_RE =
  /temporarily blocked|going too fast|misusing this feature|tạm thời bị chặn|bạn đã bị chặn tạm thời|sử dụng tính năng này quá nhanh|dùng tính năng này quá nhanh|quá nhanh nên bạn/i;

/** URL / chữ trên trang cho thấy Facebook đang bắt xác minh (checkpoint, captcha, 2 lớp, tài khoản bị khoá / hạn chế). */
export const CHECKPOINT_URL_RE = /\/checkpoint\/|two_step_verification|\/two_factor|\/captcha|\/confirmemail|\/disabled\/|\/suspended/i;
export const CHECKPOINT_TEXT_RE =
  /xác (minh|nhận) (danh tính|đó là bạn|tài khoản)|confirm (your identity|it'?s you)|security check|kiểm tra bảo mật|tài khoản (của bạn )?(đã )?bị (khoá|khóa|tạm khoá|tạm khóa|vô hiệu hoá|vô hiệu hóa|hạn chế)|your account (has been )?(locked|suspended|disabled|restricted)|we suspended your account|enter the characters you see|nhập (các )?ký tự bạn thấy|chúng tôi cần xác minh|could not validate your request|starting the flow from (the )?beginning|không thể xác thực yêu cầu/i;

/** Đọc nhanh trạng thái phiên của trang đang mở (không điều hướng). */
export async function sessionStateOf(page) {
  const url = page.url();
  if (CHECKPOINT_URL_RE.test(url)) return { status: 'checkpoint', detail: 'Facebook đang bắt xác minh tài khoản (checkpoint)', url };
  const info = await page
    .evaluate(() => ({
      loginForm: !!document.querySelector('form[action*="login"] input[name="email"], input[name="pass"]'),
      // Trang đang hiện video của Page -> chắc chắn không phải trang xác minh (tránh nhầm khi tiêu đề clip có chữ "bảo mật"...).
      videoLinks: document.querySelectorAll('a[href*="/reel/"], a[href*="/videos/"]').length,
      title: document.title || '',
      text: (document.body?.innerText || '').slice(0, 4000),
    }))
    .catch(() => ({ loginForm: false, videoLinks: 0, title: '', text: '' }));
  if (!info.videoLinks && CHECKPOINT_TEXT_RE.test(`${info.title}\n${info.text}`))
    return { status: 'checkpoint', detail: `Facebook đang bắt xác minh / captcha / khoá tài khoản ("${info.title.slice(0, 80)}")`, url };
  if (info.loginForm || /\/login/.test(url)) return { status: 'logged_out', detail: 'Facebook đã đăng xuất (trang hiện form đăng nhập)', url };
  return { status: 'ok', detail: '', url, title: info.title };
}

async function assertLoggedIn(page) {
  const head = await page.evaluate(() => `${document.title || ''}\n${(document.body?.innerText || '').slice(0, 1500)}`).catch(() => '');
  if (typeof head === 'string' && THROTTLE_TEXT_RE.test(head))
    throw new ThrottledError('Facebook tạm chặn vì thao tác quá nhanh ("Temporarily Blocked") - bot giảm tốc độ, nghỉ rồi quét lại.');
  const st = await sessionStateOf(page);
  if (st.status === 'ok') return;
  throw new NotLoggedInError(
    st.status === 'checkpoint'
      ? `${st.detail}. Mở Chromium (nút "Mở Chromium" / "Đăng nhập lại từ đầu" trong giao diện bot) để xác minh, hoặc đổi sang phiên dự phòng.`
      : `Facebook chưa đăng nhập trong trình duyệt của bot. Đăng nhập: ${HOW_TO_LOGIN}.`,
    st.status,
  );
}

/**
 * KIỂM TRA THẬT phiên đăng nhập: mở trang chủ Facebook bằng trình duyệt của bot và xem Facebook hiện gì.
 * Trả { status: 'ok'|'logged_out'|'checkpoint'|'error', detail, accountId, at, url }.
 */
export async function checkFacebookSession(page) {
  const at = new Date().toISOString();
  try {
    await openUrl(page, 'https://www.facebook.com/', { label: 'Trang chủ Facebook' });
    await sleep(2500);
    const st = await sessionStateOf(page);
    const cookies = await page.context().cookies('https://www.facebook.com').catch(() => []);
    const accountId = cookies.find((c) => c.name === 'c_user')?.value ?? null;
    if (st.status === 'ok' && !accountId) return { status: 'logged_out', detail: 'Không có cookie đăng nhập Facebook (c_user)', accountId, at, url: st.url };
    return { status: st.status, detail: st.detail, accountId, at, url: st.url };
  } catch (e) {
    return { status: 'error', detail: `Không mở được Facebook: ${String(e.message).split('\n')[0].slice(0, 200)}`, accountId: null, at };
  }
}

/**
 * Gắn bộ thu dữ liệu vào trang: lắng nghe phản hồi /api/graphql/ (và /ajax/) mà TRÌNH DUYỆT tự tải, gom số liệu video
 * theo id. `readHydration()` đọc thêm JSON nhúng sẵn trong HTML (<script type="application/json">).
 */
export function attachDataCollector(page) {
  const map = new Map();
  /** v1.1.1: số liệu BÀI VIẾT (id số + pfbid cùng trỏ về 1 object). */
  const postMap = new Map();
  const stats = {};
  let responses = 0;
  let matched = 0;
  const pending = new Set();
  const onResponse = (res) => {
    const url = res.url();
    if (!/\/api\/graphql\/|\/ajax\/|graphqlbatch/.test(url)) return;
    const p = res
      .text()
      .then((t) => {
        responses++;
        if (mayHaveVideoData(t)) {
          matched++;
          harvestTexts([t], map, stats);
        }
        if (mayHavePostData(t)) harvestPostTexts([t], postMap, stats);
      })
      .catch(() => {})
      .finally(() => pending.delete(p));
    pending.add(p);
  };
  page.on('response', onResponse);
  return {
    map,
    postMap,
    stats,
    info: () => ({ responses, matched, videos: map.size, posts: new Set(postMap.values()).size }),
    async readHydration() {
      const keys = [...FIELD_KEYS.time, ...FIELD_KEYS.views, 'post_id'];
      const texts = await page
        .evaluate(
          (ks) =>
            [...document.querySelectorAll('script[type="application/json"]')]
              .map((s) => s.textContent || '')
              .filter((t) => ks.some((k) => t.includes(`"${k}"`))),
          keys,
        )
        .catch(() => []);
      matched += texts.length;
      harvestTexts(texts, map, stats);
      harvestPostTexts(texts, postMap, stats);
    },
    async flush() {
      await Promise.allSettled([...pending]);
    },
    detach() {
      page.off('response', onResponse);
    },
  };
}

/** Id video theo thứ tự xuất hiện trên trang (chỉ dựa vào link, không dựa class). */
const domVideoIds = (page) =>
  page.evaluate(() => {
    const out = [];
    const seen = new Set();
    for (const a of document.querySelectorAll('a[href*="/videos/"], a[href*="/reel/"]')) {
      const m = a.href.match(/\/reel\/(\d+)/) || a.href.match(/\/videos\/(?:[^/?#]+\/)?(\d{6,})/);
      if (m && !seen.has(m[1])) {
        seen.add(m[1]);
        out.push(m[1]);
      }
    }
    return out;
  });

/** Chạy TRONG trang: chỉ GOM ứng viên follower, chọn số đúng Page ở followers.mjs. */
function collectFollowerCandidates() {
  const folRe = /người theo dõi|followers?/i;
  const textOf = (e) => (e.innerText || '').trim();
  const links = [...document.querySelectorAll('a[href*="followers"]')].map((a) => ({ href: a.href, text: textOf(a) })).filter((l) => folRe.test(l.text) && l.text.length < 80);
  // Phần đầu Page: khối cha GẦN NHẤT của tên Page (h1 trong vùng nội dung chính) có chữ follower.
  const outside = '[role="dialog"], [role="navigation"], [role="banner"], [role="complementary"]';
  const h1 = [...document.querySelectorAll('[role="main"] h1')].find((e) => !e.closest(outside) && textOf(e));
  let header = [];
  for (let el = h1?.parentElement, i = 0; el && i < 8 && el.getAttribute('role') !== 'main' && !header.length; el = el.parentElement, i++)
    header = [...el.querySelectorAll('a, span')].filter((e) => !e.closest(outside)).map(textOf).filter((t) => /\d/.test(t) && folRe.test(t) && t.length < 80);
  return { links, header };
}

/** Follower của Page đang mở (null = không chắc). */
async function readFollowers(page, pageUrl) {
  return pickFollowers(await page.evaluate(collectFollowerCandidates), [pageUrl, page.url()]);
}

/**
 * v1.0.9: mở mục "Minh bạch Trang" của Page -> follower hiện tại + NGÀY TẠO Page. `confirm`: tải lại trang đọc follower lần 2,
 * 2 lần khác nhau thì coi như không đọc được (dùng khi kiểm tra lại số đột biến).
 */
export async function readPageInfo(page, pageUrl, { confirm = false } = {}) {
  const url = aboutTabUrl(pageUrl);
  await openUrl(page, url, { label: 'Trang giới thiệu' });
  await sleep(2000);
  await assertLoggedIn(page);
  let followers = await readFollowers(page, url);
  const createdDate = createdDateIn(await page.evaluate(() => document.body?.innerText || ''));
  if (confirm && followers != null) {
    await openUrl(page, url, { label: 'Trang giới thiệu' });
    await sleep(2000);
    if ((await readFollowers(page, url)) !== followers) followers = null;
  }
  return { followers, createdDate };
}

/**
 * Mở 1 tab (Reels / Video) của Page và cuộn như người xem để trang tự nạp thêm. Trả danh sách {id, url, title, viewsText}
 * theo thứ tự trên trang + follower.
 * Có `collector` + `from`: cuộn THÔNG MINH - dừng khi video cũ nhất đã thấy đăng trước `from` (đã đủ khung cần quét),
 * hoặc 2 lượt cuộn liền không có video mới (hết danh sách). Tối đa `scrollRounds` lượt.
 */
export async function readVideosTab(page, tabUrl, scrollRounds = 4, { collector = null, from = null, log = null, label = 'Tab', navStats = null } = {}) {
  // v1.1.5: mở nhanh (không chờ Facebook tải hết), quá hạn thì dừng tải + thử lại 1 lần (xem nav.mjs).
  await openUrl(page, tabUrl, { log, label, stats: navStats });
  await sleep(collector ? 800 : 2000);
  await assertLoggedIn(page);
  await waitForContent(page, 5000);
  if (collector) await collector.readHydration();
  let lastCount = -1;
  let still = 0;
  let rounds = 0;
  /** Cuộn tới HẾT danh sách (2 lượt cuộn liền không có video mới) -> video cuối là video cũ nhất của Page. */
  let ended = false;
  for (let i = 0; i < scrollRounds; i++) {
    if (collector && from) {
      await collector.flush();
      const ids = await domVideoIds(page).catch(() => []);
      const times = ids.map((id) => collector.map.get(id)?.publishTime).filter(Boolean);
      // Danh sách có thể có vài video ghim ở đầu -> cần ít nhất 2 video cũ hơn mốc mới chắc đã cuộn qua khung giờ.
      if (times.filter((t) => t * 1000 < from.getTime()).length >= 2) break;
      if (ids.length === lastCount && ++still >= 2) {
        ended = true;
        break;
      }
      if (ids.length !== lastCount) still = 0;
      lastCount = ids.length;
    }
    await page.mouse.wheel(0, 2500);
    rounds++;
    await sleep((collector ? 1200 : 1800) + Math.random() * (collector ? 800 : 1200));
  }
  if (collector) await collector.flush();
  const result = await page.evaluate((bareCountSrc) => {
    const bareCount = new RegExp(bareCountSrc, 'i');
    const idOf = (href) => {
      const m = href.match(/\/reel\/(\d+)/) || href.match(/\/videos\/(?:[^/?#]+\/)?(\d{6,})/);
      return m ? m[1] : null;
    };
    const idsIn = (el) => new Set([...el.querySelectorAll('a[href*="/videos/"], a[href*="/reel/"]')].map((x) => idOf(x.href)).filter(Boolean));
    // Mỗi id có thể xuất hiện nhiều lần (khối "Phổ biến nhất" ở đầu + lưới video). Lấy lần có dòng "x lượt xem".
    const byId = new Map();
    for (const a of document.querySelectorAll('a[href*="/videos/"], a[href*="/reel/"]')) {
      const id = idOf(a.href.split('?')[0]);
      if (!id || byId.get(id)?.viewsText) continue;
      // Ô video = khối cha lớn nhất vẫn chỉ chứa đúng 1 video (dựa cấu trúc, KHÔNG dựa class).
      let tile = a;
      for (let i = 0; i < 12 && tile.parentElement && idsIn(tile.parentElement).size <= 1; i++) tile = tile.parentElement;
      // Chữ theo dòng + chữ của từng phần tử lá (biểu tượng ▶ và số lượt xem có thể nằm CÙNG dòng: "▶1,2K").
      const leafTexts = [...tile.querySelectorAll('span, div, a')]
        .filter((el) => !el.children.length)
        .map((el) => (el.textContent || '').trim());
      const lines = [...tile.innerText.split('\n'), ...leafTexts].map((s) => s.trim()).filter(Boolean);
      // Tab Video ghi "1,8K lượt xem"; ô Reels thường chỉ có con số (biểu tượng ▶ + "1,8K").
      const viewsText = lines.find((l) => /lượt xem|views?$/i.test(l)) || lines.find((l) => bareCount.test(l)) || null;
      const title = lines.find((l) => l.length > 3 && !/^\d+:\d+$/.test(l) && !bareCount.test(l) && !/lượt xem|views?$|trước$|ago$/i.test(l) && l !== '·') || null;
      const prev = byId.get(id);
      byId.set(id, { id, url: `https://www.facebook.com/reel/${id}/`, title: viewsText ? title : (prev?.title ?? title), viewsText });
    }
    return { videos: [...byId.values()] };
  }, BARE_COUNT_RE.source);
  return { ...result, followers: await readFollowers(page, tabUrl), pageName: await pageNameOf(page), scrollRounds: rounds, ended };
}

/**
 * Mở 1 reel, đọc giờ đăng (giây Unix) + 3 thành phần tương tác: cảm xúc (reaction), bình luận, chia sẻ (+ lượt xem nếu có).
 * Thứ tự ưu tiên mỗi số: JSON trong script của trang (gần id reel nhất - xem `nearestEngagement`) -> aria-label nút
 * (Thích / Bình luận / Chia sẻ) -> chữ hiển thị cạnh nút trên thanh tương tác của reel. Không dựa class CSS.
 * Trả thêm `likes/comments/shares` dạng số (null = không đọc được) và `loaded` = trang reel đã tải đúng (có giờ đăng / số).
 */
export async function readVideo(page, id, { url = null, lenient = false, log = null, navStats = null, quick = false } = {}) {
  // v1.1.9 - quick: chỉ mở để lấy THÊM số (giờ đăng đã có) -> chờ tối đa 6 giây, không thử lại; lỗi thì người gọi dùng số trong danh sách
  // (nhật ký 11/12: mở reel TB 11 giây, có lần 40 giây vì chờ + tải lại).
  await openUrl(page, url || `https://www.facebook.com/reel/${id}/`, { log, label: lenient ? `Bài ${id}` : `Reel ${id}`, readyMs: quick ? 6000 : 8000, retries: quick ? 0 : 1, stats: navStats });
  // v1.1.5: chờ tới khi script của trang có id reel (thường < 1 giây sau khi có nội dung) thay vì nghỉ cứng 3 giây.
  for (let waited = 0; waited < (quick ? 2400 : 4000); waited += 400) {
    const has = await page.evaluate((vid) => [...document.scripts].some((s) => (s.textContent || '').includes(vid)), id).catch(() => null);
    if (has !== false && waited >= 400) break;
    await sleep(400);
  }
  await assertLoggedIn(page);
  const raw = await page.evaluate(({ vid, lenient }) => {
    const allScripts = [...document.scripts].map((s) => s.textContent || '');
    let scripts = allScripts.filter((t) => t.includes(vid));
    // Bài viết mở bằng link pfbid...: script trang thường chỉ ghi id số -> lấy script có post_id / creation_time.
    if (!scripts.length && lenient) scripts = allScripts.filter((t) => t.includes('"post_id"') || t.includes('creation_time'));
    const src = scripts.join('\n');
    const idPos = [...src.matchAll(new RegExp(vid, 'g'))].map((m) => m.index);
    let best = null;
    for (const m of src.matchAll(/publish_time\\*"?:(\d{10})/g)) {
      const dist = idPos.length ? Math.min(...idPos.map((i) => Math.abs(i - m.index))) : 0;
      if (!best || dist < best.dist) best = { t: Number(m[1]), dist };
    }
    const COUNT = '([\\d.,]+\\s*(?:K|N|Tr|M|triệu|nghìn)?)';
    const labels = [...document.querySelectorAll('[aria-label]')].map((e) => e.getAttribute('aria-label') || '');
    // aria-label kiểu "Thích, 12 cảm xúc" / "12 lượt chia sẻ" / "Comment, 5 comments".
    const fromLabels = (re) => {
      for (const l of labels) {
        const m = l.match(re);
        if (m) return m[1];
      }
      return null;
    };
    // Thanh tương tác của reel: nút có aria-label đúng bằng "Thích"/"Bình luận"/"Chia sẻ", con số nằm cạnh nút
    // (trong nút hoặc phần tử anh em). Lấy chữ chỉ gồm con số gần nhất.
    const numRe = /^[\d.,]+\s*(K|N|Tr|M)?$/i;
    const fromButton = (nameRe) => {
      for (const el of document.querySelectorAll('[aria-label]')) {
        if (!nameRe.test((el.getAttribute('aria-label') || '').trim())) continue;
        let box = el;
        for (let i = 0; i < 3 && box; i++, box = box.parentElement) {
          const t = [...box.querySelectorAll('span, div')]
            .filter((x) => !x.children.length)
            .map((x) => (x.textContent || '').trim())
            .find((x) => numRe.test(x));
          if (t) return t;
        }
      }
      return null;
    };
    const body = document.body.innerText || '';
    const fromText = (re) => body.match(re)?.[1] ?? null;
    const viewsM = body.match(new RegExp(COUNT + '\\s*(?:lượt xem|views)', 'i'));
    return {
      scripts: scripts.map((t) => (t.length > 3_000_000 ? '' : t)).filter(Boolean),
      publishTime: best ? best.t : null,
      likesText:
        fromLabels(new RegExp(COUNT + '\\s*(?:cảm xúc|reactions?)', 'i')) ||
        fromButton(/^(Thích|Like|Cảm xúc|React)$/i),
      commentsText:
        fromLabels(new RegExp(COUNT + '\\s*(?:bình luận|comments?)', 'i')) ||
        fromButton(/^(Bình luận|Comment)$/i) ||
        fromText(new RegExp(COUNT + '\\s*(?:bình luận|comments?)\\b', 'i')),
      sharesText:
        fromLabels(new RegExp(COUNT + '\\s*(?:lượt chia sẻ|chia sẻ|shares?)', 'i')) ||
        fromButton(/^(Chia sẻ|Share)$/i) ||
        fromText(new RegExp(COUNT + '\\s*(?:lượt chia sẻ|shares?)\\b', 'i')),
      viewsText: viewsM ? viewsM[1] : null,
    };
  }, { vid: id, lenient });
  const joined = raw.scripts.join('\n');
  // Mở bằng pfbid: neo vào post_id số đầu tiên trong script (bài đang mở nằm ở đầu trang).
  const anchor = lenient && !joined.includes(id) ? (joined.match(/"post_id":"(\d{6,})"/)?.[1] ?? id) : id;
  const fromJson = nearestEngagement(joined, anchor);
  const jsonScripts = raw.scripts.filter((t) => t.trim().startsWith('{'));
  const harvested = (lenient ? harvestPostTexts(jsonScripts) : harvestTexts(jsonScripts)).get(anchor) ?? {};
  const publishTime = raw.publishTime ?? fromJson.publishTime ?? harvested.publishTime ?? null;
  const pick = (json, text, h) => json ?? parseCount(text) ?? h ?? null;
  const likes = pick(fromJson.likes, raw.likesText, harvested.likes);
  const comments = pick(fromJson.comments, raw.commentsText, harvested.comments);
  let shares = pick(fromJson.shares, raw.sharesText, harvested.shares);
  const loaded = publishTime != null || likes != null || comments != null;
  // Facebook ẩn con số khi reel CHƯA có lượt chia sẻ nào (nút "Chia sẻ" trơn). Trang đã tải đúng mà không có số -> 0.
  if (shares == null && loaded) shares = 0;
  return {
    publishTime,
    likesText: raw.likesText,
    commentsText: raw.commentsText,
    sharesText: raw.sharesText,
    viewsText: raw.viewsText,
    views: harvested.views ?? null,
    title: harvested.title ?? null,
    likes,
    comments,
    shares,
    loaded,
  };
}

/**
 * v1.1.3 - Page kiểu mới (profile.php?id=...) tải nội dung chậm: tiêu đề còn trống ("| Facebook") khi bot đọc -> thấy 0 video / 0 bài.
 * Chờ tối đa `maxMs` tới khi vùng nội dung chính có chữ. Chỉ chờ khi trang TRẢ LỜI RÕ là chưa có nội dung (false).
 */
async function waitForContent(page, maxMs = 8000) {
  for (let waited = 0; waited < maxMs; waited += 1000) {
    const ready = await page.evaluate(() => (document.querySelector('main, [role="main"]')?.innerText || '').trim().length > 150).catch(() => null);
    if (ready !== false) return waited > 0;
    await sleep(1000);
  }
  return true;
}

/**
 * v1.1.3 - bài viết lấy từ DỮ LIỆU TRANG khi DOM không cho thấy bài nào (Page kiểu mới không có role="article").
 * Chỉ nhận bài có giờ đăng; Page có id số (profile.php?id=) thì bỏ bài có chủ bài là người / Page khác.
 */
export function postsFromData(postMap, pageUrl) {
  const pid = pageIdOf(pageUrl);
  const seen = new Set();
  const out = [];
  for (const f of postMap.values()) {
    if (seen.has(f)) continue;
    seen.add(f);
    if (!f.publishTime) continue;
    if (pid && f.owners?.length && !f.owners.includes(pid)) continue;
    out.push({ key: f.id, ids: [...f.ids], facts: f, href: postUrl(pageUrl, f.ids.find((x) => x.startsWith('pfbid')) ?? f.ids[0]), photo: false, photoId: null });
  }
  return out.sort((a, b) => b.facts.publishTime - a.facts.publishTime);
}

/**
 * v1.1.2 - CHẨN ĐOÁN: bot thực sự đang thấy gì trên trang (khi đọc ra 0 video / 0 bài). Chỉ đếm cấu trúc + 100 ký tự đầu của
 * trang, không lưu nội dung Facebook. Trả null nếu trang không đọc được.
 */
export async function describePageView(page) {
  return page
    .evaluate(() => {
      const count = (sel) => document.querySelectorAll(sel).length;
      const arts = [...document.querySelectorAll('[role="article"]')];
      return {
        url: location.href.slice(0, 160),
        title: (document.title || '').slice(0, 80),
        text: (document.body?.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 100),
        articles: arts.length,
        reelLinks: count('a[href*="/reel/"]'),
        videoLinks: count('a[href*="/videos/"]'),
        postLinks: count('a[href*="/posts/"], a[href*="story_fbid="]'),
        photoLinks: count('a[href*="/photo"]'),
        postPhotoLinks: count('a[href*="set=pcb."]'),
        agoLinks: [...document.querySelectorAll('a[role="link"]')].filter((a) => /^(\d+\s*(s|m|h|d|w|y|giây|phút|giờ|ngày|tuần)(?!\p{L})|hôm qua|yesterday|just now|vừa xong)/iu.test((a.textContent || '').trim())).length,
        // Facebook hay chỉ gắn href thật cho link giờ đăng khi rê chuột -> link trống trong bài = bot không thấy link bài.
        articleLinksNoHref: arts.reduce((n, a) => n + [...a.querySelectorAll('a[role="link"]')].filter((x) => { const h = x.getAttribute('href'); return !h || h === '#'; }).length, 0),
      };
    })
    .catch(() => null);
}

const viewText = (v) =>
  v ? `url=${v.url} · tiêu đề="${v.title}" · article=${v.articles}, link reel=${v.reelLinks}, video=${v.videoLinks}, /posts/=${v.postLinks}, ảnh=${v.photoLinks}, ảnh-bài=${v.postPhotoLinks ?? 0}, link giờ đăng=${v.agoLinks ?? 0}, link không href=${v.articleLinksNoHref} · đầu trang="${v.text}"` : 'không đọc được trang';

/**
 * Mỗi bài viết (không có video / reel) trên trang -> 1 link tốt nhất, theo thứ tự xuất hiện. Không dựa class CSS.
 * v1.1.2: nhận cả BÀI CÓ ẢNH (link giờ đăng dạng /photo/?fbid=...) và gom theo từng bài (nhiều ảnh trong 1 bài = 1 link).
 * Ưu tiên: /posts/ > story_fbid= (permalink) > ảnh có set=pcb.<id bài> > ảnh thường.
 */
const domPostHrefs = (page) =>
  page.evaluate(() => {
    const rank = (h, loose) => {
      if (/\/(reel|reels|videos|watch)\b/.test(h)) return -1;
      if (/[?&](comment_id|reply_comment_id)=/.test(h)) return -1; // link tới bình luận, không phải bài
      if (/\/posts\/(\d{6,}|pfbid)/.test(h)) return 0;
      if (/[?&]story_fbid=(\d{6,}|pfbid)/.test(h)) return 1;
      if (/\/photo(?:\.php|\/)?(?:[/?#]|$)/.test(h) && /[?&]fbid=\d{6,}/.test(h)) {
        if (/[?&]set=pcb\./.test(h)) return 2;
        return loose ? 3 : -1;
      }
      return -1;
    };
    const out = [];
    const arts = [...document.querySelectorAll('[role="article"]')].filter((a) => !a.parentElement?.closest('[role="article"]'));
    for (const art of arts) {
      // Bài lồng (bình luận, bài chia sẻ) là article con của article ngoài -> chỉ lấy article ngoài cùng.
      // Bài có video / reel đã đọc ở tab Reels / Video -> bỏ.
      if (art.querySelector('a[href*="/reel/"], a[href*="/videos/"]')) continue;
      let best = null;
      for (const a of art.querySelectorAll('a[href]')) {
        const r = rank(a.href, true);
        if (r >= 0 && (!best || r < best.r)) best = { r, href: a.href };
      }
      if (best) out.push(best.href);
    }
    if (arts.length) return out;
    // v1.1.3 - Page kiểu mới (profile.php?id=...): bài KHÔNG có role="article". Mỗi bài có đúng 1 link giờ đăng ("1h", "2 giờ", "Hôm qua").
    // Khối của bài = tổ tiên lớn nhất chỉ chứa 1 link giờ đăng và chưa rộng hơn khối con (chưa lẫn cột bên cạnh).
    const AGO = /^(vừa xong|hôm qua|just now|yesterday|\d+\s*(giây|phút|giờ|ngày|tuần|tháng|năm|s|m|h|d|w|y|mins?|hrs?|hours?|days?|weeks?|months?|years?)(?!\p{L})|\d{1,2}\s*(tháng|thg)\s*\d{1,2}|(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s+\d{1,2}|\d{1,2}\s+(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec))/iu;
    const skip = '[role="banner"], [role="navigation"], [role="complementary"], [role="dialog"]';
    const isAgo = (a) => !a.closest(skip) && (AGO.test((a.textContent || '').trim()) || AGO.test((a.getAttribute('aria-label') || '').trim())) && !/[?&](comment_id|reply_comment_id)=/.test(a.getAttribute('href') || '');
    const agos = [...document.querySelectorAll('a[role="link"]')].filter(isAgo);
    const width = (e) => e.getBoundingClientRect().width;
    for (const a of agos) {
      let el = a;
      while (el.parentElement && el.parentElement !== document.body && el.parentElement.getAttribute('role') !== 'main') {
        const p = el.parentElement;
        if (agos.filter((x) => p.contains(x)).length > 1) break;
        if (width(p) > width(el) + 40) break;
        el = p;
      }
      if (el.querySelector('a[href*="/reel/"], a[href*="/videos/"]')) continue;
      let best = null;
      for (const l of [a, ...el.querySelectorAll('a[href]')]) {
        const r = rank(l.href || '', false);
        if (r >= 0 && (!best || r < best.r)) best = { r, href: l.href };
      }
      if (best) out.push(best.href);
    }
    return out;
  });

/**
 * v1.1.2 - Facebook thường CHỈ gắn link thật cho giờ đăng khi rê chuột lên ("2 giờ", "Hôm qua"...). Rê chuột qua các link giờ
 * đăng chưa có href (trong bài không có video) để Facebook điền link, rồi domPostHrefs đọc được.
 */
async function revealPostLinks(page) {
  const pts = await page
    .evaluate(() => {
      const TIME = /^(vừa xong|hôm qua|\d+\s*(giây|phút|giờ|ngày|tuần|tháng|năm|s|m|h|d|w|y|mins?|hrs?|hours?|days?|weeks?|months?|years?)(?!\p{L})|\d{1,2}\s*(tháng|thg)\s*\d{1,2}|(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s+\d{1,2}|\d{1,2}\s+(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)|just now|yesterday)/iu;
      const noHref = (a) => { const h = a.getAttribute('href'); return !h || h === '#'; };
      const isTime = (a) => TIME.test((a.textContent || '').trim()) || TIME.test((a.getAttribute('aria-label') || '').trim());
      const where = (a) => {
        const r = a.getBoundingClientRect();
        return r.width > 0 && r.height > 0 && r.top >= 0 && r.top < window.innerHeight ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null;
      };
      const res = [];
      const arts = [...document.querySelectorAll('[role="article"]')].filter((a) => !a.parentElement?.closest('[role="article"]'));
      for (const art of arts) {
        if (art.querySelector('a[href*="/reel/"], a[href*="/videos/"]')) continue;
        for (const a of art.querySelectorAll('a[role="link"]')) {
          if (!noHref(a) || !isTime(a)) continue;
          const p = where(a);
          if (p) res.push(p);
          break; // 1 link giờ đăng / bài
        }
      }
      if (!arts.length) {
        // v1.1.3: Page kiểu mới (profile.php?id=...) không có role="article" -> rê chuột qua mọi link giờ đăng chưa có href ngoài thanh menu.
        const skip = '[role="banner"], [role="navigation"], [role="complementary"], [role="dialog"]';
        for (const a of document.querySelectorAll('a[role="link"]')) {
          if (a.closest(skip) || !noHref(a) || !isTime(a)) continue;
          const p = where(a);
          if (p) res.push(p);
        }
      }
      return res.slice(0, 25);
    })
    .catch(() => null);
  if (!Array.isArray(pts) || !page.mouse?.move) return 0;
  let n = 0;
  for (const p of pts) {
    if (!p || typeof p.x !== 'number' || typeof p.y !== 'number') continue;
    await page.mouse.move(p.x, p.y).catch(() => {});
    await sleep(120);
    n++;
  }
  return n;
}

/**
 * v1.1.1 - BÀI VIẾT (Post): mở dòng thời gian của Page, cuộn như người xem, gom bài (không có video) + giờ đăng + cảm xúc /
 * bình luận / chia sẻ. Bài viết KHÔNG có lượt xem -> views luôn 0. Trả { clips, stats } (clips có `kind: 'post'`).
 * Chỉ đếm bài thật sự nằm trên trang (link /posts/<id>) - số liệu JSON của bài lồng bên trong (bài chia sẻ lại...) bị bỏ.
 */
export async function scanPostsFeed(
  page,
  pageUrl,
  from,
  to,
  { collector, scrollRounds = 12, stopAfterOlder = 3, log = console.log, openForEngagement = true, canOpen = () => true, onOpenResult = () => {}, navStats = null } = {},
) {
  const stats = { listed: 0, fromData: 0, opened: 0, inWindow: 0, older: 0, newer: 0, noTime: 0, readErrors: 0 };
  const feedUrl = pageFeedUrl(pageUrl);
  await openUrl(page, feedUrl, { log, label: 'Dòng thời gian', stats: navStats });
  await sleep(1000);
  await assertLoggedIn(page);
  await waitForContent(page, 5000);
  await collector.readHydration();
  /** v1.1.5: bài trong DỮ LIỆU TRANG đã có >= 2 bài cũ hơn khung giờ -> dữ liệu đã phủ hết khung, khỏi cuộn tiếp. */
  const dataCovers = () => postsFromData(collector.postMap, pageUrl).filter((it) => it.facts.publishTime * 1000 < from.getTime()).length >= 2;
  /** id (số / pfbid) -> bài (gộp theo object dữ liệu). Facebook ảo hoá dòng thời gian (gỡ bài cũ khỏi DOM) -> gom DẦN mỗi lượt cuộn. */
  const order = [];
  const byKey = new Map();
  const collect = async () => {
    await revealPostLinks(page);
    for (const href of await domPostHrefs(page).catch(() => [])) {
      const ref = postRefFromUrl(href);
      if (!ref) continue;
      const facts = ref.ids.map((x) => collector.postMap.get(x)).find(Boolean) ?? null;
      const key = facts ? facts.id : ref.id;
      if (byKey.has(key)) continue;
      const clean = ref.photo ? cleanPhotoUrl(href) : href.split('?')[0];
      const item = { key, ids: facts ? [...new Set([...facts.ids, ...ref.ids])] : [...ref.ids], facts, href: clean, photo: ref.photo, photoId: ref.photo ? ref.id : null };
      byKey.set(key, item);
      order.push(item);
    }
  };
  let still = 0;
  let last = -1;
  for (let i = 0; i < scrollRounds; i++) {
    await collector.flush();
    await collector.readHydration();
    await collect();
    // Bài tìm thấy sau khi dữ liệu về: gắn lại facts.
    for (const it of order) if (!it.facts) it.facts = it.ids.map((x) => collector.postMap.get(x)).find(Boolean) ?? null;
    const times = order.map((it) => it.facts?.publishTime).filter(Boolean);
    if (times.filter((t) => t * 1000 < from.getTime()).length >= 2) break;
    // Page kiểu mới: DOM không thấy bài nào nhưng dữ liệu trang đã đủ -> dừng (bản cũ cuộn thêm vô ích).
    if (!order.length && dataCovers()) break;
    if (order.length === last && ++still >= 2) break;
    if (order.length !== last) still = 0;
    last = order.length;
    await page.mouse.wheel(0, 2500);
    await sleep(1200 + Math.random() * 800);
  }
  await collector.flush();
  await collect();
  stats.listed = order.length;
  log(`  Bài viết: thấy ${order.length} bài trên dòng thời gian (không tính bài video / reel).`);
  if (!order.length) {
    stats.view = await describePageView(page);
    stats.dataPosts = new Set([...collector.postMap.values()]).size;
    // v1.1.3: DOM không thấy bài (Page kiểu mới) -> dùng bài trong dữ liệu trang (có giờ đăng, đúng chủ bài), sắp mới -> cũ.
    for (const it of postsFromData(collector.postMap, pageUrl)) {
      byKey.set(it.key, it);
      order.push(it);
    }
    stats.fromDataOnly = order.length;
    stats.listed = order.length;
    // v1.2.3: Facebook (đã đăng nhập) thường KHÔNG hiện link giờ đăng trên dòng thời gian -> đọc bài từ dữ liệu trang là đường
    // chính, không phải lỗi: ghi 1 dòng ngắn. Chỉ khi dữ liệu trang cũng không có bài nào mới in chi tiết trang để chẩn đoán.
    if (order.length) log(`  Bài viết: đọc ${order.length} bài có giờ đăng từ dữ liệu trang (dòng thời gian không hiện giờ đăng).`);
    else log(`  ? Dòng thời gian 0 bài. Trang thực tế: ${viewText(stats.view)}. Dữ liệu trang có ${stats.dataPosts} bài, không bài nào có giờ đăng của chủ Page.`);
  }
  const clips = [];
  let olderStreak = 0;
  for (const it of order) {
    // Dữ liệu cập nhật sau lượt cuộn cuối.
    it.facts ??= it.ids.map((x) => collector.postMap.get(x)).find(Boolean) ?? null;
    const pfbid = it.ids.find((x) => x.startsWith('pfbid'));
    // Bài có ảnh chỉ có link ảnh (/photo/?fbid=) -> mở đúng link đó; bài thường mở bằng link bài viết.
    const photoOnly = it.photo && !pfbid;
    const openId = photoOnly ? it.photoId : (pfbid ?? it.ids[0]);
    const link = photoOnly ? it.href : postUrl(pageUrl, openId);
    let info = it.facts?.publishTime ? { publishTime: it.facts.publishTime } : null;
    // v1.1.8: giờ đăng có sẵn trong dữ liệu trang -> KHÔNG tính vào chuỗi "cũ hơn liên tiếp" (đọc thêm không tốn gì; Facebook không
    // phải lúc nào cũng xếp mới -> cũ, dừng sớm thì sót bài mới nằm sau).
    const known = !!info;
    if (info) stats.fromData++;
    else {
      if (!canOpen()) {
        stats.skippedOpen = (stats.skippedOpen ?? 0) + 1;
        continue;
      }
      await humanPause();
      try {
        info = await readVideo(page, openId, { url: link, lenient: true, navStats });
        stats.opened++;
        onOpenResult(true);
      } catch (e) {
        rethrowFatal(e);
        stats.readErrors++;
        onOpenResult(false);
        log(`  ! Không đọc được bài viết ${openId}: ${shortError(e)}`);
        continue;
      }
    }
    if (!info.publishTime) {
      stats.noTime++;
      log(`  ! Bài viết ${openId}: không thấy giờ đăng, bỏ qua`);
      continue;
    }
    const at = new Date(info.publishTime * 1000);
    if (at < from) {
      stats.older++;
      if (!known && ++olderStreak >= stopAfterOlder) break;
      continue;
    }
    olderStreak = 0;
    if (at >= to) {
      stats.newer++;
      continue;
    }
    stats.inWindow++;
    const d = it.facts ?? {};
    // Bài trong khung giờ mà dữ liệu trang thiếu cảm xúc / bình luận / chia sẻ -> mở bài đọc cho đủ (ít bài / ngày).
    if (openForEngagement && info.likes == null && (d.likes == null || d.comments == null || d.shares == null) && canOpen()) {
      await humanPause();
      try {
        const more = await readVideo(page, openId, { url: link, lenient: true, navStats, quick: true });
        stats.opened++;
        onOpenResult(true);
        info = { ...more, publishTime: info.publishTime };
      } catch (e) {
        rethrowFatal(e);
        stats.readErrors++;
        onOpenResult(false);
      }
    }
    const shares = info.shares ?? d.shares ?? null;
    const title = d.title ?? info.title ?? null;
    clips.push({
      kind: 'post',
      // Ưu tiên id số (ổn định giữa các lượt quét), không có thì pfbid.
      externalId: String(it.ids.find((x) => /^\d+$/.test(x)) ?? pfbid ?? it.key).slice(0, 64),
      url: link,
      ...(title ? { title: String(title).slice(0, 500) } : {}),
      publishedAt: at.toISOString(),
      views: 0, // Bài viết không có lượt xem
      likes: info.likes ?? d.likes ?? 0,
      comments: info.comments ?? d.comments ?? 0,
      ...(shares != null ? { shares } : {}),
    });
  }
  return { clips, stats };
}

/**
 * Quét 1 Page cho khoảng thời gian [from, to). Đọc lần lượt tab Reels rồi tab Video (gộp theo id, mỗi video mở 1 lần).
 * Trong mỗi tab: mở từng video theo thứ tự trên trang, dừng tab đó khi gặp liên tiếp `stopAfterOlder` video cũ hơn
 * `from` (cho phép vài video ghim ở đầu).
 * Trả { clips, followers, diag } - `diag` giải thích con số (đặc biệt khi ra 0 clip): mỗi tab thấy bao nhiêu video,
 * đã mở bao nhiêu, bao nhiêu cũ hơn / mới hơn khung giờ, bao nhiêu không đọc được giờ đăng.
 *
 * v1.1.5 - nhanh + chịu lỗi:
 *  - `budgetMs`: quá thời gian dành cho Page -> bỏ các bước PHỤ còn lại (tab Video, bài viết, mở reel lấy thêm số); `diag.partial`
 *    = true để người gọi gửi chế độ cập nhật (không xoá số liệu cũ).
 *  - Mở reel / bài lỗi 2 lần LIỀN -> thôi mở trong Page này (Facebook đang chậm / chặn): dùng số trong danh sách.
 *  - `skipVideoTab`: bỏ tab Video (người gọi quyết định theo lịch sử - xem run.mjs). Chỉ bỏ khi tab Reels đọc được video.
 */
export async function scanPage(
  page,
  pageUrl,
  from,
  to,
  {
    scrollRounds = 4,
    stopAfterOlder = 3,
    log = console.log,
    mode = config.scanMode,
    blockMedia = config.scanBlockMedia,
    openForEngagement = config.scanOpenForEngagement,
    scanPosts = config.scanPosts,
    budgetMs = config.pageBudgetSeconds * 1000,
    skipVideoTab = false,
    maxOpenFails = 2,
    /** v1.1.6: (id, Date đăng) => true nếu KHÔNG cần mở reel lấy số chia sẻ (web đã có số - lượt tạm tính / Tổng kết tuần). */
    skipEngagement = null,
    /** v1.1.9: bỏ quét bài viết (Page nhiều lần liền không có bài viết - người gọi quyết định theo lịch sử, xem run.mjs). */
    skipPosts = false,
  } = {},
) {
  const fast = mode !== 'full';
  const tabs = [
    { key: 'reels', label: 'Reels', url: reelsTabUrl(pageUrl) },
    { key: 'videos', label: 'Video', url: videosTabUrl(pageUrl) },
  ];
  const diag = { mode: fast ? 'fast' : 'full', tabs: [], opened: 0, fromData: 0, inWindow: 0, older: 0, newer: 0, noPublishTime: 0, readErrors: 0, scrollRounds: 0, dataResponses: 0, nav: { navs: 0, retries: 0, timeouts: 0 } };
  const clips = [];
  const done = new Set();
  let followers = null;
  let anyTabOk = false;
  const t0 = Date.now();
  // v1.1.8: thời gian từng bước (ms) -> nhật ký chỉ ra bước nào chậm.
  diag.steps = { reels: 0, videos: 0, posts: 0, opens: 0, openMs: 0 };
  const timed = async (fn) => {
    const t = Date.now();
    try {
      return await fn();
    } finally {
      diag.steps.opens++;
      diag.steps.openMs += Date.now() - t;
    }
  };
  const overBudget = () => budgetMs > 0 && Date.now() - t0 > budgetMs;
  const markBudget = (what) => {
    if (!diag.budgetHit) log(`  ~ Page đã quét ${Math.round((Date.now() - t0) / 1000)} giây (giới hạn ${Math.round(budgetMs / 1000)} giây) -> bỏ ${what}, gửi phần đã đọc (không xoá số cũ).`);
    diag.budgetHit = true;
    diag.partial = true;
  };
  // Mở reel / bài lỗi liên tiếp -> ngắt (khỏi tốn thêm vài chục giây cho mỗi lần mở hỏng).
  let openFails = 0;
  const canOpen = () => {
    if (overBudget()) {
      markBudget('việc mở từng reel / bài');
      diag.opensSkipped = (diag.opensSkipped ?? 0) + 1;
      return false;
    }
    if (openFails >= maxOpenFails) {
      diag.opensSkipped = (diag.opensSkipped ?? 0) + 1;
      return false;
    }
    return true;
  };
  const onOpenResult = (ok) => {
    if (ok) openFails = 0;
    else if (++openFails === maxOpenFails) {
      diag.openBreaker = true;
      log(`  ~ Mở reel / bài lỗi ${maxOpenFails} lần liền -> thôi mở trong Page này, dùng số trong danh sách.`);
    }
  };
  const collector = fast ? attachDataCollector(page) : null;
  // Bài viết luôn đọc bằng dữ liệu trang (cả ở chế độ full) -> cần bộ thu riêng khi không có.
  const postCollector = scanPosts ? (collector ?? attachDataCollector(page)) : null;
  const unblock = blockMedia ? await blockHeavyResources(page).catch(() => null) : null;
  // Cách nhanh cuộn thông minh nên cho phép nhiều lượt hơn (thường dừng sớm khi đã qua mốc thời gian).
  const maxRounds = fast ? Math.max(scrollRounds * 2, 12) : scrollRounds;
  try {
    for (const tab of tabs) {
      if (tab.key === 'videos') {
        const reels = diag.tabs.find((t) => t.tab === 'reels');
        const reelsOk = reels && !reels.error && reels.listed > 0;
        if (skipVideoTab && reelsOk) {
          diag.tabs.push({ tab: tab.key, listed: 0, skipped: 'auto' });
          log('  Tab Video: bỏ qua (các lần gần nhất tab Video không thêm clip nào trong khung giờ - Tổng kết tuần vẫn quét).');
          continue;
        }
        if (overBudget() && reelsOk) {
          markBudget('tab Video');
          diag.tabs.push({ tab: tab.key, listed: 0, skipped: 'budget' });
          continue;
        }
      }
      let list;
      const tTab = Date.now();
      try {
        list = await readVideosTab(page, tab.url, maxRounds, { collector, from, log, label: `Tab ${tab.label}`, navStats: diag.nav });
        anyTabOk = true;
      } catch (e) {
        diag.steps[tab.key] = Date.now() - tTab;
        rethrowFatal(e);
        const msg = shortError(e);
        diag.tabs.push({ tab: tab.key, listed: 0, error: msg.slice(0, 200) });
        diag.partial = true;
        log(`  ! Không mở được tab ${tab.label}: ${msg}`);
        continue;
      }
      diag.steps[tab.key] = Date.now() - tTab;
      diag.scrollRounds += list.scrollRounds ?? 0;
      if (list.videos.length && !list.ended) diag.notEnded = true;
      followers ??= list.followers;
      diag.fbName ??= list.pageName ?? undefined;
      const fresh = list.videos.filter((v) => !done.has(v.id));
      const known = collector ? fresh.filter((v) => collector.map.get(v.id)?.publishTime).length : 0;
      const tabDiag = { tab: tab.key, listed: list.videos.length, inWindow: 0, ...(collector ? { withData: known } : {}) };
      if (!list.videos.length) {
        tabDiag.view = await describePageView(page);
        log(`  ? Tab ${tab.label} 0 video. Trang thực tế: ${viewText(tabDiag.view)}.`);
      }
      diag.tabs.push(tabDiag);
      log(
        `  Tab ${tab.label}: thấy ${list.videos.length} video${list.videos.length !== fresh.length ? ` (${list.videos.length - fresh.length} đã đọc ở tab trước)` : ''}` +
          (collector ? `, ${known} có sẵn giờ đăng trong dữ liệu trang` : '') +
          '.',
      );
      let olderStreak = 0;
      for (const v of fresh) {
        done.add(v.id);
        const data = collector?.map.get(v.id);
        let info = data?.publishTime ? { publishTime: data.publishTime } : null;
        // v1.1.8: giờ đăng có sẵn -> không tính vào chuỗi "cũ hơn liên tiếp" (xem scanPostsFeed).
        const known = !!info;
        if (info) {
          diag.fromData++;
        } else {
          // Dữ liệu trang không có giờ đăng (hoặc chế độ full) -> mở reel đọc như cách cũ.
          if (!canOpen()) {
            diag.noPublishTime++;
            continue;
          }
          await humanPause();
          try {
            info = await timed(() => readVideo(page, v.id, { navStats: diag.nav }));
            diag.opened++;
            onOpenResult(true);
          } catch (e) {
            rethrowFatal(e);
            diag.readErrors++;
            onOpenResult(false);
            log(`  ! Không đọc được video ${v.id}: ${shortError(e)}`);
            continue;
          }
        }
        if (!info.publishTime) {
          diag.noPublishTime++;
          log(`  ! Video ${v.id}: không thấy giờ đăng, bỏ qua`);
          continue;
        }
        const at = new Date(info.publishTime * 1000);
        if (!diag.oldestAt || at < diag.oldestAt) diag.oldestAt = at;
        if (at < from) {
          diag.older++;
          if (!known && ++olderStreak >= stopAfterOlder) break;
          continue;
        }
        olderStreak = 0;
        if (at >= to) {
          diag.newer++;
          continue;
        }
        diag.inWindow++;
        tabDiag.inWindow++;
        // Clip trong khung giờ mà dữ liệu trang thiếu like / bình luận -> mở reel lấy cho đủ (ít clip/ngày nên nhanh).
        // Danh sách Reels gần như không bao giờ có số chia sẻ -> clip trong khung giờ thường được mở 1 lần (ít clip/ngày).
        // v1.1.6: web đã có số chia sẻ của reel này (lượt tạm tính / Tổng kết tuần) + danh sách có đủ cảm xúc, bình luận -> khỏi mở.
        const knownOnWeb = data && data.likes != null && data.comments != null && skipEngagement?.(v.id, at);
        if (knownOnWeb) diag.openSkippedKnown = (diag.openSkippedKnown ?? 0) + 1;
        if (data && !knownOnWeb && openForEngagement && (data.likes == null || data.comments == null || data.shares == null) && info.likes == null && canOpen()) {
          await humanPause();
          try {
            const more = await timed(() => readVideo(page, v.id, { navStats: diag.nav, quick: true }));
            diag.opened++;
            onOpenResult(true);
            info = { ...more, publishTime: info.publishTime };
          } catch (e) {
            rethrowFatal(e);
            diag.readErrors++;
            onOpenResult(false);
          }
        }
        const viewsText = v.viewsText || data?.viewsText || info.viewsText || null;
        const views = data?.views ?? parseCount(viewsText) ?? 0;
        clips.push({
          externalId: v.id,
          url: `https://www.facebook.com/reel/${v.id}/`,
          title: (v.title || data?.title) ? String(v.title || data.title).slice(0, 500) : undefined,
          publishedAt: at.toISOString(),
          views,
          viewsText: viewsText ? viewsText.replace(/\s*(lượt xem|views?)\s*$/i, '').slice(0, 20) : undefined,
          // Số mở thẳng trang reel (info) mới hơn / đầy đủ hơn số trong danh sách (data).
          likes: info.likes ?? data?.likes ?? parseCount(info.likesText) ?? 0,
          comments: info.comments ?? data?.comments ?? parseCount(info.commentsText) ?? 0,
          // Chỉ gửi khi đọc được thật (thiếu -> web đánh dấu "thiếu số liệu" để quét bù sau).
          ...((info.shares ?? data?.shares) != null ? { shares: info.shares ?? data.shares } : {}),
        });
      }
    }
    // v1.1.1: BÀI VIẾT (Post) - quét sau Reels / Video. Lỗi đọc bài (không phải đăng xuất) KHÔNG làm hỏng số liệu video.
    if (scanPosts && anyTabOk) {
      diag.posts = { enabled: true, listed: 0, fromData: 0, opened: 0, inWindow: 0, older: 0, newer: 0, noTime: 0, readErrors: 0 };
      if (skipPosts) {
        diag.posts.skipped = 'auto';
        diag.partial = true; // không đọc bài viết -> gửi chế độ cập nhật để KHÔNG xoá bài viết đã có
        log('  Bài viết: bỏ qua (các lần gần nhất Page không có bài viết nào ngoài reel - Tổng kết tuần vẫn quét).');
      } else if (overBudget()) {
        markBudget('quét bài viết');
        diag.posts.error = 'bỏ qua vì Page đã quét quá giới hạn thời gian';
      } else {
        const tPosts = Date.now();
        try {
          await humanPause();
          const r = await scanPostsFeed(page, pageUrl, from, to, { collector: postCollector, scrollRounds: maxRounds, stopAfterOlder, log, openForEngagement, canOpen, onOpenResult, navStats: diag.nav });
          Object.assign(diag.posts, r.stats);
          for (const c of r.clips) if (!done.has(c.externalId)) clips.push(c);
          log(`  Bài viết: ${r.stats.inWindow} bài trong khung giờ.`);
        } catch (e) {
          rethrowFatal(e); // v1.1.9: trình duyệt chết lúc quét bài viết -> mở lại trình duyệt (v1.1.8 sót chỗ này)
          diag.posts.error = shortError(e);
          log(`  ! Không quét được bài viết: ${diag.posts.error}`);
        } finally {
          diag.steps.posts = Date.now() - tPosts;
        }
      }
      if (diag.posts.error) diag.partial = true;
    }
  } finally {
    const dc = collector ?? postCollector;
    if (dc) {
      diag.dataResponses = dc.info().matched;
      dc.detach();
    }
    if (unblock) await unblock();
  }
  diag.ms = Date.now() - t0;
  if (!anyTabOk) throw new Error('Không mở được tab Reels lẫn tab Video của Page (đã thử lại; link Page sai, Page bị ẩn, Facebook chặn hoặc mạng chậm).');
  // Cả 2 tab không liệt kê nổi 1 video: gần như luôn là Facebook không cho xem (phiên hỏng / bị chặn / đổi giao diện),
  // KHÔNG phải "Page có 0 clip" -> người gọi phải kiểm tra phiên và KHÔNG gửi số 0 đè số liệu cũ.
  // Có bài viết trên dòng thời gian thì Facebook vẫn cho xem Page -> không phải "danh sách trống do bị chặn".
  diag.emptyList = diag.tabs.every((t) => !t.listed) && !(diag.posts?.listed > 0);
  // Đã cuộn hết danh sách mọi tab, mọi video đọc được giờ đăng và không video nào cũ hơn khung cần quét -> video cũ nhất
  // thấy được chính là REEL ĐẦU TIÊN của Page: các ngày trước đó không thể có số liệu (web không kéo bù những ngày đó).
  const firstReelAt =
    !diag.emptyList && !diag.notEnded && !diag.older && !diag.noPublishTime && !diag.readErrors && diag.tabs.every((t) => !t.error && !t.skipped) && diag.oldestAt
      ? diag.oldestAt
      : null;
  return { clips, followers, diag, firstReelAt };
}

/** Câu giải thích ngắn cho nhật ký / "Chi tiết" lượt quét. */
export function describeDiag(d) {
  if (!d) return '';
  const tabs = d.tabs.map((t) => `${t.tab === 'reels' ? 'Reels' : 'Video'} ${t.error ? 'lỗi' : t.skipped ? 'bỏ qua' : t.listed}`).join(', ');
  const parts = [`thấy: ${tabs}`];
  if (d.mode === 'fast') parts.push(`${d.fromData ?? 0} lấy từ dữ liệu trang`, `mở ${d.opened} reel`);
  else parts.push(`đã mở ${d.opened}`);
  parts.push(`${d.inWindow} trong khung giờ`);
  if (d.older) parts.push(`${d.older} cũ hơn`);
  if (d.newer) parts.push(`${d.newer} mới hơn`);
  if (d.noPublishTime) parts.push(`${d.noPublishTime} không đọc được giờ đăng`);
  if (d.readErrors) parts.push(`${d.readErrors} lỗi mở video`);
  if (d.posts?.enabled) {
    const p = d.posts;
    parts.push(p.skipped ? 'bài viết: bỏ qua' : p.error ? `bài viết: lỗi (${p.error})` : `bài viết: thấy ${p.listed}, ${p.inWindow} trong khung giờ${p.noTime ? `, ${p.noTime} không có giờ đăng` : ''}${p.readErrors ? `, ${p.readErrors} lỗi mở bài` : ''}`);
  }
  if (d.openSkippedKnown) parts.push(`${d.openSkippedKnown} reel web đã có số chia sẻ (không mở lại)`);
  if (d.nav?.retries) parts.push(`mở trang thử lại ${d.nav.retries} lần`);
  if (d.openBreaker) parts.push('ngừng mở reel / bài do lỗi liên tiếp');
  if (d.budgetHit) parts.push('quá giới hạn thời gian / Page');
  if (d.ms) parts.push(`${Math.round(d.ms / 1000)} giây`);
  if (d.steps) {
    const sec = (ms) => `${Math.round(ms / 1000)}s`;
    const st = d.steps;
    const bits = [
      st.reels ? `Reels ${sec(st.reels)}` : null,
      st.videos ? `Video ${sec(st.videos)}` : null,
      st.posts ? `bài viết ${sec(st.posts)}` : null,
      st.opens ? `mở ${st.opens} reel ${sec(st.openMs)}` : null,
    ].filter(Boolean);
    if (bits.length) parts.push(`(${bits.join(', ')})`);
  }
  return parts.join(' · ');
}

export { videoIdFromUrl };
