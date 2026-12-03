/**
 * Chế độ hiển thị (PLAN_USER_SETTINGS_V2 - GĐ A): 'light' | 'dark' | 'system' (theo Windows/macOS/điện thoại).
 * Hàm thuần - dùng chung cho AppThemeProvider và script chống nháy (`boot-script.ts`).
 */
export type ThemeModeSetting = 'light' | 'dark' | 'system';
export type ResolvedThemeMode = 'light' | 'dark';

export const THEME_MODE_SETTINGS: readonly ThemeModeSetting[] = ['light', 'dark', 'system'];

export const PREFERS_DARK_QUERY = '(prefers-color-scheme: dark)';

/** Chế độ thật đang áp dụng. Giá trị lạ -> 'light' (an toàn, như mặc định cũ). */
export function resolveThemeMode(mode: unknown, prefersDark: boolean): ResolvedThemeMode {
  if (mode === 'dark') return 'dark';
  if (mode === 'system') return prefersDark ? 'dark' : 'light';
  return 'light';
}

/**
 * Màu nền/chữ của phần NGOÀI antd (body, màn chờ đăng nhập) theo chế độ. Tối khớp `colorBgLayout`/`colorText` của
 * antd darkAlgorithm để không có "vệt" khác màu khi antd vẽ lên.
 */
export const SHELL_COLORS: Record<ResolvedThemeMode, { bg: string; text: string; textSecondary: string }> = {
  // Sáng = đúng giá trị body trước đây (#fff / #171717) - không đổi gì với người không dùng Tối.
  light: { bg: '#ffffff', text: '#171717', textSecondary: 'rgba(0, 0, 0, 0.65)' },
  dark: { bg: '#000000', text: 'rgba(255, 255, 255, 0.85)', textSecondary: 'rgba(255, 255, 255, 0.65)' },
};
