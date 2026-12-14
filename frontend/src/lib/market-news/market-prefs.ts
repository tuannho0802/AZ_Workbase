import type { EventImpact } from '../api/market-news.api';
import { CALENDAR_CURRENCIES, CHART_INTERVALS, CHART_SYMBOLS } from './market-news.util';

/**
 * Nhớ cách xem trang "Tin tức thị trường" của từng người (localStorage, theo user + theo trình duyệt): tab đang mở,
 * danh mục tin, bộ lọc lịch kinh tế, widget TradingView nào đang bật + mã / khung / nguồn tin. Dữ liệu hỏng / giá trị
 * lạ -> bỏ qua trường đó (dùng mặc định). Không lưu ô tìm kiếm, trang hiện tại, tuần đang xem.
 */
export const MARKET_WIDGETS = [
  'ticker',
  'mini',
  'symbolInfo',
  'chart',
  'watchlist',
  'technical',
  'events',
  'overview',
  'news',
  'crossRates',
  'forexHeatmap',
  'cryptoHeatmap',
  'stockHeatmap',
  'screener',
] as const;
export type MarketWidget = (typeof MARKET_WIDGETS)[number];

export const MARKET_WIDGET_LABELS: Record<MarketWidget, string> = {
  ticker: 'Ticker giá chạy',
  mini: 'Mini chart (4 mã)',
  symbolInfo: 'Thông tin mã',
  technical: 'Phân tích kỹ thuật',
  events: 'Lịch kinh tế TradingView',
  crossRates: 'Tỷ giá chéo Forex',
  forexHeatmap: 'Bản đồ nhiệt Forex',
  cryptoHeatmap: 'Bản đồ nhiệt Crypto',
  stockHeatmap: 'Bản đồ nhiệt cổ phiếu Mỹ',
  chart: 'Biểu đồ',
  watchlist: 'Danh sách theo dõi',
  overview: 'Tổng quan thị trường',
  news: 'Tin TradingView',
  screener: 'Bộ lọc (Screener)',
};

export const MARKET_TABS = ['news', 'calendar', 'chart'] as const;
export type MarketTab = (typeof MARKET_TABS)[number];

export const NEWS_FEED_MODES = ['all', 'forex', 'crypto', 'stock', 'symbol'] as const;
export type NewsFeedMode = (typeof NEWS_FEED_MODES)[number];
export const NEWS_FEED_LABELS: Record<NewsFeedMode, string> = {
  all: 'Tất cả',
  forex: 'Forex',
  crypto: 'Tiền điện tử',
  stock: 'Chứng khoán',
  symbol: 'Theo mã đang xem',
};

export const SCREENER_MARKETS = ['forex', 'crypto', 'america'] as const;
export type ScreenerMarket = (typeof SCREENER_MARKETS)[number];
export const SCREENER_MARKET_LABELS: Record<ScreenerMarket, string> = { forex: 'Forex', crypto: 'Tiền điện tử', america: 'Cổ phiếu Mỹ' };

const IMPACTS: readonly EventImpact[] = ['high', 'medium', 'low', 'holiday'];

export interface MarketPrefs {
  tab: MarketTab;
  newsCategory: string;
  calendarImpacts: EventImpact[];
  calendarCurrencies: string[];
  widgets: Record<MarketWidget, boolean>;
  /** Dải Market Data (bảng giá trải ngang) ở tab Tin tức + Lịch kinh tế. */
  marketStrip: boolean;
  symbol: string;
  interval: string;
  newsFeed: NewsFeedMode;
  screenerMarket: ScreenerMarket;
}

export const DEFAULT_MARKET_PREFS: MarketPrefs = {
  tab: 'news',
  newsCategory: '',
  calendarImpacts: [...IMPACTS],
  calendarCurrencies: [],
  // Widget mới thêm sau -> người đã lưu prefs cũ cũng thấy (thiếu khoá = lấy mặc định, xem parseMarketPrefs).
  widgets: {
    ticker: true,
    mini: true,
    symbolInfo: true,
    chart: true,
    watchlist: true,
    technical: true,
    events: true,
    overview: true,
    news: true,
    crossRates: true,
    forexHeatmap: true,
    cryptoHeatmap: true,
    stockHeatmap: true,
    screener: true,
  },
  marketStrip: true,
  symbol: 'XAUUSD',
  interval: 'D',
  newsFeed: 'all',
  screenerMarket: 'forex',
};

export const marketPrefsKey = (userId: number) => `azw:market-news:prefs:v1:${userId}`;

const pick = <T extends string>(v: unknown, allowed: readonly T[], fallback: T): T => (allowed.includes(v as T) ? (v as T) : fallback);

export function parseMarketPrefs(raw: unknown): MarketPrefs {
  const d = DEFAULT_MARKET_PREFS;
  if (!raw || typeof raw !== 'object') return structuredClone(d);
  const r = raw as Record<string, unknown>;
  const w = (r.widgets && typeof r.widgets === 'object' ? r.widgets : {}) as Record<string, unknown>;
  const strArr = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : null);
  const impacts = strArr(r.calendarImpacts)?.filter((x): x is EventImpact => IMPACTS.includes(x as EventImpact));
  const currencies = strArr(r.calendarCurrencies)?.filter((x) => (CALENDAR_CURRENCIES as readonly string[]).includes(x));
  return {
    tab: pick(r.tab, MARKET_TABS, d.tab),
    newsCategory: typeof r.newsCategory === 'string' && /^[a-z_]{0,30}$/.test(r.newsCategory) ? r.newsCategory : d.newsCategory,
    calendarImpacts: impacts ? [...new Set(impacts)] : [...d.calendarImpacts],
    calendarCurrencies: currencies ? [...new Set(currencies)] : [],
    widgets: Object.fromEntries(MARKET_WIDGETS.map((k) => [k, typeof w[k] === 'boolean' ? (w[k] as boolean) : d.widgets[k]])) as Record<MarketWidget, boolean>,
    marketStrip: typeof r.marketStrip === 'boolean' ? r.marketStrip : d.marketStrip,
    symbol: pick(r.symbol, CHART_SYMBOLS.map((s) => s.value), d.symbol),
    interval: pick(r.interval, CHART_INTERVALS.map((i) => i.value), d.interval),
    newsFeed: pick(r.newsFeed, NEWS_FEED_MODES, d.newsFeed),
    screenerMarket: pick(r.screenerMarket, SCREENER_MARKETS, d.screenerMarket),
  };
}

export function readMarketPrefs(userId: number | null | undefined): MarketPrefs {
  if (!userId || typeof window === 'undefined') return structuredClone(DEFAULT_MARKET_PREFS);
  try {
    const raw = window.localStorage.getItem(marketPrefsKey(userId));
    return parseMarketPrefs(raw ? JSON.parse(raw) : null);
  } catch {
    return structuredClone(DEFAULT_MARKET_PREFS);
  }
}

export function writeMarketPrefs(userId: number | null | undefined, prefs: MarketPrefs) {
  if (!userId || typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(marketPrefsKey(userId), JSON.stringify(prefs));
  } catch {
    // Trình duyệt chặn storage / hết chỗ - chỉ giữ trong phiên.
  }
}
