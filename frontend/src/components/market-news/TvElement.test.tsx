import { describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';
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
});
