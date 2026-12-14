import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';

let mobile = false;
vi.mock('@/lib/hooks/useResolvedThemeMode', () => ({ useResolvedThemeMode: () => 'dark' }));
vi.mock('@/lib/hooks/useIsMobile', () => ({ useIsMobile: () => mobile }));

import { MarketBoard } from './MarketBoard';
import { DEFAULT_MARKET_PREFS, type MarketPrefs } from '@/lib/market-news/market-prefs';
import { TV_EXTRA_SCRIPTS, TV_SCRIPTS, TV_WC } from '@/lib/market-news/tradingview';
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
  it('mặc định dựng đủ 14 widget (kèm 4 mini chart): biểu đồ + dải giá là Web Component (thẻ tv-*), 4 widget còn lại là script embed; theme theo chế độ đang dùng', () => {
    mobile = false;
    render(<Host initial={DEFAULT_MARKET_PREFS} />);
    const map: Record<string, string> = {
      'tv-watchlist': TV_SCRIPTS.watchlist,
      'tv-overview': TV_SCRIPTS.overview,
      'tv-news': TV_SCRIPTS.news,
      'tv-screener': TV_SCRIPTS.screener,
      'tv-symbol-info': TV_EXTRA_SCRIPTS.symbolInfo,
      'tv-technical': TV_EXTRA_SCRIPTS.technical,
      'tv-events': TV_EXTRA_SCRIPTS.events,
      'tv-cross-rates': TV_EXTRA_SCRIPTS.crossRates,
      'tv-forex-heatmap': TV_EXTRA_SCRIPTS.forexHeatmap,
      'tv-crypto-heatmap': TV_EXTRA_SCRIPTS.cryptoHeatmap,
      'tv-stock-heatmap': TV_EXTRA_SCRIPTS.stockHeatmap,
    };
    for (const [id, src] of Object.entries(map)) expect(scriptOf(id)?.getAttribute('src')).toBe(src);
    const chart = screen.getByTestId('tv-chart').querySelector(TV_WC.chart.tag)!;
    expect(chart.getAttribute('symbol')).toBe('OANDA:XAUUSD');
    expect(chart.getAttribute('theme')).toBe('dark');
    expect(chart.getAttribute('interval')).toBe('1D');
    expect(chart.hasAttribute('allow-symbol-change')).toBe(true);
    expect(screen.getByTestId('tv-ticker').querySelector(TV_WC.ticker.tag)?.getAttribute('symbols')).toContain('OANDA:XAUUSD');
    expect(document.head.querySelector(`script[type="module"][src="${TV_WC.chart.src}"]`)).toBeTruthy();
    expect(screen.getByRole('button', { name: /Hiển thị \(14\/14\)/ })).toBeTruthy();
    // Thông tin mã + Phân tích kỹ thuật đi theo mã / khung đang chọn ở biểu đồ.
    expect(JSON.parse(scriptOf('tv-symbol-info')!.textContent!)).toMatchObject({ symbol: 'OANDA:XAUUSD' });
    expect(JSON.parse(scriptOf('tv-technical')!.textContent!)).toMatchObject({ symbol: 'OANDA:XAUUSD', interval: '1D' });
    expect(screen.getByTestId('tv-mini-strip').querySelectorAll(TV_WC.mini.tag).length).toBe(4);
    expect(screen.getByTestId('tv-mini-XAUUSD').querySelector(TV_WC.mini.tag)?.getAttribute('symbol')).toBe('OANDA:XAUUSD');
  });

  it('mã / khung giờ đã nhớ được đổ vào thuộc tính của thẻ biểu đồ (đổi tại chỗ đã có test ở TvElement)', () => {
    mobile = false;
    render(<Host initial={{ ...DEFAULT_MARKET_PREFS, symbol: 'EURUSD', interval: 'W' }} />);
    const chart = screen.getByTestId('tv-chart').querySelector(TV_WC.chart.tag)!;
    expect(chart.getAttribute('symbol')).toBe('FX:EURUSD');
    expect(chart.getAttribute('interval')).toBe('1W');
  });

  it('widget đã tắt thì không dựng; tắt hết -> có hướng dẫn bật lại', () => {
    mobile = false;
    render(<Host initial={{ ...DEFAULT_MARKET_PREFS, widgets: { ...Object.fromEntries(Object.keys(DEFAULT_MARKET_PREFS.widgets).map((k) => [k, false])), chart: true } as MarketPrefs['widgets'] }} />);
    expect(screen.queryByTestId('tv-ticker')).toBeNull();
    expect(screen.queryByTestId('tv-screener')).toBeNull();
    expect(screen.getByTestId('tv-chart')).toBeTruthy();
    expect(screen.queryByTestId('tv-stock-heatmap')).toBeNull();
    expect(screen.getByRole('button', { name: /Hiển thị \(1\/14\)/ })).toBeTruthy();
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

  it('mobile: biểu đồ gọn (bỏ thanh vẽ), khung giữ chiều cao cố định, thẻ tự lấp đầy khung bằng CSS (lỗi ~285x215 trước đây)', () => {
    mobile = true;
    render(<Host initial={DEFAULT_MARKET_PREFS} />);
    const frame = screen.getByTestId('tv-chart');
    expect(frame.style.height).toBe('460px');
    expect(frame.style.minWidth).toMatch(/^0(px)?$/);
    const chart = frame.querySelector(TV_WC.chart.tag)!;
    expect(chart.hasAttribute('show-drawing-toolbar')).toBe(false);
    expect(chart.hasAttribute('show-details')).toBe(false);
    expect(chart.getAttribute('style')).toContain('width:100%');
    expect(chart.getAttribute('style')).toContain('height:100%');
    // Không còn truyền kích thước px cho biểu đồ / dải giá (Web Component tự theo CSS).
    expect(chart.hasAttribute('width')).toBe(false);
    // Danh sách theo dõi vẫn là script embed cũ, được truyền đúng số px đo được.
    expect(JSON.parse(screen.getByTestId('tv-watchlist').querySelector('script')!.textContent!)).toMatchObject({ width: 328, height: 456 });
    expect([...document.querySelectorAll('style')].some((s) => s.textContent?.includes('.azw-tv iframe'))).toBe(true);
  });
});
