import { beforeAll, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';

vi.mock('@/lib/hooks/useResolvedThemeMode', () => ({ useResolvedThemeMode: () => 'dark' }));
let view: 'mobile' | 'tablet' | 'desktop' = 'desktop';
vi.mock('@/lib/hooks/useViewMode', () => ({ useViewMode: () => view }));

import { MarketDataStrip } from './MarketDataStrip';
import { MARKET_DATA_TABLES, TV_SCRIPTS } from '@/lib/market-news/tradingview';
import { CHART_SYMBOLS } from '@/lib/market-news/market-news.util';

beforeAll(() => {
  HTMLElement.prototype.getBoundingClientRect = function () {
    return { width: 900, height: 300, top: 0, left: 0, right: 900, bottom: 300, x: 0, y: 0, toJSON: () => ({}) } as DOMRect;
  };
});

describe('MarketDataStrip', () => {
  it('bật: 2 bảng market-quotes đặt cạnh nhau (desktop), mỗi bảng 2 nhóm x 3 mã (cao bằng nhau, không ô trống), đủ 12 mã không trùng; bấm Ẩn -> báo false', () => {
    view = 'desktop';
    const onToggle = vi.fn();
    render(<MarketDataStrip visible onToggle={onToggle} />);
    const grid = screen.getByTestId('tv-market-strip');
    expect(grid.style.gridTemplateColumns).toBe('repeat(2, minmax(0, 1fr))');
    const cfgs = [0, 1].map((i) => {
      const script = screen.getByTestId(`tv-market-data-${i}`).querySelector('script')!;
      expect(script.getAttribute('src')).toBe(TV_SCRIPTS.watchlist);
      return JSON.parse(script.textContent!);
    });
    expect(cfgs.map((c) => c.symbolsGroups.length)).toEqual([2, 2]);
    const all = cfgs.flatMap((c) => c.symbolsGroups.flatMap((g: { symbols: { name: string }[] }) => g.symbols.map((x) => x.name)));
    expect(new Set(all).size).toBe(all.length);
    expect([...all].sort()).toEqual(CHART_SYMBOLS.map((s) => s.tv).sort());
    expect(MARKET_DATA_TABLES.map((t) => t.map((g) => g.values.length))).toEqual([[3, 3], [3, 3]]);
    // DXY bị TradingView chặn trong widget ("This symbol is only available on TradingView") -> không được xuất hiện.
    expect(all.some((x: string) => x.includes('DXY'))).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: /Ẩn bảng giá/ }));
    expect(onToggle).toHaveBeenCalledWith(false);
  });

  it('tắt: không dựng widget, chỉ còn nút Hiện', () => {
    const onToggle = vi.fn();
    render(<MarketDataStrip visible={false} onToggle={onToggle} />);
    expect(screen.queryByTestId('tv-market-strip')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Hiện bảng giá/ }));
    expect(onToggle).toHaveBeenCalledWith(true);
  });

  it('mobile: 2 bảng xếp chồng', () => {
    view = 'mobile';
    render(<MarketDataStrip visible onToggle={vi.fn()} />);
    expect(screen.getByTestId('tv-market-strip').style.gridTemplateColumns).toBe('minmax(0, 1fr)');
  });
});
