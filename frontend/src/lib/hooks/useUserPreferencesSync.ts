'use client';

import { useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { userPreferencesApi } from '@/lib/api/user-preferences.api';
import { useUiPrefsStore } from '@/lib/stores/ui-prefs.store';

export const USER_PREFERENCES_QUERY_KEY = ['me', 'preferences'] as const;

/**
 * Đồng bộ cài đặt hiển thị cá nhân từ BE vào `useUiPrefsStore` (AppThemeProvider đọc store để áp màu/font/sáng-tối,
 * Sidebar đọc để sắp xếp/nhóm). Gọi 1 lần ở dashboard layout. Đổi tài khoản trên cùng máy -> bỏ ngay cài đặt cũ.
 */
export function useUserPreferencesSync(userId: number | undefined) {
  const storeUserId = useUiPrefsStore((s) => s.userId);
  const setFromServer = useUiPrefsStore((s) => s.setFromServer);
  const reset = useUiPrefsStore((s) => s.reset);

  useEffect(() => {
    if (userId && storeUserId !== null && storeUserId !== userId) reset();
  }, [userId, storeUserId, reset]);

  const q = useQuery({
    queryKey: [...USER_PREFERENCES_QUERY_KEY, userId],
    queryFn: userPreferencesApi.get,
    enabled: !!userId,
    // 15 phút như /users/me (ME_MAX_AGE_MS) + được lưu cache localStorage (query-persist) -> F5 trong 15 phút không gọi API.
    // Cài đặt chỉ đổi khi chính user lưu (cập nhật cache ngay); đổi từ máy khác sẽ thấy sau tối đa 15 phút.
    staleTime: 15 * 60 * 1000,
  });

  useEffect(() => {
    if (userId && q.data) setFromServer(userId, q.data);
  }, [userId, q.data, setFromServer]);

  return q;
}
