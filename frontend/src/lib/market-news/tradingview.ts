import { CHART_INTERVALS, CHART_SYMBOLS, tvSymbolOf, VN_TZ } from './market-news.util';
import type { NewsFeedMode, ScreenerMarket } from './market-prefs';
import type { TvAttrs } from '@/components/market-news/TvElement';

/**
 * Cấu hình các widget nhúng của TradingView (định dạng script + JSON, tài liệu https://www.tradingview.com/widget-docs/).
 * Mỗi widget = 1 script `embed-widget-<tên>.js`; script đọc JSON trong thẻ của nó rồi tự tạo iframe. Hàm THUẦN.
 */
const BASE = 'https://s3.tradingview.com/external-embedding/';
export const TV_SCRIPTS = {
  overview: `${BASE}embed-widget-market-overview.js`,
  watchlist: `${BASE}embed-widget-market-quotes.js`,
  screener: `${BASE}embed-widget-screener.js`,
  news: `${BASE}embed-widget-timeline.js`,
} as const;

type Theme = 'light' | 'dark';
const LOCALE = 'vi_VN';

/**
 * Web Component (định dạng mới, docs "Manage layout and size"): thuộc tính kebab-case, widget tự lấp đầy khung CSS.
 * Module nạp từ widgets.tradingview-widget.com (theo hướng dẫn "Set up widget").
 */
const WC = 'https://widgets.tradingview-widget.com/w/en/';
export const TV_WC = {
  chart: { tag: 'tv-advanced-chart', src: `${WC}tv-advanced-chart.js` },
  ticker: { tag: 'tv-ticker-tape', src: `${WC}tv-ticker-tape.js` },
  mini: { tag: 'tv-mini-chart', src: `${WC}tv-mini-chart.js` },
} as const;

/** Khung giờ nội bộ ('D', 'W') -> giá trị của thẻ tv-advanced-chart ('1D', '1W'). */
const WC_INTERVAL: Record<string, string> = { D: '1D', W: '1W' };

/** Biểu đồ nâng cao: đổi mã ngay trong biểu đồ, thanh khoảng ngày, giờ VN; mobile bỏ thanh vẽ + bảng chi tiết. */
export function tvAdvancedChartAttrs(symbol: string, interval: string, theme: Theme, opts: { compact?: boolean } = {}): TvAttrs {
  const iv = CHART_INTERVALS.some((x) => x.value === interval) ? interval : 'D';
  return {
    symbol: tvSymbolOf(symbol),
    interval: WC_INTERVAL[iv] ?? iv,
    theme,
    timezone: VN_TZ,
    chartType: 'candles',
    allowSymbolChange: true,
    showDateRanges: true,
    showDrawingToolbar: !opts.compact,
    showDetails: !opts.compact,
    showHotlist: false,
    showPopupButton: false,
    storeSettings: false,
  };
}

/** Dải giá chạy ngang phía trên (Ticker Tape). */
export function tvTickerAttrs(theme: Theme): TvAttrs {
  return { symbols: CHART_SYMBOLS.map((s) => s.tv), theme, direction: 'horizontal', itemSize: 'compact', hideChart: true, showHover: true };
}

/** Mini chart nhỏ gọn (docs: thuộc tính `symbol`, `theme`). 4 mã hiện ở dải mini chart. */
export const MINI_SYMBOLS = ['XAUUSD', 'EURUSD', 'BTCUSD', 'US30'] as const;
export function tvMiniChartAttrs(symbol: string, theme: Theme): TvAttrs {
  return { symbol: tvSymbolOf(symbol), theme };
}

/** Danh sách theo dõi (bảng giá theo nhóm). */
export function tvWatchlistConfig(theme: Theme) {
  const sym = (values: string[]) => CHART_SYMBOLS.filter((s) => values.includes(s.value)).map((s) => ({ name: s.tv, displayName: s.label }));
  return {
    width: '100%',
    height: '100%',
    symbolsGroups: [
      { name: 'Kim loại & Dầu', originalName: 'Commodities', symbols: sym(['XAUUSD', 'XAGUSD', 'USOIL']) },
      { name: 'Forex', originalName: 'Forex', symbols: sym(['EURUSD', 'GBPUSD', 'USDJPY', 'AUDUSD', 'DXY']) },
      { name: 'Chỉ số & Crypto', originalName: 'Indices', symbols: sym(['US30', 'NAS100', 'BTCUSD']) },
    ],
    showSymbolLogo: true,
    isTransparent: false,
    colorTheme: theme,
    locale: LOCALE,
  };
}

/** Tổng quan thị trường (Market Overview): biểu đồ nhỏ + danh sách theo tab. */
export function tvMarketOverviewConfig(theme: Theme) {
  const tab = (title: string, originalTitle: string, values: string[]) => ({
    title,
    originalTitle,
    symbols: CHART_SYMBOLS.filter((s) => values.includes(s.value)).map((s) => ({ s: s.tv, d: s.label })),
  });
  return {
    colorTheme: theme,
    dateRange: '12M',
    showChart: true,
    locale: LOCALE,
    width: '100%',
    height: '100%',
    largeChartUrl: '',
    isTransparent: false,
    showSymbolLogo: true,
    showFloatingTooltip: true,
    tabs: [
      tab('Hàng hoá', 'Commodities', ['XAUUSD', 'XAGUSD', 'USOIL']),
      tab('Forex', 'Forex', ['EURUSD', 'GBPUSD', 'USDJPY', 'AUDUSD', 'DXY']),
      tab('Chỉ số', 'Indices', ['US30', 'NAS100']),
      tab('Crypto', 'Crypto', ['BTCUSD']),
    ],
  };
}

/** Bộ lọc thị trường (Screener). */
export function tvScreenerConfig(market: ScreenerMarket, theme: Theme) {
  return {
    width: '100%',
    height: '100%',
    defaultColumn: 'overview',
    defaultScreen: 'general',
    market,
    showToolbar: true,
    colorTheme: theme,
    locale: LOCALE,
    isTransparent: false,
  };
}

/** Tin TradingView (Timeline / News feed): tất cả, theo thị trường, hoặc theo mã đang xem ở biểu đồ. */
export function tvNewsConfig(mode: NewsFeedMode, symbol: string, theme: Theme) {
  const common = { isTransparent: false, displayMode: 'regular', width: '100%', height: '100%', colorTheme: theme, locale: LOCALE };
  if (mode === 'symbol') return { feedMode: 'symbol', symbol: tvSymbolOf(symbol), ...common };
  if (mode === 'all') return { feedMode: 'all_symbols', ...common };
  return { feedMode: 'market', market: mode, ...common };
}
