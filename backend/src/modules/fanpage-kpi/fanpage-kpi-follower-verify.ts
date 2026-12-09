/**
 * XÁC MINH CỜ NGHI NGỜ BẰNG BOT (bot v1.1.0) - HÀM THUẦN.
 * Người quản lý bấm "Xác minh & quét đè" -> bot quét lại Page, đọc follower 2 lần (tải lại trang) rồi gửi `verify: true`.
 *  - Số đã xác minh GHI ĐÈ lên số đang hiển thị (mốc hôm nay) và các mốc gần đây còn mang số bị nghi (đọc nhầm);
 *  - cờ được gỡ, số đã xác minh được nhớ (`dismissedFollowers`) để không treo lại cờ cho số tương tự.
 * Không đọc được follower -> KHÔNG đổi gì (cờ giữ nguyên).
 */
import { similarFollowers } from './fanpage-kpi-followers';
import type { WatchRow } from './fanpage-kpi-follower-watch';

/** Chỉ sửa các mốc trong bấy nhiêu ngày gần đây. */
export const VERIFY_WINDOW_DAYS = 14;

export interface FollowerPoint {
  date: string;
  followers: number | null;
}

/** Theo dõi sau xác minh: gỡ cờ + nhớ số đã xác minh (người bỏ cờ = bot nên `dismissedById` = null). */
export function resolvedWatch(w: WatchRow, reading: number, pageCreatedDate: string | undefined, now: Date): WatchRow {
  return {
    ...w,
    ...(pageCreatedDate ? { pageCreatedDate } : {}),
    flag: null,
    flagFrom: null,
    flagTo: null,
    flaggedAt: null,
    confirmedAt: null,
    checkedAt: now,
    dismissedFollowers: reading,
    dismissedById: null,
  };
}

/**
 * Các mốc (ngày) cần ghi đè bằng số đã xác minh `reading`:
 *  - mốc `today` luôn là số đã xác minh;
 *  - `bad` (số bị nghi) KHÁC số đã xác minh -> mọi mốc còn mang số gần `bad` là đọc nhầm, sửa theo `reading`;
 *  - `bad` ≈ số đã xác minh (số thật) -> không sửa gì thêm.
 */
export function planCorrections(points: FollowerPoint[], bad: number | null, reading: number, today: string): string[] {
  const badIsWrong = bad != null && !similarFollowers(bad, reading);
  return points
    .filter((p) => p.followers != null && p.followers !== reading)
    .filter((p) => p.date === today || (badIsWrong && similarFollowers(bad!, p.followers!)))
    .map((p) => p.date);
}

const prevDay = (d: string): string => new Date(Date.parse(`${d}T00:00:00Z`) - 86400_000).toISOString().slice(0, 10);

/**
 * Follower mới (= follower ngày KPI - follower ngày KPI liền trước) cần tính lại sau khi sửa các ngày `changed`:
 * chính các ngày đó và ngày liền sau. Trả { date -> newFollowers | null } chỉ cho ngày CÓ dòng.
 */
export function recomputeNewFollowers(after: Map<string, number | null>, changed: string[]): Map<string, number | null> {
  const out = new Map<string, number | null>();
  const dates = new Set<string>();
  for (const d of changed) {
    dates.add(d);
    dates.add(new Date(Date.parse(`${d}T00:00:00Z`) + 86400_000).toISOString().slice(0, 10));
  }
  for (const d of dates) {
    if (!after.has(d)) continue;
    const cur = after.get(d);
    const prev = after.get(prevDay(d));
    out.set(d, cur != null && prev != null ? cur - prev : null);
  }
  return out;
}
