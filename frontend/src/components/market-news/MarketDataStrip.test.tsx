import { beforeAll, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';

vi.mock('@/lib/hooks/useResolvedThemeMode', () => ({ useResolvedThemeMode: () => 'dark' }));
vi.mock('@/lib/hooks/useIsMobile', () => ({ useIsMobile: () => false }));

import { MarketDataStrip } from './MarketDataStrip';
import { TV_SCRIPTS } from '@/lib/market-news/tradingview';

beforeAll(() => {
  HTMLElement.prototype.getBoundingClientRect = function () {
    return { width: 900, height: 300, top: 0, left: 0, right: 900, bottom: 300, x: 0, y: 0, toJSON: () => ({}) } as DOMRect;
  };
});

describe('MarketDataStrip', () => {
  it('bật: dựng widget market-quotes + nút Ẩn; bấm Ẩn -> báo false', () => {
    const onToggle = vi.fn();
    render(<MarketDataStrip visible onToggle={onToggle} />);
    expect(screen.getByTestId('tv-market-strip').querySelector('script')?.getAttribute('src')).toBe(TV_SCRIPTS.watchlist);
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
});
