import { describe, expect, it, beforeEach } from 'vitest';
import { resolveThemeMode, SHELL_COLORS } from './theme-mode';
import { BOOT_FONT_STACKS, THEME_BOOT_SCRIPT, UI_PREFS_STORAGE_KEY } from './boot-script';
import { FONT_OPTIONS, DEFAULT_FONT_STACK } from './fonts';

describe('resolveThemeMode', () => {
  it('light/dark cố định; system theo máy; giá trị lạ -> light', () => {
    expect(resolveThemeMode('light', true)).toBe('light');
    expect(resolveThemeMode('dark', false)).toBe('dark');
    expect(resolveThemeMode('system', true)).toBe('dark');
    expect(resolveThemeMode('system', false)).toBe('light');
    expect(resolveThemeMode(undefined, true)).toBe('light');
    expect(resolveThemeMode('blue', true)).toBe('light');
  });
});

describe('script chống nháy', () => {
  const run = (state: unknown, prefersDark = false) => {
    const r = document.documentElement;
    r.removeAttribute('data-theme');
    r.removeAttribute('style');
    if (state === undefined) localStorage.removeItem(UI_PREFS_STORAGE_KEY);
    else localStorage.setItem(UI_PREFS_STORAGE_KEY, typeof state === 'string' ? state : JSON.stringify({ state, version: 0 }));
    window.matchMedia = ((q: string) => ({ matches: prefersDark && q.includes('dark') })) as unknown as typeof window.matchMedia;
    new Function(THEME_BOOT_SCRIPT)();
    return { theme: r.getAttribute('data-theme'), bg: r.style.getPropertyValue('--az-bg'), font: r.style.getPropertyValue('--az-font') };
  };
  beforeEach(() => localStorage.clear());

  it('mọi font có sẵn đều có trong script (1 nguồn với FONT_OPTIONS)', () => {
    expect(Object.keys(BOOT_FONT_STACKS).sort()).toEqual(FONT_OPTIONS.map((f) => f.key).sort());
  });
  it('chưa có cài đặt -> Sáng + font mặc định', () => {
    expect(run(undefined)).toEqual({ theme: 'light', bg: SHELL_COLORS.light.bg, font: DEFAULT_FONT_STACK });
  });
  it('Tối + Be Vietnam Pro -> gắn ngay trước khi React chạy', () => {
    const r = run({ themeMode: 'dark', fontFamily: 'be-vietnam-pro' });
    expect(r.theme).toBe('dark');
    expect(r.bg).toBe(SHELL_COLORS.dark.bg);
    expect(r.font).toContain('Be Vietnam Pro');
  });
  it('Theo hệ thống: máy đang Tối -> dark; máy Sáng -> light', () => {
    expect(run({ themeMode: 'system' }, true).theme).toBe('dark');
    expect(run({ themeMode: 'system' }, false).theme).toBe('light');
  });
  it('font tự upload -> font mặc định (chờ FontFace nạp); JSON hỏng -> không lỗi, về mặc định', () => {
    expect(run({ fontFamily: 'custom:3' }).font).toBe(DEFAULT_FONT_STACK);
    expect(run('{hỏng').theme).toBe('light');
  });
});
