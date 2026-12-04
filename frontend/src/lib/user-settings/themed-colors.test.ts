import { describe, expect, it } from 'vitest';
import { theme } from 'antd';
import { cssVarName, flattenColor, themeBg, themeBorder, themeCssVars, themeText } from './themed-colors';

const light = theme.getDesignToken({ token: { colorPrimary: '#1890ff' } });
const dark = theme.getDesignToken({ algorithm: theme.darkAlgorithm, token: { colorPrimary: '#1890ff' } });

describe('themed-colors', () => {
  it('tên biến CSS', () => {
    expect(cssVarName('colorFillQuaternary')).toBe('--az-c-fill-quaternary');
    expect(cssVarName('colorBgContainer')).toBe('--az-c-bg-container');
  });

  it('CHẾ ĐỘ SÁNG cho ra đúng mã cũ (không đổi gì với người dùng Sáng)', () => {
    const vars = themeCssVars(light, false);
    expect(vars['--az-c-fill-quaternary']).toBe('#fafafa');
    expect(vars['--az-c-fill-tertiary']).toBe('#f5f5f5');
    expect(vars['--az-c-text-secondary']).toBe('#595959');
    expect(vars['--az-c-text-tertiary']).toBe('#8c8c8c');
    expect(vars['--az-c-border-secondary']).toBe('#f0f0f0');
    expect(vars['--az-c-bg-container']).toBe('#ffffff');
    expect(vars['--az-tint-mix']).toBe('100%');
  });

  it('CHẾ ĐỘ TỐI: nền tối, chữ sáng, đều là màu đặc', () => {
    const vars = themeCssVars(dark, true);
    expect(vars['--az-c-bg-container']).toBe('#141414');
    for (const val of Object.values(vars).filter((x) => x.startsWith('#'))) expect(val).toMatch(/^#[0-9a-f]{6}$/);
    expect(vars['--az-tint-mix']).toBe('14%');
    expect(vars['--az-ink-mix']).toBe('55%');
  });

  it('flattenColor trộn rgba lên nền', () => {
    expect(flattenColor('rgba(0,0,0,0.5)', '#ffffff')).toBe('#808080');
    expect(flattenColor('#123456', '#ffffff')).toBe('#123456');
  });

  it('màu trung tính -> biến token (kèm mã cũ dự phòng); màu có sắc -> color-mix', () => {
    expect(themeBg('#FAFAFA')).toBe('var(--az-c-fill-quaternary, #FAFAFA)');
    expect(themeText('#595959')).toBe('var(--az-c-text-secondary, #595959)');
    expect(themeBorder('#f0f0f0')).toBe('var(--az-c-border-secondary, #f0f0f0)');
    expect(themeBg('#f9f0ff')).toContain('color-mix(in srgb, #f9f0ff var(--az-tint-mix, 100%)');
    expect(themeText('#722ed1')).toBe('color-mix(in srgb, #722ed1 var(--az-ink-mix, 100%), #ffffff)');
  });
});
