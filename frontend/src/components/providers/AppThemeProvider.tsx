'use client';

import { ConfigProvider, theme as antdTheme } from 'antd';
import viVN from 'antd/locale/vi_VN';
import { useEffect, useMemo, useSyncExternalStore, type ReactNode } from 'react';
import { useUiPrefsStore } from '@/lib/stores/ui-prefs.store';
import { DEFAULT_PRIMARY_COLOR, isHexColor } from '@/lib/user-settings/colors';
import { fontStackFor, parseCustomFontKey } from '@/lib/user-settings/fonts';
import { loadCustomFont } from '@/lib/user-settings/custom-font-loader';
import '@/lib/user-settings/web-fonts';

/**
 * Áp cài đặt hiển thị cá nhân cho TOÀN APP: màu chủ đạo, font chữ, sáng/tối (antd darkAlgorithm).
 * Thay cho <ConfigProvider> cố định trước đây ở root layout (mặc định y hệt cũ: #1890ff, bo góc 6, Arial).
 *
 * Lần render đầu (SSR + hydrate) luôn dùng mặc định rồi mới áp cài đặt đã lưu (localStorage) sau khi mount -
 * tránh lệch HTML giữa server và client (hydration mismatch).
 */
const noopSubscribe = () => () => {};

export function AppThemeProvider({ children }: { children: ReactNode }) {
  const { themeMode, primaryColor, fontFamily } = useUiPrefsStore();
  // false khi SSR/hydrate, true sau khi đã ở client (không setState trong effect).
  const mounted = useSyncExternalStore(noopSubscribe, () => true, () => false);

  const dark = mounted && themeMode === 'dark';
  const color = mounted && isHexColor(primaryColor) ? primaryColor : DEFAULT_PRIMARY_COLOR;
  const fontKey = mounted ? fontFamily : 'default';
  const stack = fontStackFor(fontKey);

  // Font tự upload: nạp file trước rồi mới có hiệu lực (trong lúc nạp trình duyệt dùng font dự phòng).
  useEffect(() => {
    const id = parseCustomFontKey(fontKey);
    if (id !== null) void loadCustomFont(id);
  }, [fontKey]);

  // Phần ngoài antd (body, thanh cuộn): font + nền + color-scheme theo chế độ.
  useEffect(() => {
    if (!mounted) return;
    const root = document.documentElement;
    root.dataset.theme = dark ? 'dark' : 'light';
    root.style.colorScheme = dark ? 'dark' : 'light';
    document.body.style.fontFamily = stack;
    document.body.style.background = dark ? '#000' : '';
    document.body.style.color = dark ? 'rgba(255,255,255,0.85)' : '';
  }, [mounted, dark, stack]);

  const themeConfig = useMemo(
    () => ({
      algorithm: dark ? antdTheme.darkAlgorithm : antdTheme.defaultAlgorithm,
      token: { colorPrimary: color, colorLink: color, borderRadius: 6, fontFamily: stack },
    }),
    [dark, color, stack],
  );

  return (
    <ConfigProvider locale={viVN} theme={themeConfig}>
      {children}
    </ConfigProvider>
  );
}
