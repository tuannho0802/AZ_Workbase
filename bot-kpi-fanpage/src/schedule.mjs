// LỊCH QUÉT CHÍNH (v1.0.6): mỗi ngày 2 lượt.
//  - Sáng (mặc định 09:00): CHỐT ngày KPI hôm qua (khung 9:00 hôm qua -> 9:00 sáng nay) + các ngày đã chốt còn thiếu.
//  - Tối (mặc định 18:00): TẠM TÍNH ngày KPI hiện tại (từ 9:00 sáng nay tới lúc quét).
// Giờ tính theo giờ Việt Nam (UTC+7), người dùng đổi được trong giao diện bot. Bỏ trống giờ = tắt lượt đó.
// Lỡ giờ (máy tắt, đang bận) -> chạy ngay khi rảnh trong cùng ngày; lỗi -> thử lại sau 60 phút, tới hết ngày.
const VN_OFFSET_MS = 7 * 3600_000;

/** "HH:MM" -> số phút trong ngày (null = trống / sai). */
export function parseHHMM(v) {
  const m = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(String(v ?? '').trim());
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}
export const fmtHHMM = (min) => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;

/** Ngày lịch + số phút hiện tại theo giờ Việt Nam. */
export function vnClock(now = new Date()) {
  const v = new Date(now.getTime() + VN_OFFSET_MS);
  return { date: v.toISOString().slice(0, 10), minutes: v.getUTCHours() * 60 + v.getUTCMinutes() };
}

export const SLOTS = ['morning', 'evening'];

/**
 * Lượt đang tới hạn: giờ lượt đã qua trong ngày (giờ VN) mà hôm nay lượt đó chưa xong. Sáng ưu tiên trước tối.
 * done = { morning: 'YYYY-MM-DD', evening: 'YYYY-MM-DD' } (ngày lịch VN đã chạy xong); failAt = { slot: ms } (thử lại sau 60').
 */
export function dueSlot(now, cfg, done = {}, failAt = {}, retryMs = 60 * 60_000) {
  if (!cfg?.enabled) return null;
  const { date, minutes } = vnClock(now);
  for (const slot of SLOTS) {
    const at = parseHHMM(cfg[slot]);
    if (at === null || minutes < at || done[slot] === date) continue;
    if (failAt[slot] && now.getTime() - failAt[slot] < retryMs) continue;
    return slot;
  }
  return null;
}

/** Thời điểm lượt kế tiếp (Date) hoặc null nếu tắt cả 2. Lượt hôm nay chưa xong mà đã qua giờ -> bây giờ. */
export function nextSlotAt(now, cfg, done = {}) {
  if (!cfg?.enabled) return null;
  const { date, minutes } = vnClock(now);
  const dayStart = now.getTime() - minutes * 60_000 - (now.getTime() % 60_000);
  let best = null;
  for (const slot of SLOTS) {
    const at = parseHHMM(cfg[slot]);
    if (at === null) continue;
    let t;
    if (done[slot] !== date) t = at <= minutes ? now.getTime() : dayStart + at * 60_000;
    else t = dayStart + (24 * 60 + at) * 60_000;
    if (best === null || t < best) best = t;
  }
  return best === null ? null : new Date(best);
}
