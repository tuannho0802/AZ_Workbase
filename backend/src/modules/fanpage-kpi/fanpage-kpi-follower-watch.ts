/**
 * CỜ NGHI NGỜ follower từng Page - HÀM THUẦN. Hai loại:
 *  - spike: follower đột biến (cùng ngưỡng `isSuspiciousFollowers`, vd 0 -> 1.600);
 *  - young: Page tạo chưa quá 30 ngày mà đã từ 1.000 follower.
 * Cờ TREO tới khi: bot kiểm tra lại thấy số đã về mức cũ (đọc nhầm), hoặc người quản lý bấm "Bỏ cờ".
 */
import type { FanpageFollowerWatch } from '../../database/entities/fanpage-follower-watch.entity';
import { isSuspiciousFollowers, similarFollowers } from './fanpage-kpi-followers';
import { toYmdStr } from './fanpage-kpi-page-states';
import { vnDateOf } from './fanpage-kpi-sync.plan';

export const YOUNG_PAGE_DAYS = 30;
export const YOUNG_PAGE_FOLLOWERS = 1000;
const HOUR = 3600_000;

export type WatchRow = FanpageFollowerWatch;
export const emptyWatch = (fanpageId: number): WatchRow => ({
  fanpageId,
  pageCreatedDate: null,
  checkedAt: null,
  flag: null,
  flagFrom: null,
  flagTo: null,
  flaggedAt: null,
  confirmedAt: null,
  dismissedFollowers: null,
  dismissedById: null,
});

/** Tuổi Page (ngày), null = chưa biết ngày tạo. */
export function pageAgeDays(created: string | Date | null | undefined, now: Date): number | null {
  const ymd = toYmdStr(created ?? null);
  if (!ymd) return null;
  return Math.max(0, Math.round((Date.parse(vnDateOf(now)) - Date.parse(ymd)) / 86400_000));
}

const clear = (w: WatchRow): WatchRow => ({ ...w, flag: null, flagFrom: null, flagTo: null, flaggedAt: null, confirmedAt: null });
const raise = (w: WatchRow, flag: 'spike' | 'young', from: number | null, to: number, now: Date): WatchRow => ({ ...w, flag, flagFrom: from, flagTo: to, flaggedAt: now, confirmedAt: null });

/**
 * Trạng thái mới sau khi bot đọc được `reading`.
 * prev = mốc follower gần nhất; reverted = số vừa quay về mức trước cú nhảy; accepted = số được ghi vào số liệu.
 */
export function nextWatch(w: WatchRow, r: { reading: number; prev: number | null; reverted: boolean; accepted: boolean }, now: Date): WatchRow {
  const { reading, prev } = r;
  const dismissed = w.dismissedFollowers != null && similarFollowers(w.dismissedFollowers, reading);
  if (w.flag === 'spike' && w.flagTo != null) {
    if (w.flagFrom != null && similarFollowers(w.flagFrom, reading)) return clear(w);
    if (similarFollowers(w.flagTo, reading)) return r.accepted && !w.confirmedAt ? { ...w, confirmedAt: now } : w;
    return isSuspiciousFollowers(w.flagTo, reading) ? { ...w, flagTo: reading, confirmedAt: null } : w;
  }
  if (prev != null && isSuspiciousFollowers(prev, reading) && !r.reverted && !dismissed) return raise(w, 'spike', prev, reading, now);
  const age = pageAgeDays(w.pageCreatedDate, now);
  const young = age != null && age <= YOUNG_PAGE_DAYS && reading >= YOUNG_PAGE_FOLLOWERS && !dismissed;
  if (w.flag === 'young') return reading < YOUNG_PAGE_FOLLOWERS ? clear(w) : { ...w, flagTo: reading };
  return young && !w.flag ? raise(w, 'young', null, reading, now) : w;
}

/**
 * Cú nhảy ĐÃ LỠ GHI từ trước (chưa có cờ): `recent` = follower các mốc gần đây, MỚI NHẤT trước. Mốc mới nhất đã quay về mức
 * trước cú nhảy thì thôi.
 */
export function flagFromHistory(w: WatchRow, recent: number[], now: Date): WatchRow {
  const [a, b, c] = recent;
  if (w.flag || a == null) return w;
  return nextWatch(w, { reading: a, prev: b ?? null, reverted: c != null && similarFollowers(a, c), accepted: true }, now);
}

/** Page cần bot kiểm tra lại lúc rảnh: 'flag' (đang treo cờ) / 'age' (chưa biết ngày tạo) / null. */
export function recheckReason(w: WatchRow, now: Date): 'flag' | 'age' | null {
  const since = w.checkedAt ? now.getTime() - new Date(w.checkedAt).getTime() : Infinity;
  if (w.flag === 'spike') return since >= (w.confirmedAt ? 24 : 6) * HOUR ? 'flag' : null;
  if (!w.pageCreatedDate) return since >= 7 * 24 * HOUR ? 'age' : null;
  return null;
}
