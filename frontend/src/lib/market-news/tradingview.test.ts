import { describe, expect, it } from 'vitest';
import { TV_SCRIPTS, tvAdvancedChartConfig, tvMarketOverviewConfig, tvNewsConfig, tvScreenerConfig, tvTickerConfig, tvWatchlistConfig } from './tradingview';
import { CHART_SYMBOLS } from './market-news.util';

describe('cấu hình widget TradingView', () => {
  it('script đúng tài liệu (embed-widget-*.js trên s3.tradingview.com)', () => {
    expect(TV_SCRIPTS).toEqual({
      chart: 'https://s3.tradingview.com/external-embedding/embed-widget-advanced-chart.js',
      ticker: 'https://s3.tradingview.com/external-embedding/embed-widget-ticker-tape.js',
      overview: 'https://s3.tradingview.com/external-embedding/embed-widget-market-overview.js',
      watchlist: 'https://s3.tradingview.com/external-embedding/embed-widget-market-quotes.js',
      screener: 'https://s3.tradingview.com/external-embedding/embed-widget-screener.js',
      news: 'https://s3.tradingview.com/external-embedding/embed-widget-timeline.js',
    });
  });

  it('biểu đồ nâng cao: XAUUSD mặc định, đổi mã trong biểu đồ, giờ VN, tiếng Việt; mobile bỏ thanh vẽ + bảng chi tiết', () => {
    const c = tvAdvancedChartConfig('XAUUSD', '240', 'dark');
    expect(c).toMatchObject({ autosize: true, symbol: 'OANDA:XAUUSD', interval: '240', theme: 'dark', timezone: 'Asia/Ho_Chi_Minh', locale: 'vi_VN', allow_symbol_change: true, withdateranges: true, details: true, hide_side_toolbar: false });
    expect(c.watchlist).toEqual(CHART_SYMBOLS.map((s) => s.tv));
    expect(tvAdvancedChartConfig('"><script>', 'x', 'light')).toMatchObject({ symbol: 'OANDA:XAUUSD', interval: 'D' });
    expect(tvAdvancedChartConfig('XAUUSD', 'D', 'light', { compact: true })).toMatchObject({ hide_side_toolbar: true, details: false });
  });

  it('ticker / danh sách theo dõi / tổng quan: đủ các mã hay dùng, theme + locale', () => {
    const t = tvTickerConfig('light');
    expect(t.symbols[0]).toEqual({ proName: 'OANDA:XAUUSD', title: 'Vàng (XAU/USD)' });
    expect(t).toMatchObject({ colorTheme: 'light', locale: 'vi_VN' });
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
