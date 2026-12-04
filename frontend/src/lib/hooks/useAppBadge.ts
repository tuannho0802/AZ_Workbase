'use client';

import { useEffect } from 'react';

type BadgeNavigator = Navigator & { setAppBadge?: (n?: number) => Promise<void>; clearAppBadge?: () => Promise<void> };

/**
 * Số chưa đọc trên biểu tượng app đã cài (Badging API - PLAN_PUSH GĐ 5): đồng bộ theo chuông thông báo trong app
 * (đọc hết -> xoá số). Service Worker cũng cập nhật khi có thông báo đẩy lúc app đóng. Không hỗ trợ -> không làm gì.
 */
export function syncAppBadge(unread: number, nav: BadgeNavigator | undefined = typeof navigator === 'undefined' ? undefined : navigator) {
  if (!nav || typeof nav.setAppBadge !== 'function') return;
  const n = Math.max(0, Math.floor(unread || 0));
  const p = n > 0 ? nav.setAppBadge(Math.min(n, 999)) : nav.clearAppBadge?.();
  void p?.catch?.(() => undefined);
}

export function useAppBadge(unread: number | undefined) {
  useEffect(() => {
    if (typeof unread === 'number') syncAppBadge(unread);
  }, [unread]);
}
