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

// ===================== TỔNG KẾT TUẦN (v1.2.0) =====================
// Mặc định 23:59 Chủ nhật (đổi được thứ + giờ ở giao diện bot): quét lại T2 -> T7 của tuần, từng Page lần lượt, gửi chế độ
// CẬP NHẬT (merge) - chỉ cập nhật / thêm reel, bài viết đọc được, KHÔNG xoá mục khác, không đụng follower.
const DAY_MS = 24 * 3600_000;
export const WEEKDAY_LABEL = ['Chủ nhật', 'Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7'];
/** Lỡ giờ tổng kết (máy tắt / đang bận lượt khác) -> vẫn chạy bù nếu chưa quá bấy nhiêu giờ sau mốc. */
export const WEEKLY_CATCHUP_MS = 36 * 3600_000;

const addDaysStr = (date, n) => new Date(Date.parse(`${date}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);
const weekdayOf = (date) => new Date(`${date}T00:00:00Z`).getUTCDay();

/** Thứ 2 của tuần chứa `date` (tuần = T2 -> CN; Chủ nhật thuộc tuần kết thúc hôm đó). Khớp backend weekStartOf(). */
export function weekStartOf(date) {
  return addDaysStr(date, -((weekdayOf(date) + 6) % 7));
}

/** Các ngày KPI T2 -> T7 của tuần chứa `date`. */
export function weekDatesOf(date, days = 6) {
  const start = weekStartOf(date);
  return Array.from({ length: days }, (_, i) => addDaysStr(start, i));
}

/**
 * Mốc tổng kết GẦN NHẤT đã tới (<= now): { cycle: 'YYYY-MM-DD' (ngày lịch VN của mốc), at: Date } hoặc null (tắt).
 * cfg = { enabled, weekly: 'HH:MM' | '', weeklyDay: 0..6 }.
 */
export function lastWeeklyAt(now, cfg) {
  if (!cfg?.enabled) return null;
  const at = parseHHMM(cfg.weekly);
  if (at === null) return null;
  const { date, minutes } = vnClock(now);
  const dayStart = now.getTime() - minutes * 60_000 - (now.getTime() % 60_000);
  for (let back = 0; back <= 7; back++) {
    const d = addDaysStr(date, -back);
    if (weekdayOf(d) !== Number(cfg.weeklyDay ?? 0)) continue;
    const t = dayStart - back * DAY_MS + at * 60_000;
    if (t <= now.getTime()) return { cycle: d, at: new Date(t) };
  }
  return null;
}

/** Lượt tổng kết đang tới hạn (trả `cycle`) hoặc null: mốc đã qua, chưa chạy xong cho mốc đó, còn trong 36 giờ chạy bù. */
export function weeklyDue(now, cfg, done = null, failAt = 0, retryMs = 60 * 60_000) {
  const last = lastWeeklyAt(now, cfg);
  if (!last || done === last.cycle) return null;
  if (now.getTime() - last.at.getTime() > WEEKLY_CATCHUP_MS) return null;
  if (failAt && now.getTime() - failAt < retryMs) return null;
  return last.cycle;
}

/** Thời điểm lượt tổng kết kế tiếp (Date) hoặc null (tắt). Đang tới hạn -> bây giờ. */
export function nextWeeklyAt(now, cfg, done = null) {
  const at = parseHHMM(cfg?.weekly);
  if (!cfg?.enabled || at === null) return null;
  if (weeklyDue(now, cfg, done)) return now;
  const { date, minutes } = vnClock(now);
  const dayStart = now.getTime() - minutes * 60_000 - (now.getTime() % 60_000);
  for (let ahead = 0; ahead <= 7; ahead++) {
    const d = addDaysStr(date, ahead);
    if (weekdayOf(d) !== Number(cfg.weeklyDay ?? 0)) continue;
    const t = dayStart + ahead * DAY_MS + at * 60_000;
    if (t > now.getTime()) return new Date(t);
  }
  return null;
}

/**
 * Các ngày KPI cần quét cho 1 mốc tổng kết: T2 -> T7, chỉ ngày ĐÃ BẮT ĐẦU (< ngày KPI hiện tại). Mốc rơi vào T7 / CN -> tuần
 * chứa mốc; mốc đặt T2 -> T6 (vd sáng T2) -> TUẦN TRƯỚC (tuần vừa xong), để luôn tổng kết trọn tuần.
 */
export function weeklyScanDates(cycle, currentKpiDate) {
  const dow = weekdayOf(cycle);
  const anchor = dow === 0 || dow === 6 ? cycle : addDaysStr(cycle, -7);
  return weekDatesOf(anchor).filter((d) => d < currentKpiDate);
}
