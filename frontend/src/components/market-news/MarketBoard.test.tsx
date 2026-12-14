import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';

let mobile = false;
vi.mock('@/lib/hooks/useResolvedThemeMode', () => ({ useResolvedThemeMode: () => 'dark' }));
vi.mock('@/lib/hooks/useIsMobile', () => ({ useIsMobile: () => mobile }));

import { MarketBoard } from './MarketBoard';
import { DEFAULT_MARKET_PREFS, type MarketPrefs } from '@/lib/market-news/market-prefs';
import { TV_SCRIPTS } from '@/lib/market-news/tradingview';
import { beforeAll } from 'vitest';

// jsdom không có layout: giả lập khung đo được 332x460 (widget chỉ dựng khi đã đo được kích thước).
beforeAll(() => {
  HTMLElement.prototype.getBoundingClientRect = function () {
    return { width: 332, height: 460, top: 0, left: 0, right: 332, bottom: 460, x: 0, y: 0, toJSON: () => ({}) } as DOMRect;
  };
});

function Host({ initial, onChange }: { initial: MarketPrefs; onChange?: (p: Partial<MarketPrefs>) => void }) {
  const [p, setP] = useState(initial);
  return <MarketBoard prefs={p} onChange={(patch) => (onChange?.(patch), setP((x) => ({ ...x, ...patch })))} />;
}

const scriptOf = (id: string) => screen.getByTestId(id).querySelector('script');

describe('MarketBoard', () => {
  it('mặc định dựng đủ 6 widget TradingView, mỗi widget 1 script đúng loại, theme theo chế độ đang dùng', () => {
    mobile = false;
    render(<Host initial={DEFAULT_MARKET_PREFS} />);
    const map: Record<string, string> = { 'tv-ticker': TV_SCRIPTS.ticker, 'tv-chart': TV_SCRIPTS.chart, 'tv-watchlist': TV_SCRIPTS.watchlist, 'tv-overview': TV_SCRIPTS.overview, 'tv-news': TV_SCRIPTS.news, 'tv-screener': TV_SCRIPTS.screener };
    for (const [id, src] of Object.entries(map)) expect(scriptOf(id)?.getAttribute('src')).toBe(src);
    expect(JSON.parse(scriptOf('tv-chart')!.textContent!)).toMatchObject({ symbol: 'OANDA:XAUUSD', theme: 'dark' });
    expect(screen.getByRole('button', { name: /Hiển thị \(6\/6\)/ })).toBeTruthy();
  });

  it('widget đã tắt thì không dựng; tắt hết -> có hướng dẫn bật lại', () => {
    mobile = false;
    render(<Host initial={{ ...DEFAULT_MARKET_PREFS, widgets: { ticker: false, chart: true, watchlist: false, overview: false, news: false, screener: false } }} />);
    expect(screen.queryByTestId('tv-ticker')).toBeNull();
    expect(screen.queryByTestId('tv-screener')).toBeNull();
    expect(screen.getByTestId('tv-chart')).toBeTruthy();
    expect(screen.getByRole('button', { name: /Hiển thị \(1\/6\)/ })).toBeTruthy();
  });

  it('bật / tắt qua nút "Hiển thị" -> báo lên để lưu', async () => {
    mobile = false;
    const onChange = vi.fn();
    render(<Host initial={DEFAULT_MARKET_PREFS} onChange={onChange} />);
    fireEvent.click(screen.getByRole('button', { name: /Hiển thị/ }));
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Bộ lọc (Screener)' }));
    expect(onChange).toHaveBeenLastCalledWith({ widgets: { ...DEFAULT_MARKET_PREFS.widgets, screener: false } });
    expect(screen.queryByTestId('tv-screener')).toBeNull();
  });

  it('mobile: biểu đồ gọn (bỏ thanh vẽ), khung giữ chiều cao cố định để iframe lấp đầy (lỗi ~120x150 trước đây)', () => {
    mobile = true;
    render(<Host initial={DEFAULT_MARKET_PREFS} />);
    const chart = screen.getByTestId('tv-chart');
    expect(chart.style.height).toBe('460px');
    expect(chart.style.minWidth).toMatch(/^0(px)?$/);
    // Truyền đúng số px đo được (autosize tắt) - widget không phải tự đoán kích thước.
    expect(JSON.parse(chart.querySelector('script')!.textContent!)).toMatchObject({ hide_side_toolbar: true, details: false, autosize: false, width: 328, height: 456 });
    expect(JSON.parse(screen.getByTestId('tv-watchlist').querySelector('script')!.textContent!)).toMatchObject({ width: 328, height: 456 });
    // Ticker Tape tự quyết chiều cao -> không ép kích thước.
    expect(JSON.parse(screen.getByTestId('tv-ticker').querySelector('script')!.textContent!)).not.toHaveProperty('width');
    expect([...document.querySelectorAll('style')].some((s) => s.textContent?.includes('.azw-tv iframe'))).toBe(true);
  });
});
