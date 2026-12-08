/**
 * Đánh dấu Page để bot KHÔNG kéo bù vô nghĩa (bảng `fanpage_kpi_page_states`) - HÀM THUẦN.
 *  - Page mới chưa có reel nào (`noReelsAt`): bỏ khỏi danh sách "thiếu ngày", bot bỏ qua kéo bù + lượt sáng, lượt tối kiểm tra lại.
 *  - Ngày reel đầu tiên (`firstReelDate`): các ngày KPI trước ngày đó không thể có số liệu -> không tính thiếu, không kéo bù.
 * Bot (v1.0.7) báo trong kết quả từng Page của lượt quét: `noReels: true` / `firstReelDate: 'YYYY-MM-DD'`.
 */
import type { RunBotPage } from './fanpage-kpi-run-details';

export interface PageStateLike {
  fanpageId: number;
  noReelsAt: Date | null;
  firstReelDate: string | null;
  checkedAt: Date;
}

const YMD = /^\d{4}-\d{2}-\d{2}$/;
export const toYmdStr = (v: string | Date | null | undefined): string | null => {
  if (!v) return null;
  if (typeof v === 'string') return v.slice(0, 10);
  return `${v.getFullYear()}-${String(v.getMonth() + 1).padStart(2, '0')}-${String(v.getDate()).padStart(2, '0')}`;
};

/**
 * Từ kết quả từng Page bot báo -> trạng thái mới cần ghi (chỉ Page có thay đổi). Quy tắc:
 *  - `noReels` -> đánh dấu chưa có reel (giữ mốc lần đầu thấy), bỏ ngày reel đầu tiên;
 *  - quét OK có reel -> xoá dấu "chưa có reel"; có `firstReelDate` thì ghi (giữ ngày SỚM hơn nếu đã có);
 *  - Page lỗi / bỏ qua vì lý do khác -> không đổi gì.
 */
export function nextPageStates(existing: Map<number, PageStateLike>, pages: RunBotPage[], now: Date): PageStateLike[] {
  const out: PageStateLike[] = [];
  for (const p of pages) {
    const id = Number(p.fanpageId);
    if (!Number.isInteger(id) || id <= 0) continue;
    const prev = existing.get(id);
    if (p.noReels) {
      out.push({ fanpageId: id, noReelsAt: prev?.noReelsAt ?? now, firstReelDate: null, checkedAt: now });
      continue;
    }
    if (!p.ok) continue;
    const first = p.firstReelDate && YMD.test(p.firstReelDate) ? p.firstReelDate : null;
    const prevFirst = toYmdStr(prev?.firstReelDate ?? null);
    const firstReelDate = first && prevFirst ? (first < prevFirst ? first : prevFirst) : (first ?? prevFirst);
    if (!prev && !first) continue; // Page bình thường, chưa từng đánh dấu -> không cần dòng
    if (prev && !prev.noReelsAt && firstReelDate === prevFirst) continue;
    out.push({ fanpageId: id, noReelsAt: null, firstReelDate, checkedAt: now });
  }
  return out;
}

/** Bỏ các ngày trước ngày reel đầu tiên khỏi danh sách ngày thiếu. */
export function datesFromFirstReel(dates: string[], state: Pick<PageStateLike, 'firstReelDate'> | undefined): string[] {
  const first = toYmdStr(state?.firstReelDate ?? null);
  return first ? dates.filter((d) => d >= first) : dates;
}

/** Sau bao lâu kể từ khi Page được thêm mà vẫn thiếu ngày thì coi là "kẹt" (bot thường bù xong trong vài giờ). */
export const FILL_STUCK_AFTER_MS = 24 * 60 * 60 * 1000;

export interface FillStatus {
  /** filling = bot đang / sẽ bù khi rảnh; stuck = bù mãi chưa được, cần người xem. */
  status: 'filling' | 'stuck';
  reason?: string;
}

/**
 * Trạng thái kéo bù của 1 Page còn thiếu ngày (huy hiệu "Đang kéo bù" / "Kẹt" trên web):
 *  - lượt quét trong 24 giờ gần nhất báo Page này lỗi -> Kẹt (kèm lý do của bot);
 *  - Page đã thêm hơn 24 giờ mà vẫn thiếu -> Kẹt (link sai / Page ẩn / tài khoản bot không xem được);
 *  - còn lại -> Đang kéo bù.
 */
export function fillStatus(
  page: { name: string; addedAt?: Date | string | null },
  recentRuns: Array<{ startedAt: string; pagesFailed?: string[]; message?: string }>,
  now: Date,
): FillStatus {
  const dayAgo = now.getTime() - FILL_STUCK_AFTER_MS;
  const failedRun = recentRuns.find((r) => new Date(r.startedAt).getTime() >= dayAgo && r.pagesFailed?.includes(page.name));
  if (failedRun) {
    const at = new Date(new Date(failedRun.startedAt).getTime() + 7 * 3600_000);
    const hm = `${String(at.getUTCHours()).padStart(2, '0')}:${String(at.getUTCMinutes()).padStart(2, '0')} ${String(at.getUTCDate()).padStart(2, '0')}/${String(at.getUTCMonth() + 1).padStart(2, '0')}`;
    return { status: 'stuck', reason: `Lượt quét lúc ${hm} báo Page này lỗi - xem "Chi tiết" lượt đó trong Lịch sử chạy.` };
  }
  if (page.addedAt && new Date(page.addedAt).getTime() < dayAgo) {
    return {
      status: 'stuck',
      reason: 'Đã hơn 24 giờ mà bot vẫn chưa bù đủ số liệu - kiểm tra link Page, Page có bị ẩn không, tài khoản Facebook của bot có xem được Page không.',
    };
  }
  return { status: 'filling' };
}
