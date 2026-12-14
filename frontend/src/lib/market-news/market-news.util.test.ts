import { describe, expect, it } from 'vitest';
import { CHART_SYMBOLS, describeSyncResult, groupEventsByVnDay, tradingViewWidgetConfig, vnDayKey, vnShortDate, vnTime, weekStartVn } from './market-news.util';
import type { EconomicEvent } from '../api/market-news.api';

const ev = (id: number, eventAt: string, extra: Partial<EconomicEvent> = {}): EconomicEvent => ({
  id, eventAt, allDay: false, currency: 'USD', currencyLabel: 'Mỹ', impact: 'high', title: 'CPI m/m', titleVi: null, forecast: null, previous: null, actual: null, ...extra,
});

describe('market-news.util', () => {
  it('weekStartVn: Thứ 2 00:00 giờ VN, lùi / tiến theo tuần', () => {
    const now = new Date('2026-12-16T03:00:00Z'); // T4 10:00 VN
    expect(weekStartVn(now).toISOString()).toBe('2026-12-13T17:00:00.000Z');
    expect(weekStartVn(now, -1).toISOString()).toBe('2026-12-06T17:00:00.000Z');
    expect(weekStartVn(now, 1).toISOString()).toBe('2026-12-20T17:00:00.000Z');
    expect(weekStartVn(new Date('2026-12-13T16:30:00Z')).toISOString()).toBe('2026-12-06T17:00:00.000Z'); // CN 23:30 VN vẫn thuộc tuần trước
  });

  it('giờ / ngày hiển thị luôn theo giờ VN (không phụ thuộc múi giờ trình duyệt)', () => {
    expect(vnTime('2026-12-14T13:30:00Z')).toBe('20:30');
    expect(vnDayKey('2026-12-14T17:30:00Z')).toBe('2026-12-15'); // 00:30 VN ngày hôm sau
    expect(vnShortDate('2026-12-14T17:30:00Z')).toBe('15/12');
  });

  it('groupEventsByVnDay: gom theo ngày VN, sắp theo giờ, đánh dấu hôm nay', () => {
    const groups = groupEventsByVnDay(
      [ev(2, '2026-12-15T02:00:00Z'), ev(1, '2026-12-14T13:30:00Z'), ev(3, '2026-12-14T17:30:00Z')],
      new Date('2026-12-14T05:00:00Z'),
    );
    expect(groups.map((g) => [g.key, g.events.map((e) => e.id), g.isToday])).toEqual([
      ['2026-12-14', [1], true],
      ['2026-12-15', [3, 2], false],
    ]);
    expect(groups[0].label).toMatch(/^Thứ Hai|^Thứ hai/i);
  });

  it('tradingViewWidgetConfig: XAUUSD mặc định, mã / khung lạ về mặc định, đúng theme + giờ VN', () => {
    expect(tradingViewWidgetConfig('XAUUSD', '240', 'dark')).toMatchObject({ symbol: 'OANDA:XAUUSD', interval: '240', theme: 'dark', timezone: 'Asia/Ho_Chi_Minh', locale: 'vi_VN', allow_symbol_change: false });
    expect(tradingViewWidgetConfig('"><script>', 'x', 'light')).toMatchObject({ symbol: 'OANDA:XAUUSD', interval: '60' });
    expect(tradingViewWidgetConfig('BTCUSD', 'D', 'light').symbol).toBe('BITSTAMP:BTCUSD');
    expect(CHART_SYMBOLS[0].value).toBe('XAUUSD');
  });

  it('describeSyncResult', () => {
    expect(describeSyncResult({ skipped: 'RUNNING' }).type).toBe('warning');
    expect(describeSyncResult({ news: { status: 'success', affected: 5, errors: [] }, calendar: { status: 'success', affected: 80, errors: [] } })).toEqual({
      type: 'success',
      text: 'Tin tức: +5 bài mới · Lịch kinh tế: 80 sự kiện',
    });
    const partial = describeSyncResult({ news: { status: 'partial', affected: 2, errors: ['Forex: HTTP 403'] }, calendar: { status: 'failed', affected: 0, errors: ['HTTP 429'] } });
    expect(partial.type).toBe('warning');
    expect(partial.text).toContain('(Forex: HTTP 403)');
    expect(describeSyncResult({ news: { status: 'failed', affected: 0, errors: ['x'] }, calendar: { status: 'failed', affected: 0, errors: [] } }).type).toBe('error');
  });
});
