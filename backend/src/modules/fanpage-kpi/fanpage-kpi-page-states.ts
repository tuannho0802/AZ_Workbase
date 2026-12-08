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
  emptyStreak?: number;
  suspectHiddenAt?: Date | null;
  checkedAt: Date;
}

/** Bao nhiêu lượt LIÊN TIẾP không thấy video nào (Page có clip gần đây) thì gắn "Nghi bị ẩn / đổi link". */
export const SUSPECT_HIDDEN_STREAK = 2;
/** "Clip gần đây" = trong bấy nhiêu ngày. */
export const RECENT_CLIP_DAYS = 14;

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
  (a.lastError ?? null) === (b.lastError ?? null) &&
  (a.emptyStreak ?? 0) === (b.emptyStreak ?? 0) &&
  (a.suspectHiddenAt?.getTime?.() ?? null) === (b.suspectHiddenAt?.getTime?.() ?? null);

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
      emptyStreak: prev?.emptyStreak ?? 0,
      suspectHiddenAt: prev?.suspectHiddenAt ?? null,
      checkedAt: now,
    };
    let next: PageStateLike;
    if (p.noReels || (!p.ok && EMPTY_LIST_RE.test(p.error ?? '') && neverHadClips.has(id))) {
      next = { ...base, noReelsAt: prev?.noReelsAt ?? now, firstReelDate: null, lastError: null, lastErrorAt: null, emptyStreak: 0, suspectHiddenAt: null };
    } else if (p.ok) {
      const first = p.firstReelDate && YMD.test(p.firstReelDate) ? p.firstReelDate : null;
      const prevFirst = base.firstReelDate;
      const firstReelDate = first && prevFirst ? (first < prevFirst ? first : prevFirst) : (first ?? prevFirst);
      next = { ...base, noReelsAt: null, firstReelDate, lastError: null, lastErrorAt: null, emptyStreak: 0, suspectHiddenAt: null };
      if (!prev && !first) continue; // Page bình thường, chưa từng đánh dấu -> không cần dòng
    } else if (EMPTY_LIST_RE.test(p.error ?? '')) {
      // Page có clip gần đây mà không thấy video nào (phiên tốt): đếm lượt liên tiếp, đủ ngưỡng -> "Nghi bị ẩn / đổi link".
      const emptyStreak = (base.emptyStreak ?? 0) + 1;
      next = {
        ...base,
        lastError: String(p.error).slice(0, 300),
        lastErrorAt: now,
        emptyStreak,
        suspectHiddenAt: base.suspectHiddenAt ?? (emptyStreak >= SUSPECT_HIDDEN_STREAK ? now : null),
      };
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

export interface FinishRunInput {
  status: 'success' | 'failed';
  message?: string;
  dates?: string[];
  pagesOk?: number;
  pagesFailed?: string[];
  pages?: RunBotPage[];
}

/**
 * Bot báo Page "không thấy video nào ở tab Reels lẫn tab Video" (phiên Facebook VẪN TỐT - bot đã kiểm tra) = trong khoảng quét
 * Page không có reel nào (vd T7 / CN Page không đăng), KHÔNG phải lỗi:
 *  - Page chưa từng có clip -> đánh dấu "chưa có reel" (`noReels`);
 *  - Page đã có clip -> các ngày của lượt quét được ghi 0 clip (`zeroFill`). Ngày đang có clip vẫn được CHẶN GHI 0 giữ nguyên.
 * Lượt chỉ "lỗi" vì những Page này -> thành công. Trả kết quả đã sửa + Page cần ghi 0 clip.
 */
export function resolveEmptyPages(
  result: FinishRunInput,
  neverHadClips: ReadonlySet<number>,
  /** Page có clip trong 14 ngày gần đây: không thấy video nào là BẤT THƯỜNG (nghi bị ẩn / đổi link) -> KHÔNG ghi 0. */
  recentClips: ReadonlySet<number> = new Set(),
): { result: FinishRunInput; zeroFill: number[]; resolved: string[] } {
  const pages = result.pages ?? [];
  const empty = pages.filter((p) => !p.ok && !p.noReels && EMPTY_LIST_RE.test(p.error ?? '') && !recentClips.has(Number(p.fanpageId)));
  if (!empty.length) return { result, zeroFill: [], resolved: [] };
  const zeroFill: number[] = [];
  const resolvedNames = new Set<string>();
  const nextPages = pages.map((p) => {
    if (!empty.includes(p)) return p;
    resolvedNames.add(p.name);
    if (neverHadClips.has(Number(p.fanpageId)))
      return { ...p, noReels: true, error: 'Page chưa có reel / video nào - đánh dấu "chưa có reel", bỏ qua kéo bù.' };
    zeroFill.push(Number(p.fanpageId));
    return {
      ...p,
      ok: true,
      error: undefined,
      clipsFound: 0,
      diag: `Không có reel nào trong khoảng quét (phiên Facebook bình thường) - ghi 0 clip cho các ngày còn thiếu.${p.diag ? ` ${p.diag}` : ''}`.slice(0, 500),
    };
  });
  const realFailed = (result.pagesFailed ?? []).filter((n) => !resolvedNames.has(n));
  const othersBad = nextPages.some((p) => !p.ok && !p.noReels);
  const pagesOk = (result.pagesOk ?? 0) + zeroFill.length;
  const note = `${zeroFill.length ? `${zeroFill.length} Page không có reel trong khoảng quét (ghi 0 clip)` : ''}${zeroFill.length && empty.length > zeroFill.length ? ', ' : ''}${empty.length > zeroFill.length ? `${empty.length - zeroFill.length} Page chưa có reel nào` : ''}`;
  return {
    result: {
      ...result,
      pages: nextPages,
      pagesOk,
      pagesFailed: realFailed,
      status: result.status === 'failed' && !realFailed.length && !othersBad ? 'success' : result.status,
      message: `${result.message ?? ''}${result.message ? ' · ' : ''}Web: ${note}.`.slice(0, 1000),
    },
    zeroFill,
    resolved: [...resolvedNames],
  };
}

/** Câu đầu (tối đa `max` ký tự) của 1 lỗi dài. */
const firstSentence = (s: string, max = 80) => {
  const t = s.split(/[.\n]/)[0].trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
};

/**
 * Tóm tắt NGẮN của 1 lượt quét (hiện ở "Lịch sử chạy"): chỉ HÀNH ĐỘNG + kết quả, chi tiết từng Page / nhật ký xem ở "Chi tiết".
 *  - 1 Page: "GIÁ VÀNG HÔM NAY: chưa có reel" / "Giải mã giá vàng: 3 clip" / "A: lỗi - Timeout ..."
 *  - nhiều Page: "40/41 Page OK · 52 clip · 2 Page chưa có reel · lỗi: A"
 * Lượt dừng bằng tay / không có kết quả từng Page -> giữ lời nhắn của bot (cắt ngắn).
 */
export function conciseRunMessage(r: FinishRunInput): string {
  const msg = (r.message ?? '').trim();
  const pages = r.pages ?? [];
  if (!pages.length || msg.startsWith('Đã dừng bằng tay')) return msg.length > 200 ? `${msg.slice(0, 199)}…` : msg;
  const ok = pages.filter((p) => p.ok);
  const noReels = pages.filter((p) => p.noReels);
  const failed = pages.filter((p) => !p.ok && !p.noReels);
  const clips = ok.reduce((a, p) => a + (p.clipsFound ?? 0), 0);
  if (pages.length === 1) {
    const p = pages[0];
    const state = p.noReels ? 'chưa có reel' : p.ok ? `${p.clipsFound ?? 0} clip` : `lỗi - ${firstSentence(p.error ?? 'không rõ')}`;
    return `${p.name}: ${state}`.slice(0, 200);
  }
  const names = (list: RunBotPage[]) => `${list.slice(0, 3).map((p) => p.name).join(', ')}${list.length > 3 ? ` (+${list.length - 3})` : ''}`;
  return [
    `${ok.length}/${pages.length} Page OK`,
    `${clips} clip`,
    noReels.length ? `${noReels.length} Page chưa có reel` : '',
    failed.length ? `lỗi: ${names(failed)}` : '',
  ]
    .filter(Boolean)
    .join(' · ')
    .slice(0, 300);
}

export type PageLifecycle = 'no_reels' | 'suspect_hidden' | 'starting' | 'active' | 'silent';
/** Page mới đăng reel đầu tiên chưa đủ bấy nhiêu ngày = "Đang khởi động" (chưa tính KPI). */
export const STARTING_DAYS = 7;
/** Quá bấy nhiêu ngày không có clip = "Im lặng". */
export const SILENT_DAYS = 7;

const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);

/**
 * TRẠNG THÁI VÒNG ĐỜI Page (tính từ số liệu bot quét, dùng chung Báo cáo KPI + trang Fanpage):
 *  suspect_hidden (Nghi bị ẩn) > no_reels (Chưa có reel) > starting (Đang khởi động, < 7 ngày từ reel đầu tiên)
 *  > silent (Im lặng, > 7 ngày không có clip) > active (Hoạt động). Chưa có dữ liệu gì -> null.
 * `suggestInactive`: nên đổi Tình trạng Page sang "Ngưng hoạt động" (im lặng > 30 ngày / nghi bị ẩn > 3 ngày).
 */
export function pageLifecycle(
  input: { state?: Pick<PageStateLike, 'noReelsAt' | 'suspectHiddenAt' | 'firstReelDate'>; firstClipDate?: string | null; lastClipDate?: string | null },
  today: string,
  now: Date = new Date(),
): { status: PageLifecycle; since?: string; suggestInactive?: boolean } | null {
  const st = input.state;
  if (st?.suspectHiddenAt) {
    const days = (now.getTime() - new Date(st.suspectHiddenAt).getTime()) / 86400000;
    return { status: 'suspect_hidden', since: new Date(st.suspectHiddenAt).toISOString(), ...(days > 3 ? { suggestInactive: true } : {}) };
  }
  if (st?.noReelsAt) return { status: 'no_reels', since: new Date(st.noReelsAt).toISOString() };
  const first = [toYmdStr(st?.firstReelDate ?? null), input.firstClipDate ?? null].filter((x): x is string => !!x).sort()[0];
  if (!first) return null;
  if (daysBetween(first, today) < STARTING_DAYS) return { status: 'starting', since: first };
  const last = input.lastClipDate ?? null;
  if (last && daysBetween(last, today) > SILENT_DAYS) return { status: 'silent', since: last, ...(daysBetween(last, today) > 30 ? { suggestInactive: true } : {}) };
  return { status: 'active' };
}

/** Lý do KHÔNG chấm KPI 1 ngày của 1 Page (null = chấm bình thường). Thứ tự ưu tiên như dưới. */
export type KpiExempt = 'day_off' | 'no_reels' | 'suspect_hidden' | 'before_first_reel' | 'starting';
