import { describe, expect, it } from 'vitest';
import { TV_SCRIPTS, TV_WC, tvAdvancedChartAttrs, tvMarketOverviewConfig, tvNewsConfig, tvScreenerConfig, tvTickerAttrs, tvWatchlistConfig } from './tradingview';
import { CHART_SYMBOLS } from './market-news.util';

describe('cấu hình widget TradingView', () => {
  it('script đúng tài liệu (embed-widget-*.js trên s3.tradingview.com)', () => {
    expect(TV_SCRIPTS).toEqual({
      overview: 'https://s3.tradingview.com/external-embedding/embed-widget-market-overview.js',
      watchlist: 'https://s3.tradingview.com/external-embedding/embed-widget-market-quotes.js',
      screener: 'https://s3.tradingview.com/external-embedding/embed-widget-screener.js',
      news: 'https://s3.tradingview.com/external-embedding/embed-widget-timeline.js',
    });
  });

  it('Web Component: thẻ + module đúng tài liệu (widgets.tradingview-widget.com/w/en/tv-*.js)', () => {
    expect(TV_WC.chart).toEqual({ tag: 'tv-advanced-chart', src: 'https://widgets.tradingview-widget.com/w/en/tv-advanced-chart.js' });
    expect(TV_WC.ticker).toEqual({ tag: 'tv-ticker-tape', src: 'https://widgets.tradingview-widget.com/w/en/tv-ticker-tape.js' });
  });

  it('biểu đồ nâng cao: XAUUSD mặc định, đổi mã trong biểu đồ, giờ VN; D/W đổi thành 1D/1W; mobile bỏ thanh vẽ + bảng chi tiết', () => {
    const c = tvAdvancedChartAttrs('XAUUSD', '240', 'dark');
    expect(c).toMatchObject({ symbol: 'OANDA:XAUUSD', interval: '240', theme: 'dark', timezone: 'Asia/Ho_Chi_Minh', allowSymbolChange: true, showDateRanges: true, showDrawingToolbar: true, showDetails: true });
    expect(tvAdvancedChartAttrs('XAUUSD', 'D', 'light')).toMatchObject({ interval: '1D' });
    expect(tvAdvancedChartAttrs('XAUUSD', 'W', 'light')).toMatchObject({ interval: '1W' });
    expect(tvAdvancedChartAttrs('"><script>', 'x', 'light')).toMatchObject({ symbol: 'OANDA:XAUUSD', interval: '1D' });
    expect(tvAdvancedChartAttrs('XAUUSD', 'D', 'light', { compact: true })).toMatchObject({ showDrawingToolbar: false, showDetails: false });
  });

  it('ticker / danh sách theo dõi / tổng quan: đủ các mã hay dùng, theme + locale', () => {
    const t = tvTickerAttrs('light');
    expect(t.symbols).toEqual(CHART_SYMBOLS.map((s) => s.tv));
    expect(t).toMatchObject({ theme: 'light', direction: 'horizontal' });
    const w = tvWatchlistConfig('dark');
    expect(w.symbolsGroups.flatMap((g) => g.symbols.map((s) => s.name)).sort()).toEqual(CHART_SYMBOLS.map((s) => s.tv).sort());
    const o = tvMarketOverviewConfig('dark');
    expect(o.tabs.flatMap((tab) => tab.symbols.map((s) => s.s)).sort()).toEqual(CHART_SYMBOLS.map((s) => s.tv).sort());
    expect(o).toMatchObject({ colorTheme: 'dark', dateRange: '12M', showChart: true, width: '100%', height: '100%' });
  });

  it('tin TradingView: tất cả / theo thị trường / theo mã đang xem', () => {
    expect(tvNewsConfig('all', 'XAUUSD', 'light')).toMatchObject({ feedMode: 'all_symbols' });
    expect(tvNewsConfig('forex', 'XAUUSD', 'light')).toMatchObject({ feedMode: 'market', market: 'forex' });
    expect(tvNewsConfig('symbol', 'EURUSD', 'dark')).toMatchObject({ feedMode: 'symbol', symbol: 'FX:EURUSD', colorTheme: 'dark' });
    expect(tvNewsConfig('all', 'X', 'light')).not.toHaveProperty('symbol');
  });

  it('screener theo thị trường', () => {
    expect(tvScreenerConfig('crypto', 'dark')).toMatchObject({ market: 'crypto', defaultColumn: 'overview', defaultScreen: 'general', colorTheme: 'dark', locale: 'vi_VN' });
  });
});
