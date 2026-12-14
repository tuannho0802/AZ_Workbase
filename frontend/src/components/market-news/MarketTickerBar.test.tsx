import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';

vi.mock('@/lib/hooks/useResolvedThemeMode', () => ({ useResolvedThemeMode: () => 'dark' }));
vi.mock('@/lib/hooks/useIsMobile', () => ({ useIsMobile: () => false }));

import { MarketTickerBar } from './MarketTickerBar';
import { TV_WC } from '@/lib/market-news/tradingview';

describe('MarketTickerBar', () => {
  it('bật: dựng dải giá + nút Ẩn; bấm Ẩn -> báo false', () => {
    const onToggle = vi.fn();
    render(<MarketTickerBar visible onToggle={onToggle} />);
    expect(screen.getByTestId('tv-ticker-bar').querySelector(TV_WC.ticker.tag)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Ẩn dải giá/ }));
    expect(onToggle).toHaveBeenCalledWith(false);
  });

  it('tắt: không dựng widget, chỉ còn nút Hiện dải giá', () => {
    const onToggle = vi.fn();
    render(<MarketTickerBar visible={false} onToggle={onToggle} />);
    expect(screen.queryByTestId('tv-ticker-bar')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Hiện dải giá/ }));
    expect(onToggle).toHaveBeenCalledWith(true);
  });
});
