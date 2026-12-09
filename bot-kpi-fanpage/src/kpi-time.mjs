// Khung "ngày KPI": từ START_HOUR (mặc định 9:00) ngày D đến START_HOUR ngày D+1, giờ VN (UTC+7, không có giờ mùa hè).
// Phải KHỚP backend/src/modules/fanpage-kpi/fanpage-kpi-window.ts.
const VN_OFFSET_MS = 7 * 3600 * 1000;
const DAY_MS = 24 * 3600 * 1000;

export function kpiWindow(date, startHour = 9) {
  const [y, m, d] = date.split('-').map(Number);
  const start = new Date(Date.UTC(y, m - 1, d, startHour) - VN_OFFSET_MS);
  return { start, end: new Date(start.getTime() + DAY_MS) };
}

/** Ngày KPI chứa thời điểm `at` (trước giờ bắt đầu thì thuộc ngày hôm trước). */
export function kpiDateOf(at, startHour = 9) {
  return new Date(at.getTime() + VN_OFFSET_MS - startHour * 3600 * 1000).toISOString().slice(0, 10);
}

export function addDays(date, n) {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d) + n * DAY_MS).toISOString().slice(0, 10);
}

/** Số mili-giây còn phải chờ tới giờ bắt đầu hôm nay (0 nếu đã qua). */
export function msUntilStartToday(now, startHour = 9) {
  const vn = new Date(now.getTime() + VN_OFFSET_MS);
  const target = Date.UTC(vn.getUTCFullYear(), vn.getUTCMonth(), vn.getUTCDate(), startHour) - VN_OFFSET_MS;
  return Math.max(0, target - now.getTime());
}

/**
 * Các ngày KPI ĐÃ CHỐT cần gửi: từ ngày sau lần gửi thành công cuối đến hôm qua (ngày KPI), tối đa maxDays ngày gần nhất.
 * Chưa từng chạy -> chỉ ngày KPI hôm qua.
 */
export function finalDatesToSend(now, lastSentFinal, maxDays = 7, startHour = 9) {
  const latestFinal = addDays(kpiDateOf(now, startHour), -1);
  let from = lastSentFinal ? addDays(lastSentFinal, 1) : latestFinal;
  const minFrom = addDays(latestFinal, -(maxDays - 1));
  if (from < minFrom) from = minFrom;
  const out = [];
  for (let d = from; d <= latestFinal; d = addDays(d, 1)) out.push(d);
  return out;
}

/** "1,8K" / "3,2 N" / "1,2 Tr" / "806" / "1.8K" / "2.3M" -> số (gần đúng). */
export function parseCount(text) {
  if (!text) return null;
  const m = String(text).replace(/\u00a0/g, " ").match(/([\d.,]+)\s*(K|N|Tr|M|triệu|nghìn)?(?!\p{L})/iu);
  if (!m) return null;
  let raw = m[1];
  const unit = (m[2] || '').toLowerCase();
  if (unit) raw = raw.replace(',', '.');
  else raw = raw.replace(/[.,]/g, '');
  const n = parseFloat(raw);
  if (!Number.isFinite(n)) return null;
  const mult = unit === 'k' || unit === 'n' || unit === 'nghìn' ? 1e3 : unit === 'tr' || unit === 'm' || unit === 'triệu' ? 1e6 : 1;
  return Math.round(n * mult);
}

/** Lấy id video từ link /reel/<id>, /videos/<id>, /videos/<slug>/<id>, watch/?v=<id>. */
export function videoIdFromUrl(href) {
  const m = href.match(/\/reel\/(\d+)/) || href.match(/\/videos\/(?:[^/?#]+\/)?(\d{6,})/) || href.match(/[?&]v=(\d+)/);
  return m ? m[1] : null;
}

/**
 * Gốc link Page để ghép tab: profile.php?id=X (kể cả link /people/<tên>/<id>/ của Page kiểu mới) hoặc /<slug>.
 * Trả { id } hoặc { path }.
 */
function pageBase(pageUrl) {
  const u = new URL(pageUrl);
  const id = u.searchParams.get('id');
  if (u.pathname.startsWith('/profile.php') && id) return { id };
  const people = u.pathname.match(/^\/people\/[^/]+\/(\d{6,})/);
  if (people) return { id: people[1] };
  return { path: u.pathname.replace(/\/+$/, '') };
}

/** v1.1.3: id số của Page nếu link là profile.php?id=X (hoặc /people/<tên>/<id>/), còn lại null. Dùng lọc bài theo chủ bài. */
export function pageIdOf(pageUrl) {
  try {
    return pageBase(pageUrl).id ?? null;
  } catch {
    return null;
  }
}

/** Link tab Video của Page: profile.php?id=X -> ...&sk=videos, còn lại -> /<slug>/videos */
export function videosTabUrl(pageUrl) {
  const b = pageBase(pageUrl);
  return b.id ? `https://www.facebook.com/profile.php?id=${b.id}&sk=videos` : `https://www.facebook.com${b.path}/videos`;
}

/**
 * Link tab Reels của Page: profile.php?id=X -> ...&sk=reels_tab, còn lại -> /<slug>/reels/.
 * Facebook để Reels ở tab RIÊNG - Page đăng chủ yếu Reels thì tab Video có thể trống (bot cũ chỉ đọc tab Video -> 0 clip).
 */
export function reelsTabUrl(pageUrl) {
  const b = pageBase(pageUrl);
  return b.id ? `https://www.facebook.com/profile.php?id=${b.id}&sk=reels_tab` : `https://www.facebook.com${b.path}/reels/`;
}

/** Mục "Minh bạch Trang" (có ngày tạo Page). */
export function aboutTabUrl(pageUrl) {
  const b = pageBase(pageUrl);
  return b.id ? `https://www.facebook.com/profile.php?id=${b.id}&sk=about_profile_transparency` : `https://www.facebook.com${b.path}/about_profile_transparency`;
}

/** Dòng chỉ có con số lượt xem trên ô Reels ("1,2K", "806", "3,4 Tr") - ô Reels thường không ghi chữ "lượt xem". */
export const BARE_COUNT_RE = /^[\d.,]+\s*(K|N|Tr|M)?$/i;

/** Trang chủ (dòng thời gian bài viết) của Page: profile.php?id=X -> giữ nguyên, còn lại -> /<slug>/ */
export function pageFeedUrl(pageUrl) {
  const b = pageBase(pageUrl);
  return b.id ? `https://www.facebook.com/profile.php?id=${b.id}` : `https://www.facebook.com${b.path}/`;
}

/** Id bài viết: số (>= 6 chữ số) hoặc pfbid... */
const POST_ID = '(\\d{6,}|pfbid[A-Za-z0-9]{10,})';

/**
 * Lấy id BÀI VIẾT (không phải video) từ link: /<page>/posts/<id>, /permalink.php?story_fbid=<id>, /groups/.../posts/<id>.
 * Link /reel/, /videos/, /watch trả null (đã đọc ở tab Reels / Video).
 */
export function postIdFromUrl(href) {
  if (!href || /\/(reel|reels|videos|watch)\b/.test(href)) return null;
  const m = href.match(new RegExp('/posts/' + POST_ID)) || href.match(new RegExp('[?&]story_fbid=' + POST_ID));
  return m ? m[1] : null;
}

/**
 * v1.1.2 - tham chiếu 1 BÀI VIẾT từ link trên dòng thời gian, kể cả bài CÓ ẢNH (Facebook hay đặt link giờ đăng của bài ảnh là
 * /photo/?fbid=<id ảnh>&set=pcb.<id bài> hoặc /photo.php?fbid=...). Trả { id, ids, photo } hoặc null:
 *  - link bài thường (/posts/, story_fbid=) -> photo = false;
 *  - link ảnh -> photo = true, `id` = id ảnh, `ids` gồm thêm id bài trong set=pcb.<id> (để khớp dữ liệu trang).
 * Link reel / video / watch -> null. Chỉ dùng cho dòng thời gian (KHÔNG dùng cho dữ liệu JSON: link ảnh trong JSON rất nhiều).
 */
export function postRefFromUrl(href) {
  if (!href || /\/(reel|reels|videos|watch)\b/.test(href)) return null;
  const direct = postIdFromUrl(href);
  if (direct) return { id: direct, ids: [direct], photo: false };
  if (!/\/photo(?:\.php|\/)?(?:[/?#]|$)/.test(href)) return null;
  const fbid = href.match(/[?&]fbid=(\d{6,})/)?.[1];
  if (!fbid) return null;
  const pcb = href.match(/[?&]set=pcb\.(\d{6,})/)?.[1];
  return { id: fbid, ids: pcb ? [fbid, pcb] : [fbid], photo: true };
}

/** Bỏ tham số theo dõi (__cft__, __tn__, ...) khỏi link ảnh, giữ fbid / set. */
export function cleanPhotoUrl(href) {
  try {
    const u = new URL(href);
    for (const k of [...u.searchParams.keys()]) if (!['fbid', 'set', 'id'].includes(k)) u.searchParams.delete(k);
    return u.toString();
  } catch {
    return href;
  }
}

/** Link gốc của 1 bài viết để mở đọc số liệu. */
export function postUrl(pageUrl, id) {
  const b = pageBase(pageUrl);
  return b.id ? `https://www.facebook.com/permalink.php?story_fbid=${id}&id=${b.id}` : `https://www.facebook.com${b.path}/posts/${id}`;
}
