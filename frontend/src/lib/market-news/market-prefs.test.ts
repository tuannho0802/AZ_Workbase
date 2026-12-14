import { afterEach, describe, expect, it } from 'vitest';
import { DEFAULT_MARKET_PREFS, marketPrefsKey, parseMarketPrefs, readMarketPrefs, writeMarketPrefs } from './market-prefs';

describe('market-prefs (localStorage)', () => {
  afterEach(() => localStorage.clear());

  it('ghi rồi đọc lại đúng, theo từng user', () => {
    const p = { ...DEFAULT_MARKET_PREFS, tab: 'chart' as const, symbol: 'EURUSD', widgets: { ...DEFAULT_MARKET_PREFS.widgets, screener: false, news: false } };
    writeMarketPrefs(7, p);
    expect(readMarketPrefs(7)).toEqual(p);
    expect(readMarketPrefs(8)).toEqual(DEFAULT_MARKET_PREFS);
    expect(localStorage.getItem(marketPrefsKey(7))).toContain('EURUSD');
  });

  it('chưa đăng nhập -> mặc định, không ghi', () => {
    writeMarketPrefs(null, { ...DEFAULT_MARKET_PREFS, symbol: 'BTCUSD' });
    expect(localStorage.length).toBe(0);
    expect(readMarketPrefs(undefined)).toEqual(DEFAULT_MARKET_PREFS);
  });

  it('dữ liệu hỏng / giá trị lạ -> bỏ trường đó, dùng mặc định', () => {
    localStorage.setItem(marketPrefsKey(1), '{not json');
    expect(readMarketPrefs(1)).toEqual(DEFAULT_MARKET_PREFS);
    const p = parseMarketPrefs({
      tab: 'hack',
      symbol: 'XYZ',
      interval: '1s',
      newsFeed: 'evil',
      screenerMarket: 'mars',
      newsCategory: '<script>',
      calendarImpacts: ['high', 'boom', 'high'],
      calendarCurrencies: ['USD', 'ZZZ'],
      widgets: { ticker: false, chart: 'yes' },
    });
    expect(p).toEqual({ ...DEFAULT_MARKET_PREFS, calendarImpacts: ['high'], calendarCurrencies: ['USD'], widgets: { ...DEFAULT_MARKET_PREFS.widgets, ticker: false } });
  });

  it('mặc định: bật đủ 6 widget, XAUUSD, khung ngày', () => {
    expect(Object.values(DEFAULT_MARKET_PREFS.widgets).every(Boolean)).toBe(true);
    expect(DEFAULT_MARKET_PREFS).toMatchObject({ symbol: 'XAUUSD', interval: 'D', tab: 'news' });
  });

  it('marketStrip: boolean hợp lệ thì giữ, thiếu / sai kiểu thì mặc định bật', () => {
    expect(parseMarketPrefs({ marketStrip: false }).marketStrip).toBe(false);
    expect(parseMarketPrefs({ marketStrip: 'no' }).marketStrip).toBe(true);
    expect(parseMarketPrefs(null).marketStrip).toBe(true);
  });
});
