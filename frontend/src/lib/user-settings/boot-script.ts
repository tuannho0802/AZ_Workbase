import { DEFAULT_FONT_STACK, FONT_OPTIONS } from './fonts';
import { PREFERS_DARK_QUERY, SHELL_COLORS } from './theme-mode';

/** Khoá localStorage của `useUiPrefsStore` (zustand persist) - script đọc thẳng, không chờ React. */
export const UI_PREFS_STORAGE_KEY = 'az-ui-prefs';

/** Font có sẵn: khoá -> chuỗi font-family (font tự upload dùng font mặc định cho tới khi FontFace nạp xong). */
export const BOOT_FONT_STACKS: Readonly<Record<string, string>> = Object.fromEntries(FONT_OPTIONS.map((f) => [f.key, f.stack]));

/**
 * Script CHỐNG NHÁY (PLAN_USER_SETTINGS_V2 - GĐ A, #2). Chạy inline trong <head> TRƯỚC lần vẽ đầu:
 * đọc cài đặt đã lưu ở localStorage -> gắn `html[data-theme]`, `color-scheme` và các biến CSS `--az-bg`, `--az-text`,
 * `--az-text-secondary`, `--az-font` (globals.css dùng cho body + màn chờ) -> F5 ở chế độ Tối không còn chớp trắng,
 * font đã chọn có ngay từ khung hình đầu.
 * Chỉ đụng `<html>` (ngoài cây React) - antd vẫn áp theme sau khi mount như cũ (tránh hydration mismatch).
 * CSP hiện cho phép script inline (`script-src 'self' 'unsafe-inline'`); nếu sau này siết CSP -> chuyển sang nonce.
 * Lỗi gì (localStorage bị chặn, JSON hỏng) cũng nuốt -> giao diện mặc định như trước khi có script.
 */
export function buildThemeBootScript(): string {
  const cfg = {
    k: UI_PREFS_STORAGE_KEY,
    q: PREFERS_DARK_QUERY,
    f: BOOT_FONT_STACKS,
    d: DEFAULT_FONT_STACK,
    c: SHELL_COLORS,
  };
  return `(function(){try{var C=${JSON.stringify(cfg)};var s={};try{s=(JSON.parse(localStorage.getItem(C.k)||'{}')||{}).state||{}}catch(e){}var m=s.themeMode;var dark=m==='dark'||(m==='system'&&window.matchMedia&&window.matchMedia(C.q).matches);var mode=dark?'dark':'light';var r=document.documentElement;var p=C.c[mode];r.setAttribute('data-theme',mode);r.style.colorScheme=mode;r.style.setProperty('--az-bg',p.bg);r.style.setProperty('--az-text',p.text);r.style.setProperty('--az-text-secondary',p.textSecondary);r.style.setProperty('--az-font',C.f[s.fontFamily]||C.d);}catch(e){}})();`;
}

export const THEME_BOOT_SCRIPT = buildThemeBootScript();
