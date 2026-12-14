import type { EconomicEvent, EventImpact, MarketSyncResult } from '../api/market-news.api';

export const VN_TZ = 'Asia/Ho_Chi_Minh';
const DAY_MS = 86_400_000;
const VN_OFFSET_MS = 7 * 3600_000;

/** Thứ 2 00:00 giờ VN của tuần chứa `now` (+ `weekOffset` tuần), dạng Date (UTC). */
export function weekStartVn(now: Date, weekOffset = 0): Date {
  const vn = new Date(now.getTime() + VN_OFFSET_MS);
  const dow = (vn.getUTCDay() + 6) % 7;
  return new Date(Date.UTC(vn.getUTCFullYear(), vn.getUTCMonth(), vn.getUTCDate() - dow + weekOffset * 7) - VN_OFFSET_MS);
}

export const addDays = (d: Date, n: number) => new Date(d.getTime() + n * DAY_MS);

const dayKeyFmt = new Intl.DateTimeFormat('en-CA', { timeZone: VN_TZ, year: 'numeric', month: '2-digit', day: '2-digit' });
const dayLabelFmt = new Intl.DateTimeFormat('vi-VN', { timeZone: VN_TZ, weekday: 'long', day: '2-digit', month: '2-digit' });
const timeFmt = new Intl.DateTimeFormat('vi-VN', { timeZone: VN_TZ, hour: '2-digit', minute: '2-digit', hour12: false });
const dateTimeFmt = new Intl.DateTimeFormat('vi-VN', { timeZone: VN_TZ, hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit', hour12: false });

/** "YYYY-MM-DD" theo giờ VN. */
export const vnDayKey = (iso: string | Date) => dayKeyFmt.format(new Date(iso));
export const vnTime = (iso: string | Date) => timeFmt.format(new Date(iso));
export const vnDateTime = (iso: string | Date) => dateTimeFmt.format(new Date(iso));
/** "14/12" theo giờ VN (tự ghép - Intl vi-VN có môi trường in "14-12"). */
export const vnShortDate = (iso: string | Date) => {
  const [, m, d] = vnDayKey(iso).split('-');
  return `${d}/${m}`;
};

export interface EventDayGroup {
  key: string;
  label: string;
  isToday: boolean;
  events: EconomicEvent[];
}

/** Gom sự kiện theo NGÀY giờ VN (giữ thứ tự thời gian), đánh dấu hôm nay. */
export function groupEventsByVnDay(events: EconomicEvent[], now = new Date()): EventDayGroup[] {
  const today = vnDayKey(now);
  const groups = new Map<string, EventDayGroup>();
  for (const e of [...events].sort((a, b) => a.eventAt.localeCompare(b.eventAt))) {
    const key = vnDayKey(e.eventAt);
    let g = groups.get(key);
    if (!g) {
      const label = dayLabelFmt.format(new Date(e.eventAt));
      g = { key, label: label.charAt(0).toUpperCase() + label.slice(1), isToday: key === today, events: [] };
      groups.set(key, g);
    }
    g.events.push(e);
  }
  return [...groups.values()];
}

export const IMPACT_META: Record<EventImpact, { label: string; color: string; order: number }> = {
  high: { label: 'Cao', color: 'red', order: 0 },
  medium: { label: 'Trung bình', color: 'orange', order: 1 },
  low: { label: 'Thấp', color: 'gold', order: 2 },
  holiday: { label: 'Nghỉ lễ', color: 'default', order: 3 },
  other: { label: 'Khác', color: 'default', order: 4 },
};

export const CALENDAR_CURRENCIES = ['USD', 'EUR', 'GBP', 'JPY', 'AUD', 'NZD', 'CAD', 'CHF', 'CNY'] as const;

/** Mã biểu đồ hay dùng (TradingView). `XAUUSD` mặc định. */
export const CHART_SYMBOLS: ReadonlyArray<{ value: string; label: string; tv: string }> = [
  { value: 'XAUUSD', label: 'Vàng (XAU/USD)', tv: 'OANDA:XAUUSD' },
  { value: 'XAGUSD', label: 'Bạc (XAG/USD)', tv: 'OANDA:XAGUSD' },
  { value: 'EURUSD', label: 'EUR/USD', tv: 'FX:EURUSD' },
  { value: 'GBPUSD', label: 'GBP/USD', tv: 'FX:GBPUSD' },
  { value: 'USDJPY', label: 'USD/JPY', tv: 'FX:USDJPY' },
  { value: 'AUDUSD', label: 'AUD/USD', tv: 'FX:AUDUSD' },
  { value: 'DXY', label: 'Chỉ số USD (DXY)', tv: 'TVC:DXY' },
  { value: 'USOIL', label: 'Dầu WTI', tv: 'TVC:USOIL' },
  { value: 'US30', label: 'Dow Jones (US30)', tv: 'OANDA:US30USD' },
  { value: 'NAS100', label: 'Nasdaq 100', tv: 'OANDA:NAS100USD' },
  { value: 'BTCUSD', label: 'Bitcoin (BTC/USD)', tv: 'BITSTAMP:BTCUSD' },
];

export const CHART_INTERVALS = [
  { value: '15', label: '15 phút' },
  { value: '60', label: '1 giờ' },
  { value: '240', label: '4 giờ' },
  { value: 'D', label: '1 ngày' },
  { value: 'W', label: '1 tuần' },
] as const;

export const TRADINGVIEW_WIDGET_SRC = 'https://s3.tradingview.com/external-embedding/embed-widget-advanced-chart.js';

/**
 * Cấu hình widget "Advanced Chart" chính thức của TradingView (https://www.tradingview.com/widget-docs/) - script
 * `TRADINGVIEW_WIDGET_SRC` đọc JSON này rồi tự tạo iframe tới tradingview-widget.com. Mã / khung lạ -> XAUUSD / 1 giờ.
 */
export function tradingViewWidgetConfig(symbol: string, interval: string, theme: 'light' | 'dark') {
  const s = CHART_SYMBOLS.find((x) => x.value === symbol) ?? CHART_SYMBOLS[0];
  const iv = CHART_INTERVALS.some((x) => x.value === interval) ? interval : '60';
  return {
    autosize: true,
    symbol: s.tv,
    interval: iv,
    timezone: VN_TZ,
    theme,
    style: '1',
    locale: 'vi_VN',
    withdateranges: true,
    hide_side_toolbar: false,
    allow_symbol_change: false,
    save_image: false,
    calendar: false,
    support_host: 'https://www.tradingview.com',
  };
}

/** Tóm tắt kết quả đồng bộ tay thành 1 câu cho toast. */
export function describeSyncResult(r: MarketSyncResult): { type: 'success' | 'warning' | 'error'; text: string } {
  if (r.skipped === 'RUNNING') return { type: 'warning', text: 'Đang có lượt đồng bộ khác chạy, thử lại sau ít phút.' };
  const n = r.news;
  const c = r.calendar;
  const parts = [
    n ? (n.status === 'failed' ? 'Tin tức: lỗi' : `Tin tức: +${n.affected} bài mới`) : null,
    c ? (c.status === 'failed' ? 'Lịch kinh tế: lỗi' : `Lịch kinh tế: ${c.affected} sự kiện`) : null,
  ].filter(Boolean);
  const statuses = [n?.status, c?.status].filter(Boolean);
  const type = statuses.every((s) => s === 'success') ? 'success' : statuses.every((s) => s === 'failed') ? 'error' : 'warning';
  const firstErr = [...(n?.errors ?? []), ...(c?.errors ?? [])][0];
  return { type, text: parts.join(' · ') + (type !== 'success' && firstErr ? ` (${firstErr})` : '') };
}
