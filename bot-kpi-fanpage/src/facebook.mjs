// Đọc số liệu 1 Page Facebook bằng trình duyệt đã đăng nhập tài khoản theo dõi Page.
// Cách đọc (đã kiểm tra thực tế 26-27/11/2026 trên Page GIÁ VÀNG):
//  - Tab Video của Page: link từng video + số view làm tròn ("1,8K lượt xem") + follower ("849 người theo dõi").
//  - Trang /reel/<id>/: giờ đăng chính xác (publish_time trong script của trang), like và bình luận (aria-label).
//  - Danh sách video KHÔNG chắc theo thứ tự thời gian (Page có thể ghim video cũ lên đầu) -> mở từng video để lấy giờ đăng.
import { parseCount, videoIdFromUrl, videosTabUrl } from './kpi-time.mjs';
import { HOW_TO_LOGIN } from './paths.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const humanPause = () => sleep(1500 + Math.random() * 2500);

export class NotLoggedInError extends Error {}

async function assertLoggedIn(page) {
  const loginForm = await page.$('form[action*="login"] input[name="email"], input[name="pass"]');
  if (loginForm || page.url().includes('/login')) {
    throw new NotLoggedInError(`Facebook chưa đăng nhập trong trình duyệt của bot. Đăng nhập: ${HOW_TO_LOGIN}.`);
  }
}

/** Mở tab Video, cuộn để nạp thêm, trả về danh sách {id, url, title, viewsText} theo thứ tự trên trang + follower. */
export async function readVideosTab(page, pageUrl, scrollRounds = 4) {
  await page.goto(videosTabUrl(pageUrl), { waitUntil: 'domcontentloaded', timeout: 60000 });
  await sleep(4000);
  await assertLoggedIn(page);
  for (let i = 0; i < scrollRounds; i++) {
    await page.mouse.wheel(0, 2500);
    await sleep(1800 + Math.random() * 1200);
  }
  return page.evaluate(() => {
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
      // Ô video = khối cha lớn nhất vẫn chỉ chứa đúng 1 video.
      let tile = a;
      for (let i = 0; i < 12 && tile.parentElement && idsIn(tile.parentElement).size <= 1; i++) tile = tile.parentElement;
      const lines = tile.innerText.split('\n').map((s) => s.trim()).filter(Boolean);
      const viewsText = lines.find((l) => /lượt xem|views?$/i.test(l)) || null;
      const title = lines.find((l) => l.length > 3 && !/^\d+:\d+$/.test(l) && !/lượt xem|views?$|trước$|ago$/i.test(l) && l !== '·') || null;
      const prev = byId.get(id);
      byId.set(id, { id, url: `https://www.facebook.com/reel/${id}/`, title: viewsText ? title : (prev?.title ?? title), viewsText });
    }
    const folText = [...document.querySelectorAll('a, span')].map((e) => e.innerText || '').find((t) => /người theo dõi|followers/i.test(t) && t.length < 60) || null;
    return { videos: [...byId.values()], followersText: folText };
  });
}

/** Mở 1 video, đọc giờ đăng (giây Unix), like, bình luận. */
export async function readVideo(page, id) {
  await page.goto(`https://www.facebook.com/reel/${id}/`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await sleep(3000);
  await assertLoggedIn(page);
  return page.evaluate((vid) => {
    const src = [...document.scripts].map((s) => s.textContent || '').filter((t) => t.includes(vid)).join('\n');
    const idPos = [...src.matchAll(new RegExp(vid, 'g'))].map((m) => m.index);
    let best = null;
    for (const m of src.matchAll(/publish_time\\*"?:(\d{10})/g)) {
      const dist = idPos.length ? Math.min(...idPos.map((i) => Math.abs(i - m.index))) : 0;
      if (!best || dist < best.dist) best = { t: Number(m[1]), dist };
    }
    const labels = [...document.querySelectorAll('[aria-label]')].map((e) => e.getAttribute('aria-label') || '');
    const num = (re) => {
      const l = labels.find((x) => re.test(x));
      const m = l && l.match(/([\d.,]+\s*(?:K|N|Tr|M)?)\s*(?:cảm xúc|bình luận|reactions?|comments?)/i);
      return m ? m[1] : null;
    };
    return { publishTime: best ? best.t : null, likesText: num(/^(Thích|Like),/i), commentsText: num(/^(Bình luận|Comment),/i) };
  }, id);
}

/**
 * Quét 1 Page cho khoảng thời gian [from, to). Mở lần lượt video theo thứ tự trên tab Video,
 * dừng khi gặp liên tiếp `stopAfterOlder` video cũ hơn `from` (cho phép vài video ghim ở đầu).
 */
export async function scanPage(page, pageUrl, from, to, { scrollRounds = 4, stopAfterOlder = 3, log = console.log } = {}) {
  const { videos, followersText } = await readVideosTab(page, pageUrl, scrollRounds);
  const clips = [];
  let olderStreak = 0;
  for (const v of videos) {
    await humanPause();
    let info;
    try {
      info = await readVideo(page, v.id);
    } catch (e) {
      if (e instanceof NotLoggedInError) throw e;
      log(`  ! Không đọc được video ${v.id}: ${String(e.message).split("\n")[0]}`);
      continue;
    }
    if (!info.publishTime) {
      log(`  ! Video ${v.id}: không thấy giờ đăng, bỏ qua`);
      continue;
    }
    const at = new Date(info.publishTime * 1000);
    if (at < from) {
      if (++olderStreak >= stopAfterOlder) break;
      continue;
    }
    olderStreak = 0;
    if (at >= to) continue;
    clips.push({
      externalId: v.id,
      url: `https://www.facebook.com/reel/${v.id}/`,
      title: v.title ? v.title.slice(0, 500) : undefined,
      publishedAt: at.toISOString(),
      views: parseCount(v.viewsText) ?? 0,
      viewsText: v.viewsText ? v.viewsText.replace(/\s*(lượt xem|views?)\s*$/i, '').slice(0, 20) : undefined,
      likes: parseCount(info.likesText) ?? 0,
      comments: parseCount(info.commentsText) ?? 0,
    });
  }
  return { clips, followers: parseCount(followersText) };
}

export { videoIdFromUrl };
