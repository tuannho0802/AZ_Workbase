import { describe, expect, it } from 'vitest';
import { theme } from 'antd';
import { fontSizeTokens, normalizeFontSize, themeAlgorithms } from './display';

const tok = (dark: boolean, density: 'comfortable' | 'compact', fs: number | null) =>
  theme.getDesignToken({ algorithm: themeAlgorithms(dark, density), token: { ...fontSizeTokens(fs) } });

describe('cỡ chữ + mật độ', () => {
  it('mặc định (null) = đúng như cũ: 14px, ô cao 32, padding 16', () => {
    const t = tok(false, 'comfortable', null);
    expect([t.fontSize, t.controlHeight, t.padding]).toEqual([14, 32, 16]);
  });
  it('Gọn: thu gọn ô/padding nhưng GIỮ cỡ chữ đã chọn (khác compactAlgorithm gốc)', () => {
    const t = tok(false, 'compact', 18);
    expect(t.fontSize).toBe(18);
    expect(t.controlHeight).toBeLessThan(32);
    expect(t.padding).toBeLessThan(16);
  });
  it('kết hợp được với chế độ Tối', () => {
    const t = tok(true, 'compact', 16);
    expect(t.colorBgContainer).toBe('#141414');
    expect(t.fontSize).toBe(16);
  });
  it('chữ phụ (fontSizeSM) không nhỏ hơn 12px; cỡ lạ -> 14', () => {
    expect(fontSizeTokens(13).fontSizeSM).toBe(12);
    expect(fontSizeTokens(18).fontSizeSM).toBe(16);
    expect(normalizeFontSize(17)).toBe(14);
    expect(normalizeFontSize('16')).toBe(14);
  });
});
