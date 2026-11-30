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

/** Link tab Video của Page: profile.php?id=X -> ...&sk=videos, còn lại -> /<slug>/videos */
export function videosTabUrl(pageUrl) {
  const u = new URL(pageUrl);
  const id = u.searchParams.get('id');
  if (u.pathname.startsWith('/profile.php') && id) return `https://www.facebook.com/profile.php?id=${id}&sk=videos`;
  const path = u.pathname.replace(/\/+$/, '');
  return `https://www.facebook.com${path}/videos`;
}
