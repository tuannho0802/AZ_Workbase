import { describe, expect, it, vi } from 'vitest';
import { act, render } from '@testing-library/react';
import { applyAttrs, kebab, TvElement } from './TvElement';

describe('TvElement', () => {
  it('kebab + applyAttrs: true -> thuộc tính rỗng, false/undefined -> gỡ, mảng -> nối dấu phẩy', () => {
    expect(kebab('allowSymbolChange')).toBe('allow-symbol-change');
    const el = document.createElement('div');
    applyAttrs(el, { showDetails: true, hideChart: false, symbols: ['A:B', 'C:D'], interval: 60, x: undefined });
    expect(el.getAttribute('show-details')).toBe('');
    expect(el.hasAttribute('hide-chart')).toBe(false);
    expect(el.getAttribute('symbols')).toBe('A:B,C:D');
    expect(el.getAttribute('interval')).toBe('60');
    applyAttrs(el, { showDetails: false });
    expect(el.hasAttribute('show-details')).toBe(false);
  });

  it('dựng 1 thẻ đúng tag, lấp đầy khung; đổi thuộc tính không dựng lại; module chỉ nạp 1 lần', () => {
    const src = 'https://widgets.example/w/en/tv-test.js';
    const { rerender, container } = render(<TvElement tag="tv-test" src={src} label="x" attrs={{ symbol: 'A' }} height={300} testId="f" />);
    const el = container.querySelector('tv-test')!;
    expect(el.getAttribute('symbol')).toBe('A');
    expect(el.getAttribute('style')).toContain('height:100%');
    rerender(<TvElement tag="tv-test" src={src} label="x" attrs={{ symbol: 'B' }} height={300} testId="f" />);
    expect(container.querySelector('tv-test')).toBe(el);
    expect(el.getAttribute('symbol')).toBe('B');
    render(<TvElement tag="tv-test" src={src} label="x" attrs={{}} height={100} />);
    expect(document.head.querySelectorAll(`script[src="${src}"]`).length).toBe(1);
  });

  it('khung đổi cỡ đáng kể (kéo viewport / đổi view) -> dựng thẻ mới; đổi 1-2px thì giữ nguyên', () => {
    vi.useFakeTimers();
    let cb: () => void = () => {};
    class RO {
      constructor(fn: () => void) {
        cb = fn;
      }
      observe() {}
      disconnect() {}
    }
    const prevRO = globalThis.ResizeObserver;
    globalThis.ResizeObserver = RO as unknown as typeof ResizeObserver;
    let w = 350;
    const spy = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(() => ({ width: w, height: 460 }) as DOMRect);
    try {
      const { container } = render(<TvElement tag="tv-resize" src="https://widgets.example/w/en/tv-resize.js" label="x" attrs={{ symbol: 'A' }} height={460} />);
      const first = container.querySelector('tv-resize')!;
      w = 352;
      act(() => { cb(); vi.advanceTimersByTime(300); });
      expect(container.querySelector('tv-resize')).toBe(first);
      w = 700;
      act(() => { cb(); vi.advanceTimersByTime(300); });
      const second = container.querySelector('tv-resize')!;
      expect(second).not.toBe(first);
      expect(second.getAttribute('symbol')).toBe('A');
    } finally {
      spy.mockRestore();
      globalThis.ResizeObserver = prevRO;
      vi.useRealTimers();
    }
  });
});
