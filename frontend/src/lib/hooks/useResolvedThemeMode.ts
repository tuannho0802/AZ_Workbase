'use client';

import { useSyncExternalStore } from 'react';
import { useEffectivePref } from '@/lib/stores/ui-prefs.store';
import { PREFERS_DARK_QUERY, resolveThemeMode, type ResolvedThemeMode } from '@/lib/user-settings/theme-mode';

const noopSubscribe = () => () => {};

/** Theo dõi Sáng/Tối của hệ điều hành (đổi trong Windows/macOS/điện thoại -> cập nhật ngay, không cần F5). */
function subscribePrefersDark(cb: () => void) {
  if (typeof window === 'undefined' || !window.matchMedia) return () => {};
  const mq = window.matchMedia(PREFERS_DARK_QUERY);
  mq.addEventListener('change', cb);
  return () => mq.removeEventListener('change', cb);
}
const getPrefersDark = () => typeof window !== 'undefined' && !!window.matchMedia?.(PREFERS_DARK_QUERY).matches;

/** Hệ điều hành đang ở chế độ Tối? (luôn false khi SSR). */
export function usePrefersDark(): boolean {
  return useSyncExternalStore(subscribePrefersDark, getPrefersDark, () => false);
}

/** Đã chạy ở client chưa (false khi SSR/hydrate) - dùng để tránh hydration mismatch. */
export function useMounted(): boolean {
  return useSyncExternalStore(noopSubscribe, () => true, () => false);
}

/**
 * Chế độ hiển thị ĐANG ÁP DỤNG ('light' | 'dark'), đã tính cả "Theo hệ thống". Trả 'light' trước khi mount.
 * Dùng thay cho việc tự so `themeMode === 'dark'` (sai khi người dùng chọn "Theo hệ thống").
 */
export function useResolvedThemeMode(): ResolvedThemeMode {
  const themeMode = useEffectivePref('themeMode'); // gồm cả bản nháp xem trước ở trang Cài đặt
  const mounted = useMounted();
  const prefersDark = usePrefersDark();
  return mounted ? resolveThemeMode(themeMode, prefersDark) : 'light';
}
