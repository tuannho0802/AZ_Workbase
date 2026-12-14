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
      { name: 'Forex', originalName: 'Forex', symbols: sym(['EURUSD', 'GBPUSD', 'USDJPY', 'AUDUSD', 'USDCAD', 'USDCHF']) },
      { name: 'Chỉ số & Crypto', originalName: 'Indices', symbols: sym(['US30', 'NAS100', 'BTCUSD']) },
    ],
    showSymbolLogo: true,
    isTransparent: false,
    colorTheme: theme,
    locale: LOCALE,
  };
}

/**
 * Market Data ở tab Tin tức + Lịch kinh tế: TÁCH 2 bảng đặt cạnh nhau (1 bảng trải ngang để trống cả mảng giữa cột Tên
 * và cột giá). Chia đều: mỗi bảng 2 nhóm x 3 mã = 6 dòng (2 bảng cao bằng nhau, không ô trống):
 * trái Kim loại & Dầu + Chỉ số & Crypto, phải Forex chính + Forex khác. Đủ 12 mã của CHART_SYMBOLS, không trùng.
 */
export const MARKET_DATA_TABLES: ReadonlyArray<ReadonlyArray<{ name: string; originalName: string; values: readonly string[] }>> = [
  [
    { name: 'Kim loại & Dầu', originalName: 'Commodities', values: ['XAUUSD', 'XAGUSD', 'USOIL'] },
    { name: 'Chỉ số & Crypto', originalName: 'Indices', values: ['US30', 'NAS100', 'BTCUSD'] },
  ],
  [
    { name: 'Forex chính', originalName: 'Forex', values: ['EURUSD', 'GBPUSD', 'USDJPY'] },
    { name: 'Forex khác', originalName: 'Forex', values: ['AUDUSD', 'USDCAD', 'USDCHF'] },
  ],
];

/** Cấu hình market-quotes cho 1 bảng Market Data (index 0 = trái, 1 = phải). */
export function tvMarketDataConfig(index: 0 | 1, theme: Theme) {
  return {
    width: '100%',
    height: '100%',
    symbolsGroups: MARKET_DATA_TABLES[index].map((g) => ({
      name: g.name,
      originalName: g.originalName,
      symbols: CHART_SYMBOLS.filter((s) => g.values.includes(s.value)).map((s) => ({ name: s.tv, displayName: s.label })),
    })),
    showSymbolLogo: true,
    isTransparent: false,
    colorTheme: theme,
    locale: LOCALE,
  };
}

// ───────────── Widget bổ sung ở tab Biểu đồ (script + JSON, docs widget-docs: Symbol details, Calendars, Heatmaps) ─────────────

export const TV_EXTRA_SCRIPTS = {
  symbolInfo: `${BASE}embed-widget-symbol-info.js`,
  technical: `${BASE}embed-widget-technical-analysis.js`,
  events: `${BASE}embed-widget-events.js`,
  crossRates: `${BASE}embed-widget-forex-cross-rates.js`,
  forexHeatmap: `${BASE}embed-widget-forex-heat-map.js`,
  cryptoHeatmap: `${BASE}embed-widget-crypto-coins-heatmap.js`,
  stockHeatmap: `${BASE}embed-widget-stock-heatmap.js`,
} as const;

/** Tiền tệ cho Tỷ giá chéo / Bản đồ nhiệt Forex (8 đồng tiền chính). */
export const FOREX_CURRENCIES = ['USD', 'EUR', 'GBP', 'JPY', 'AUD', 'CAD', 'CHF', 'NZD'] as const;

/** Khung giờ nội bộ -> giá trị `interval` của widget Phân tích kỹ thuật. */
const TA_INTERVAL: Record<string, string> = { '15': '15m', '60': '1h', '240': '4h', D: '1D', W: '1W' };

/** Thông tin mã (giá, thay đổi, biên độ ngày) - theo mã đang chọn ở biểu đồ. */
export function tvSymbolInfoConfig(symbol: string, theme: Theme) {
  return { symbol: tvSymbolOf(symbol), width: '100%', locale: LOCALE, colorTheme: theme, isTransparent: false };
}

/** Phân tích kỹ thuật (đồng hồ Bán / Mua theo dao động + trung bình động) - theo mã + khung đang chọn. */
export function tvTechnicalConfig(symbol: string, interval: string, theme: Theme) {
  return {
    interval: TA_INTERVAL[interval] ?? '1D',
    width: '100%',
    height: '100%',
    isTransparent: false,
    symbol: tvSymbolOf(symbol),
    showIntervalTabs: true,
    displayMode: 'single',
    locale: LOCALE,
    colorTheme: theme,
  };
}

/** Lịch kinh tế của TradingView (bổ sung cho lịch Forex Factory ở tab Lịch kinh tế): mức Trung bình + Cao. */
export function tvEventsConfig(theme: Theme) {
  return {
    colorTheme: theme,
    isTransparent: false,
    width: '100%',
    height: '100%',
    locale: LOCALE,
    importanceFilter: '0,1',
    countryFilter: 'us,eu,gb,jp,au,ca,ch,cn,nz',
  };
}

/** Tỷ giá chéo giữa 8 đồng tiền chính. */
export function tvCrossRatesConfig(theme: Theme) {
  return { width: '100%', height: '100%', currencies: [...FOREX_CURRENCIES], isTransparent: false, colorTheme: theme, locale: LOCALE };
}

/** Bản đồ nhiệt Forex (mạnh / yếu tương đối giữa 8 đồng tiền). */
export function tvForexHeatmapConfig(theme: Theme) {
  return { width: '100%', height: '100%', currencies: [...FOREX_CURRENCIES], isTransparent: false, colorTheme: theme, locale: LOCALE };
}

/** Bản đồ nhiệt Crypto (khối theo vốn hoá, màu theo % thay đổi). */
export function tvCryptoHeatmapConfig(theme: Theme) {
  return {
    dataSource: 'Crypto',
    blockSize: 'market_cap_calc',
    blockColor: 'change',
    locale: LOCALE,
    symbolUrl: '',
    colorTheme: theme,
    hasTopBar: false,
    isDataSetEnabled: false,
    isZoomEnabled: true,
    hasSymbolTooltip: true,
    isMonoSize: false,
    width: '100%',
    height: '100%',
  };
}

/** Bản đồ nhiệt cổ phiếu Mỹ (S&P 500, nhóm theo ngành). */
export function tvStockHeatmapConfig(theme: Theme) {
  return {
    exchanges: [],
    dataSource: 'SPX500',
    grouping: 'sector',
    blockSize: 'market_cap_basic',
    blockColor: 'change',
    locale: LOCALE,
    symbolUrl: '',
    colorTheme: theme,
    hasTopBar: false,
    isDataSetEnabled: false,
    isZoomEnabled: true,
    hasSymbolTooltip: true,
    isMonoSize: false,
    width: '100%',
    height: '100%',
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
      tab('Forex', 'Forex', ['EURUSD', 'GBPUSD', 'USDJPY', 'AUDUSD', 'USDCAD', 'USDCHF']),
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
