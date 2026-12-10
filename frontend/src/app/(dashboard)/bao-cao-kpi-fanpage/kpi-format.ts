import type { BotRun, BotRunMode, FanpageKpiClip, FanpageKpiRow, KpiKindTotals, KpiUpdateCounts } from '@/lib/api/fanpage-kpi.api';

/** Định dạng dùng chung cho trang Báo cáo KPI Fanpage (giờ VN = UTC+7, không có giờ mùa hè). */
export const fmtNum = (n: number | null | undefined) => (n == null ? '—' : n.toLocaleString('vi-VN'));

/** "2026-11-30" -> "30/11" (withYear: "30/11/2026"). */
export const dmy = (d: string, withYear = false) => {
  const [y, m, day] = d.split('-');
  return withYear ? `${day}/${m}/${y}` : `${day}/${m}`;
};

/** "09:41", "09:41 27/11" hoặc "09:41:05" theo giờ VN. */
export const vnClock = (iso: string, withDate = false, withSeconds = false) => {
  const d = new Date(new Date(iso).getTime() + 7 * 3600 * 1000);
  const p = (n: number) => String(n).padStart(2, '0');
  const hm = `${p(d.getUTCHours())}:${p(d.getUTCMinutes())}${withSeconds ? `:${p(d.getUTCSeconds())}` : ''}`;
  return withDate ? `${hm} ${p(d.getUTCDate())}/${p(d.getUTCMonth() + 1)}` : hm;
};

export const sourceLabel: Record<BotRun['source'], string> = {
  web: 'Bấm trên web',
  schedule: 'Tự chạy theo lịch',
  manual: 'Chạy tay trên máy bot',
};

/**
 * Nhãn LOẠI lượt quét kèm NGÀY THẬT đã quét (không chỉ tên chế độ) - tránh nhầm như
 * "Ngày đã chốt còn thiếu" mà không biết là ngày nào.
 */
export function botRunTypeLabel(r: { mode: BotRunMode; date?: string; dates?: string[] }): string {
  const days = r.dates?.length ? r.dates.map((d) => dmy(d)).join(', ') : '';
  if (r.mode === 'today') {
    const d = r.date ?? r.dates?.[0];
    return `Tạm tính ngày ${d ? dmy(d) : 'hiện tại'} (tới lúc quét)`;
  }
  if (r.mode === 'date') return `Quét lại ngày ${r.date ? dmy(r.date) : days}`;
  if (r.mode === 'backfill') return `Quét bù số liệu reel ngày ${r.date ? dmy(r.date) : days}`;
  if (r.mode === 'range') return `Quét lại ${r.dates?.length ?? ''} ngày: ${days || (r.date ? dmy(r.date) : '')}`.replace('  ', ' ');
  if (r.mode === 'page') return `Quét riêng 1 Page${days ? `: ${days}` : ''}`;
  if (r.mode === 'newpages') return `Kéo số liệu Page mới${days ? `: ${days}` : ''}`;
  if (r.mode === 'weekly') {
    const ds = r.dates?.length ? r.dates : [];
    return ds.length ? `Tổng kết tuần ${dmy(ds[0])} – ${dmy(ds[ds.length - 1])}` : 'Tổng kết tuần';
  }
  return days ? `Quét bù ngày đã chốt: ${days}` : 'Quét bù ngày đã chốt (không còn ngày thiếu)';
}

/** "2026-12-01" ± n ngày (lịch thuần, không dính múi giờ). */
export const addDaysKpi = (d: string, n: number) => {
  const [y, m, day] = d.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, day + n)).toISOString().slice(0, 10);
};

/**
 * Khoảng ngày được chọn ở bộ lọc ngày: từ ngày CÓ dữ liệu đầu tiên tới ngày KPI hiện tại.
 * Chưa có dữ liệu nào -> chỉ ngày hiện tại. Backend cũ thiếu `firstDate` -> lấy ngày cũ nhất trong danh sách.
 */
export function kpiDateBounds(info: { currentKpiDate: string; firstDate?: string | null; dates: { date: string }[] }) {
  const oldest = info.dates.length ? info.dates.reduce((a, d) => (d.date < a ? d.date : a), info.dates[0].date) : null;
  const min = info.firstDate ?? oldest ?? info.currentKpiDate;
  return { min: min > info.currentKpiDate ? info.currentKpiDate : min, max: info.currentKpiDate };
}

/** Lùi / tiến 1 ngày trong khoảng cho phép (ra ngoài khoảng -> null). */
export function stepKpiDate(date: string, dir: -1 | 1, bounds: { min: string; max: string }): string | null {
  const next = addDaysKpi(date, dir);
  return next < bounds.min || next > bounds.max ? null : next;
}

/**
 * Trạng thái số liệu của ngày đang xem: chưa Page nào được quét (chưa chạy lượt sáng / tối nào) -> "Chưa tính" thay vì
 * "Tạm tính" (chưa có số liệu gì để tạm tính). Có Page đã quét: đã chốt / tạm tính (+ số Page đã quét nếu chưa đủ).
 */
export function reportStatusText(report?: { isFinal: boolean; summary: { pages: number; scannedPages: number } } | null): string {
  if (!report) return '—';
  if (!report.summary.scannedPages) return 'Chưa tính';
  const base = report.isFinal ? 'Đã chốt' : 'Tạm tính';
  return report.summary.scannedPages < report.summary.pages ? `${base} (${report.summary.scannedPages}/${report.summary.pages} Page)` : base;
}

/** Tên thứ (0 = CN). */
export const WEEKDAY_LABEL = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
/** "T2–T6" / "T2–T7" / "T2, T4, T6" / "Cả tuần". Thiếu -> mặc định T2–T6. */
export function workDaysText(days?: number[]): string {
  const list = days?.length ? [...days].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7)) : [1, 2, 3, 4, 5];
  if (list.length === 7) return 'Cả tuần';
  const order = list.map((d) => (d + 6) % 7); // T2 = 0 ... CN = 6
  const consecutive = order.every((v, i) => i === 0 || v === order[i - 1] + 1);
  if (consecutive && list.length > 2) return `${WEEKDAY_LABEL[list[0]]}–${WEEKDAY_LABEL[list[list.length - 1]]}`;
  return list.map((d) => WEEKDAY_LABEL[d]).join(', ');
}

export type RowFilter = 'all' | 'failed' | 'passed' | 'unscanned' | 'exempt';
export const ROW_FILTERS: Array<{ value: RowFilter; label: string; match: (r: FanpageKpiRow) => boolean }> = [
  { value: 'all', label: 'Tất cả', match: () => true },
  { value: 'failed', label: 'Chưa đạt', match: (r) => r.scanned && !r.passed && !(r.exempt ?? r.notStarted) },
  { value: 'passed', label: 'Đạt', match: (r) => r.passed },
  { value: 'unscanned', label: 'Chưa tính', match: (r) => !r.scanned && !(r.exempt ?? r.notStarted) },
  { value: 'exempt', label: 'Không chấm', match: (r) => !!(r.exempt ?? r.notStarted) },
];
/** Lọc bảng theo trạng thái KPI, người phụ trách, tên Page. */
export function filterRows(rows: FanpageKpiRow[], status: RowFilter, owner?: string, search = ''): FanpageKpiRow[] {
  const match = ROW_FILTERS.find((f) => f.value === status)?.match ?? (() => true);
  const q = search.trim().toLowerCase();
  return rows.filter((r) => match(r) && (!owner || r.ownerNames.includes(owner)) && (!q || r.pageName.toLowerCase().includes(q)));
}
/** "Đã chốt 35/37 Page · 2 chưa quét" - độ tin cậy số liệu ngày đang xem. */
export function reliabilityText(sm: { pages: number; exemptPages?: number; finalPages?: number; provisionalPages?: number; unscannedPages?: number }): string {
  const total = sm.pages + (sm.exemptPages ?? 0);
  const parts = [`Đã chốt ${sm.finalPages ?? 0}/${total} Page`];
  if (sm.provisionalPages) parts.push(`${sm.provisionalPages} tạm tính`);
  if (sm.unscannedPages) parts.push(`${sm.unscannedPages} chưa quét`);
  return parts.join(' · ');
}

/** Mục clip hay bài viết? Backend cũ không có `kind` -> clip. */
export const isPostItem = (c: { kind?: 'clip' | 'post' | null }) => c.kind === 'post';

/** "+3 bài viết" (ẩn khi 0 / backend cũ không có số bài viết). */
export const postsSuffix = (n: number | null | undefined) => (n && n > 0 ? `+${n.toLocaleString('vi-VN')} bài viết` : '');

/**
 * Thống kê TÁCH RIÊNG reel/video và bài viết của 1 dòng. Backend mới trả sẵn `reels` / `posts`; backend cũ -> tự tính từ
 * danh sách clip (bài viết không có lượt xem).
 */
export function splitKinds(r: { reels?: KpiKindTotals; posts?: KpiKindTotals; clips: FanpageKpiClip[] }): { reels: KpiKindTotals; posts: KpiKindTotals } {
  if (r.reels && r.posts) return { reels: r.reels, posts: r.posts };
  const zero = (): KpiKindTotals => ({ count: 0, views: 0, likes: 0, comments: 0, shares: 0 });
  const out = { reels: zero(), posts: zero() };
  for (const c of r.clips) {
    const t = isPostItem(c) ? out.posts : out.reels;
    t.count++;
    if (t === out.reels) t.views += c.views;
    t.likes += c.likes;
    t.comments += c.comments;
    t.shares += c.shares ?? 0;
  }
  return out;
}

/** "+2 mới · 5 cập nhật · 3 không đổi" (null = chưa có lượt tổng kết). */
export function updatesText(u: KpiUpdateCounts | null | undefined): string {
  if (!u) return '—';
  return `+${u.added} mới · ${u.updated} cập nhật · ${u.unchanged} không đổi`;
}
