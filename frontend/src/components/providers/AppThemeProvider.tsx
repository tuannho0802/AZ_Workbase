'use client';

import { ConfigProvider, theme as antdTheme } from 'antd';
import viVN from 'antd/locale/vi_VN';
import { useEffect, useMemo, type ReactNode } from 'react';
import { useEffectivePref } from '@/lib/stores/ui-prefs.store';
import { DEFAULT_PRIMARY_COLOR, isHexColor } from '@/lib/user-settings/colors';
import { fontStackFor, parseUploadedFontKey } from '@/lib/user-settings/fonts';
import { loadFont } from '@/lib/user-settings/custom-font-loader';
import { SHELL_COLORS } from '@/lib/user-settings/theme-mode';
import { themeCssVars } from '@/lib/user-settings/themed-colors';
import { fontSizeTokens, themeAlgorithms } from '@/lib/user-settings/display';
import { useMounted, useResolvedThemeMode } from '@/lib/hooks/useResolvedThemeMode';
import '@/lib/user-settings/web-fonts';

/**
 * Áp cài đặt hiển thị cá nhân cho TOÀN APP: màu chủ đạo, font chữ, Sáng/Tối/Theo hệ thống (antd darkAlgorithm).
 * Mặc định y hệt cấu hình cũ (#1890ff, bo góc 6, Arial).
 *
 * - antd: lần render đầu (SSR + hydrate) dùng mặc định rồi mới áp cài đặt sau khi mount - tránh hydration mismatch.
 * - Phần ngoài antd (`<html>`: data-theme, color-scheme, biến CSS --az-bg/--az-text/--az-font): script chống nháy
 *   (`lib/user-settings/boot-script.ts`) đã gắn TRƯỚC lần vẽ đầu; provider này chỉ cập nhật lại khi người dùng đổi
 *   cài đặt hoặc khi hệ điều hành đổi Sáng/Tối (chế độ "Theo hệ thống").
 */
export function AppThemeProvider({ children }: { children: ReactNode }) {
  // Giá trị hiệu lực = bản nháp xem trước ở trang Cài đặt (chưa lưu) nếu có, không thì giá trị đã lưu.
  const primaryColor = useEffectivePref('primaryColor');
  const fontFamily = useEffectivePref('fontFamily');
  const fontSize = useEffectivePref('fontSize');
  const density = useEffectivePref('density');
  const mounted = useMounted();
  const mode = useResolvedThemeMode();
  const dark = mode === 'dark';
  const color = mounted && isHexColor(primaryColor) ? primaryColor : DEFAULT_PRIMARY_COLOR;
  const fontKey = mounted ? fontFamily : 'default';
  const stack = fontStackFor(fontKey);

  // Font upload (cá nhân / dùng chung của công ty): nạp file trước rồi mới có hiệu lực (trong lúc nạp dùng font dự phòng).
  useEffect(() => {
    const ref = parseUploadedFontKey(fontKey);
    if (ref) void loadFont(ref);
  }, [fontKey]);

  const themeConfig = useMemo(
    () => ({
      // GĐ C: mật độ "Gọn" = thu gọn ô/padding, GIỮ cỡ chữ (lib/user-settings/display.ts).
      algorithm: themeAlgorithms(dark, mounted ? density : 'comfortable'),
      token: { colorPrimary: color, colorLink: color, borderRadius: 6, fontFamily: stack, ...fontSizeTokens(mounted ? fontSize : null) },
    }),
    [dark, color, stack, mounted, density, fontSize],
  );

  // Màu ghi trong style của các trang (themeBg/themeText/themeBorder - GĐ B) đọc biến CSS --az-c-* trên <html>:
  // tính từ token antd hiện tại (Sáng/Tối + màu chủ đạo) và gắn lại mỗi khi theme đổi.
  const cssVars = useMemo(() => themeCssVars(antdTheme.getDesignToken(themeConfig), dark), [themeConfig, dark]);
  useEffect(() => {
    const root = document.documentElement;
    for (const [k, val] of Object.entries(cssVars)) root.style.setProperty(k, val);
  }, [cssVars]);

  // Đồng bộ phần ngoài antd (cùng biến CSS với script chống nháy).
  useEffect(() => {
    if (!mounted) return;
    const root = document.documentElement;
    const shell = SHELL_COLORS[mode];
    root.dataset.theme = mode;
    root.style.colorScheme = mode;
    root.style.setProperty('--az-bg', shell.bg);
    root.style.setProperty('--az-text', shell.text);
    root.style.setProperty('--az-text-secondary', shell.textSecondary);
    root.style.setProperty('--az-font', stack);
  }, [mounted, mode, stack]);


  return (
    <ConfigProvider locale={viVN} theme={themeConfig}>
      {children}
    </ConfigProvider>
  );
}
