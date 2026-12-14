import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';

vi.mock('@/lib/hooks/useResolvedThemeMode', () => ({ useResolvedThemeMode: () => 'dark' }));
vi.mock('@/lib/hooks/useIsMobile', () => ({ useIsMobile: () => false }));

import { MarketChart } from './MarketChart';
import { TRADINGVIEW_WIDGET_SRC } from '@/lib/market-news/market-news.util';

describe('MarketChart', () => {
  it('nhúng widget TradingView chính thức: mặc định XAUUSD, theme theo chế độ đang dùng, giờ VN', () => {
    render(<MarketChart />);
    const script = screen.getByTestId('tradingview-chart').querySelector('script');
    expect(script?.getAttribute('src')).toBe(TRADINGVIEW_WIDGET_SRC);
    expect(JSON.parse(script!.textContent!)).toMatchObject({ symbol: 'OANDA:XAUUSD', theme: 'dark', timezone: 'Asia/Ho_Chi_Minh', interval: '60' });
  });

  it('FIX 14/12: khung ngoài giữ chiều cao cố định (script TradingView đặt lại style khung chứa -> trước đây bị ép ~100px)', () => {
    render(<MarketChart />);
    const frame = screen.getByTestId('tradingview-frame');
    expect(frame.style.height).toMatch(/^max\(520px, .*100vh/); // jsdom chuẩn hoá calc()
    const host = screen.getByTestId('tradingview-chart');
    expect(host.parentElement).toBe(frame);
    expect(host.style.height).toBe('100%');
  });
});
