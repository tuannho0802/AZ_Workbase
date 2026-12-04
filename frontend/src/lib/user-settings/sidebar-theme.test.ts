import { describe, expect, it } from 'vitest';
import { SIDEBAR_DARK_BG, mixHex, sidebarColors } from './sidebar-theme';

const T = { colorPrimary: '#1677ff', colorBgContainer: '#ffffff', colorText: 'rgba(0,0,0,0.88)', colorBorderSecondary: '#f0f0f0' };

describe('sidebarColors', () => {
  it('mặc định (null/dark) = đúng Sidebar cũ', () => {
    expect(sidebarColors(null, T)).toEqual({ menuTheme: 'dark', bg: SIDEBAR_DARK_BG, text: '#ffffff' });
    expect(sidebarColors('dark', T).bg).toBe('#001529');
  });
  it('Sáng: Menu light, nền = nền nội dung, có viền', () => {
    const c = sidebarColors('light', T);
    expect(c).toMatchObject({ menuTheme: 'light', bg: '#ffffff', border: '#f0f0f0' });
  });
  it('Theo màu chủ đạo: nền đậm hơn màu chủ đạo, có token Menu', () => {
    const c = sidebarColors('primary', { ...T, colorPrimary: '#722ed1' });
    expect(c.menuTheme).toBe('dark');
    expect(c.bg).toBe(mixHex('#722ed1', '#000000', 0.6));
    expect(c.menuTokens?.darkItemBg).toBe(c.bg);
  });
  it('mixHex', () => {
    expect(mixHex('#ffffff', '#000000', 0.5)).toBe('#808080');
    expect(mixHex('#fff', '#000000', 0)).toBe('#ffffff');
  });
});
