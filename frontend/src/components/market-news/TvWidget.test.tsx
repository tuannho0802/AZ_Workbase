import { afterEach, describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { roundSize, sizedConfig, TvWidget } from './TvWidget';

const realRect = HTMLElement.prototype.getBoundingClientRect;
const setRect = (w: number, h: number) => {
  HTMLElement.prototype.getBoundingClientRect = function () {
    return { width: w, height: h, top: 0, left: 0, right: w, bottom: h, x: 0, y: 0, toJSON: () => ({}) } as DOMRect;
  };
};
afterEach(() => (HTMLElement.prototype.getBoundingClientRect = realRect));

describe('TvWidget', () => {
  it('sizedConfig / roundSize', () => {
    expect(sizedConfig({ a: 1, autosize: true }, { w: 328, h: 456 })).toEqual({ a: 1, autosize: false, width: 328, height: 456 });
    expect(sizedConfig({ a: 1 }, null)).toEqual({ a: 1 });
    expect(roundSize(333.7)).toBe(328);
    expect(roundSize(-5)).toBe(0);
  });

  it('chưa đo được bề ngang (khung đang ẩn / 0px) -> CHƯA dựng widget (tránh iframe khởi tạo ở cỡ tí hon)', () => {
    setRect(0, 0);
    render(<TvWidget testId="w" src="https://s3.tradingview.com/x.js" config={{}} height={400} />);
    expect(screen.getByTestId('w').querySelector('script')).toBeNull();
  });

  it('đo được -> dựng script với đúng số px, khung chứa đúng class TradingView', () => {
    setRect(412, 460);
    render(<TvWidget testId="w" src="https://s3.tradingview.com/x.js" config={{ symbol: 'OANDA:XAUUSD', autosize: true }} height={460} />);
    const frame = screen.getByTestId('w');
    const host = frame.querySelector('.tradingview-widget-container')!;
    expect(host.querySelector('.tradingview-widget-container__widget')).toBeTruthy();
    const script = host.querySelector('script')!;
    expect(script.getAttribute('src')).toBe('https://s3.tradingview.com/x.js');
    expect(JSON.parse(script.textContent!)).toEqual({ symbol: 'OANDA:XAUUSD', autosize: false, width: 408, height: 456 });
    expect(frame.dataset.size).toBe('408x456');
  });
});
