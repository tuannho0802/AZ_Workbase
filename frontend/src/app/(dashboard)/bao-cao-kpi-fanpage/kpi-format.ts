import type { BotRun, BotRunMode } from '@/lib/api/fanpage-kpi.api';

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
  if (r.mode === 'newpages') return `Kéo số liệu Page mới${days ? `: ${days}` : ''}`;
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
