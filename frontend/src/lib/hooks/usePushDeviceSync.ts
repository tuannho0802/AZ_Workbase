'use client';

import { useEffect } from 'react';
import { pushApi } from '@/lib/api/push.api';
import { ensureServiceWorker, enablePushOnThisDevice, refreshThisDevice } from '@/lib/push/push-client';

/**
 * Sau khi đăng nhập (PLAN_PUSH_NOTIFICATIONS GĐ 2): đăng ký Service Worker + làm mới thiết bị này nếu đã bật đẩy
 * (cập nhật "lần cuối mở", chuyển chủ khi đổi người trên máy dùng chung). Mỗi phiên tab 1 lần / người.
 * Không hỏi quyền ở đây - chỉ hỏi khi người dùng bấm "Bật" trong Cài đặt.
 */
export function usePushDeviceSync(userId: number | undefined) {
  useEffect(() => {
    if (!userId || typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
    const flag = `azw-push-sync:${userId}`;
    let done = false;
    try {
      done = sessionStorage.getItem(flag) === '1';
    } catch {
      // sessionStorage bị chặn
    }
    void ensureServiceWorker().then(() => {
      if (done) return;
      try {
        sessionStorage.setItem(flag, '1');
      } catch {
        // bỏ qua
      }
      void refreshThisDevice();
    });

    // Trình duyệt đổi khoá đăng ký (sw.js báo) -> đăng ký lại (đã có quyền, không cần thao tác bấm).
    const onMessage = (e: MessageEvent) => {
      if ((e.data as { type?: string })?.type !== 'azw-push-resubscribe') return;
      void pushApi
        .getConfig()
        .then((c) => (c.available && c.vapidPublicKey && c.settings.enabled ? enablePushOnThisDevice(c.vapidPublicKey) : null))
        .catch(() => undefined);
    };
    navigator.serviceWorker.addEventListener('message', onMessage);
    return () => navigator.serviceWorker.removeEventListener('message', onMessage);
  }, [userId]);
}
