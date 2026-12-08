/**
 * Đánh dấu Page để bot KHÔNG kéo bù vô nghĩa và web KHÔNG báo nhiễu (bảng `fanpage_kpi_page_states`) - HÀM THUẦN.
 *  - Page mới chưa có reel nào (`noReelsAt`): bỏ khỏi danh sách "thiếu ngày", bot bỏ qua kéo bù + lượt sáng, lượt tối kiểm tra lại.
 *  - Ngày reel đầu tiên (`firstReelDate`): các ngày KPI trước ngày đó không thể có số liệu -> không tính thiếu, không kéo bù.
 *  - Lỗi quét gần nhất (`lastError` / `lastErrorAt`): web chỉ gắn "Kẹt" khi bot báo lỗi Page trong 24 giờ qua.
 * Bot (v1.0.7+) báo trong kết quả từng Page: `noReels: true` / `firstReelDate`. Bot nào cũng báo lỗi "không thấy video nào ở tab
 * Reels lẫn tab Video": Page CHƯA TỪNG có clip nào mà gặp lỗi này cũng được coi là Page chưa có reel.
 */
import type { RunBotPage } from './fanpage-kpi-run-details';

export interface PageStateLike {
  fanpageId: number;
  noReelsAt: Date | null;
  firstReelDate: string | null;
  lastError?: string | null;
  lastErrorAt?: Date | null;
  checkedAt: Date;
}

const YMD = /^\d{4}-\d{2}-\d{2}$/;
/** Lỗi bot báo khi cả tab Reels lẫn tab Video không liệt kê được video nào (phiên Facebook vẫn bình thường). */
export const EMPTY_LIST_RE = /Không thấy video nào ở tab Reels lẫn tab Video/i;

export const toYmdStr = (v: string | Date | null | undefined): string | null => {
  if (!v) return null;
  if (typeof v === 'string') return v.slice(0, 10);
  return `${v.getFullYear()}-${String(v.getMonth() + 1).padStart(2, '0')}-${String(v.getDate()).padStart(2, '0')}`;
};

const same = (a: PageStateLike, b: PageStateLike) =>
  (a.noReelsAt?.getTime?.() ?? null) === (b.noReelsAt?.getTime?.() ?? null) &&
  toYmdStr(a.firstReelDate) === toYmdStr(b.firstReelDate) &&
  (a.lastError ?? null) === (b.lastError ?? null);

/**
 * Từ kết quả từng Page bot báo -> trạng thái mới cần ghi (chỉ Page có thay đổi). Quy tắc:
 *  - `noReels`, hoặc lỗi "không thấy video nào" ở Page CHƯA TỪNG có clip (`neverHadClips`) -> đánh dấu chưa có reel;
 *  - quét OK -> xoá dấu chưa có reel + lỗi; có `firstReelDate` thì ghi (giữ ngày SỚM hơn nếu đã có);
 *  - lỗi khác -> ghi lỗi gần nhất (giữ các dấu khác).
 */
export function nextPageStates(
  existing: Map<number, PageStateLike>,
  pages: RunBotPage[],
  now: Date,
  neverHadClips: ReadonlySet<number> = new Set(),
): PageStateLike[] {
  const out: PageStateLike[] = [];
  for (const p of pages) {
    const id = Number(p.fanpageId);
    if (!Number.isInteger(id) || id <= 0) continue;
    const prev = existing.get(id);
    const base: PageStateLike = {
      fanpageId: id,
      noReelsAt: prev?.noReelsAt ?? null,
      firstReelDate: toYmdStr(prev?.firstReelDate ?? null),
      lastError: prev?.lastError ?? null,
      lastErrorAt: prev?.lastErrorAt ?? null,
      checkedAt: now,
    };
    let next: PageStateLike;
    if (p.noReels || (!p.ok && EMPTY_LIST_RE.test(p.error ?? '') && neverHadClips.has(id))) {
      next = { ...base, noReelsAt: prev?.noReelsAt ?? now, firstReelDate: null, lastError: null, lastErrorAt: null };
    } else if (p.ok) {
      const first = p.firstReelDate && YMD.test(p.firstReelDate) ? p.firstReelDate : null;
      const prevFirst = base.firstReelDate;
      const firstReelDate = first && prevFirst ? (first < prevFirst ? first : prevFirst) : (first ?? prevFirst);
      next = { ...base, noReelsAt: null, firstReelDate, lastError: null, lastErrorAt: null };
      if (!prev && !first) continue; // Page bình thường, chưa từng đánh dấu -> không cần dòng
    } else {
      next = { ...base, lastError: String(p.error ?? 'Quét lỗi').slice(0, 300), lastErrorAt: now };
    }
    if (prev && same(prev, next) && !(next.lastErrorAt && next.lastErrorAt !== prev.lastErrorAt)) continue;
    out.push(next);
  }
  return out;
}

/** Bỏ các ngày trước ngày reel đầu tiên khỏi danh sách ngày thiếu. */
export function datesFromFirstReel(dates: string[], state: Pick<PageStateLike, 'firstReelDate'> | undefined): string[] {
  const first = toYmdStr(state?.firstReelDate ?? null);
  return first ? dates.filter((d) => d >= first) : dates;
}

/** "Kẹt" = bot báo lỗi Page này trong khoảng này. */
export const FILL_STUCK_WINDOW_MS = 24 * 60 * 60 * 1000;

/**
 * Phân loại 1 Page còn thiếu ngày đã chốt (để web không báo nhiễu):
 *  - `new_page`: Page chưa có ngày nào đã chốt, hoặc mọi ngày thiếu đều TRƯỚC ngày có clip đầu tiên trong Workbase
 *    (Page mới / reel đầu tiên mới hơn lịch sử chung - ngày trước đó nhiều khả năng không có reel; bot tự xác nhận khi quét);
 *  - `gap`: thiếu ngày ở giữa / sau khi Page đã có clip -> thiếu thật, cần bù.
 * `stuck`: bot báo lỗi Page này trong 24 giờ qua (kèm lý do). Còn lại: đang / sẽ được bot bù.
 */
export function classifyMissing(
  page: { haveDays: number; missingDates: string[]; firstClipDate?: string | null },
  state: Pick<PageStateLike, 'lastError' | 'lastErrorAt'> | undefined,
  now: Date,
): { category: 'new_page' | 'gap'; status: 'filling' | 'stuck'; reason?: string; estimatedStart?: string } {
  const firstClip = page.firstClipDate ?? null;
  const allBefore = !!firstClip && page.missingDates.every((d) => d < firstClip);
  const category = page.haveDays === 0 || allBefore ? 'new_page' : 'gap';
  const errAt = state?.lastErrorAt ? new Date(state.lastErrorAt).getTime() : 0;
  const stuck = !!state?.lastError && now.getTime() - errAt <= FILL_STUCK_WINDOW_MS;
  return {
    category,
    status: stuck ? 'stuck' : 'filling',
    ...(stuck ? { reason: state!.lastError! } : {}),
    ...(allBefore ? { estimatedStart: firstClip! } : {}),
  };
}
