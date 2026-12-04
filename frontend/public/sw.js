/*
 * Service Worker - CHỈ dùng cho thông báo đẩy (PLAN_PUSH_NOTIFICATIONS). KHÔNG cache trang/tài nguyên (không có
 * fetch handler) -> không bao giờ làm app "kẹt bản cũ". Đổi file này = trình duyệt tự cập nhật (Cache-Control: no-cache).
 */
const SW_VERSION = 'push-v2';
const DEFAULT_URL = '/thong-bao';

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

// Chỉ cho mở trang trong chính Workbase (payload không bao giờ được dẫn ra ngoài).
function safeUrl(raw) {
  try {
    const u = new URL(raw || DEFAULT_URL, self.location.origin);
    return u.origin === self.location.origin ? u.href : new URL(DEFAULT_URL, self.location.origin).href;
  } catch (e) {
    return new URL(DEFAULT_URL, self.location.origin).href;
  }
}

// Số chưa đọc trên biểu tượng app đã cài (Badging API - Chrome/Edge desktop đã cài, iOS 16.4+ Màn hình chính). Không
// hỗ trợ / lỗi -> bỏ qua, không bao giờ làm hỏng việc hiện thông báo.
function updateBadge(n) {
  try {
    const nav = self.navigator;
    if (typeof n !== 'number' || !nav || !('setAppBadge' in nav)) return Promise.resolve();
    return (n > 0 ? nav.setAppBadge(Math.min(n, 999)) : nav.clearAppBadge()).catch(() => undefined);
  } catch (e) {
    return Promise.resolve();
  }
}

self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch (e) {
    data = { body: event.data ? event.data.text() : '' };
  }
  const title = data.title || 'AZWorkbase';
  const options = {
    body: data.body || 'Bạn có thông báo mới',
    icon: '/icons/icon-192.png',
    badge: '/icons/badge-96.png',
    tag: data.tag || undefined,
    renotify: !!data.tag,
    data: { url: safeUrl(data.url), v: SW_VERSION },
    lang: 'vi',
  };
  // iOS/Safari BẮT BUỘC mỗi lần push phải hiện 1 thông báo (không thì bị thu hồi quyền) -> luôn showNotification.
  event.waitUntil(Promise.all([self.registration.showNotification(title, options), updateBadge(data.badge)]));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const target = (event.notification.data && event.notification.data.url) || safeUrl(DEFAULT_URL);
  event.waitUntil(
    (async () => {
      const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      // Đã mở Workbase -> dùng lại cửa sổ đó (điều hướng tới trang đích), không mở tab mới.
      for (const w of wins) {
        if (new URL(w.url).origin !== self.location.origin) continue;
        try {
          await w.focus();
          if (typeof w.navigate === 'function') {
            const r = await w.navigate(target);
            if (r) return;
          }
          // Không điều hướng được (iOS cũ / cửa sổ không do SW điều khiển) -> nhờ trang tự chuyển (usePushDeviceSync).
          w.postMessage({ type: 'azw-push-navigate', url: target });
          return;
        } catch (e) {
          // cửa sổ không điều hướng được -> mở mới bên dưới
        }
      }
      await self.clients.openWindow(target);
    })(),
  );
});

// Trình duyệt tự đổi khoá đăng ký (hiếm) -> báo các tab đang mở để đăng ký lại với máy chủ.
self.addEventListener('pushsubscriptionchange', (event) => {
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((wins) => {
      wins.forEach((w) => w.postMessage({ type: 'azw-push-resubscribe' }));
    }),
  );
});
