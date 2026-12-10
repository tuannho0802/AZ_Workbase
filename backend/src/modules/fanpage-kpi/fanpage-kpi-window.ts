/**
 * Khung "ngày KPI" của Báo cáo KPI Fanpage: từ 9:00 ngày D đến 9:00 ngày D+1, giờ VN (UTC+7, VN không có giờ mùa hè).
 * Tách riêng để test dễ và để bot + server dùng CHUNG 1 cách tính.
 */
export const KPI_WINDOW_START_HOUR_VN = 9;
const VN_OFFSET_MS = 7 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

export function kpiWindow(date: string): { start: Date; end: Date } {
  const [y, m, d] = date.split('-').map(Number);
  const start = new Date(
    Date.UTC(y, m - 1, d, KPI_WINDOW_START_HOUR_VN) - VN_OFFSET_MS,
  );
  return { start, end: new Date(start.getTime() + DAY_MS) };
}

/** Ngày KPI chứa thời điểm `at` (trước 9:00 VN thì thuộc ngày KPI hôm trước). */
export function kpiDateOf(at: Date): string {
  const shifted = new Date(
    at.getTime() + VN_OFFSET_MS - KPI_WINDOW_START_HOUR_VN * 60 * 60 * 1000,
  );
  return shifted.toISOString().slice(0, 10);
}

export function previousDate(date: string): string {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d) - DAY_MS).toISOString().slice(0, 10);
}

/** Tổng kết tuần (bot v1.2.0): số ngày KPI quét lại trong 1 tuần = T2 -> T7 (Chủ nhật không quét). */
export const WEEKLY_SCAN_DAYS = 6;

/** Thứ 2 của tuần chứa `date` (tuần = T2 -> CN, ngày Chủ nhật thuộc tuần kết thúc hôm đó). */
export function weekStartOf(date: string): string {
  const [y, m, d] = date.split('-').map(Number);
  const t = Date.UTC(y, m - 1, d);
  const dow = new Date(t).getUTCDay(); // 0 = CN
  return new Date(t - ((dow + 6) % 7) * DAY_MS).toISOString().slice(0, 10);
}

/** Các ngày KPI T2 -> T7 (mặc định) của tuần chứa `date`. */
export function weekDates(date: string, days = WEEKLY_SCAN_DAYS): string[] {
  const start = Date.parse(`${weekStartOf(date)}T00:00:00Z`);
  return Array.from({ length: days }, (_, i) => new Date(start + i * DAY_MS).toISOString().slice(0, 10));
}
