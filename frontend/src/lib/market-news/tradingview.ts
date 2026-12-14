import { CHART_INTERVALS, CHART_SYMBOLS, tvSymbolOf, VN_TZ } from './market-news.util';
import type { NewsFeedMode, ScreenerMarket } from './market-prefs';

/**
 * Cấu hình các widget nhúng của TradingView (định dạng script + JSON, tài liệu https://www.tradingview.com/widget-docs/).
 * Mỗi widget = 1 script `embed-widget-<tên>.js`; script đọc JSON trong thẻ của nó rồi tự tạo iframe. Hàm THUẦN.
 */
const BASE = 'https://s3.tradingview.com/external-embedding/';
export const TV_SCRIPTS = {
  chart: `${BASE}embed-widget-advanced-chart.js`,
  ticker: `${BASE}embed-widget-ticker-tape.js`,
  overview: `${BASE}embed-widget-market-overview.js`,
  watchlist: `${BASE}embed-widget-market-quotes.js`,
  screener: `${BASE}embed-widget-screener.js`,
  news: `${BASE}embed-widget-timeline.js`,
} as const;

type Theme = 'light' | 'dark';
const LOCALE = 'vi_VN';

/** Biểu đồ nâng cao: đổi mã ngay trong biểu đồ, thanh khoảng ngày, bảng chi tiết + danh sách theo dõi các mã hay dùng. */
export function tvAdvancedChartConfig(symbol: string, interval: string, theme: Theme, opts: { compact?: boolean } = {}) {
  const iv = CHART_INTERVALS.some((x) => x.value === interval) ? interval : 'D';
  return {
    autosize: true,
    symbol: tvSymbolOf(symbol),
    interval: iv,
    timezone: VN_TZ,
    theme,
    style: '1',
    locale: LOCALE,
    allow_symbol_change: true,
    withdateranges: true,
    hide_side_toolbar: !!opts.compact, // mobile: bỏ thanh công cụ vẽ bên trái cho rộng chỗ
    details: !opts.compact,
    hotlist: false,
    calendar: false,
    watchlist: CHART_SYMBOLS.map((s) => s.tv),
    save_image: false,
    support_host: 'https://www.tradingview.com',
  };
}

/** Dải giá chạy ngang phía trên. */
export function tvTickerConfig(theme: Theme) {
  return {
    symbols: CHART_SYMBOLS.map((s) => ({ proName: s.tv, title: s.label })),
    showSymbolLogo: true,
    isTransparent: false,
    displayMode: 'adaptive',
    colorTheme: theme,
    locale: LOCALE,
  };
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
