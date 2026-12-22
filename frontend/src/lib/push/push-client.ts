import { pushApi, type PushDevice, type PushSubscriptionJson } from '@/lib/api/push.api';
import { readPushEnv, sameKey, urlBase64ToUint8Array, type PushDiagnostics } from './push-support';

/**
 * Phía trình duyệt của thông báo đẩy: đăng ký Service Worker, xin quyền + đăng ký thiết bị, gỡ đăng ký.
 * Lưu ý Safari: `subscribe()` phải chạy TRONG thao tác bấm của người dùng -> `enablePushOnThisDevice` gọi thẳng từ
 * onClick, Service Worker đã được đăng ký sẵn từ lúc vào app (`ensureServiceWorker`).
 */
let regPromise: Promise<ServiceWorkerRegistration | null> | null = null;

export function ensureServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return Promise.resolve(null);
  if (!regPromise) {
    regPromise = navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => {
      regPromise = null;
      return null;
    });
  }
  return regPromise;
}

export async function getCurrentSubscription(): Promise<PushSubscription | null> {
  const reg = await ensureServiceWorker();
  if (!reg?.pushManager) return null;
  try {
    return await reg.pushManager.getSubscription();
  } catch {
    return null;
  }
}

const toJson = (sub: PushSubscription): PushSubscriptionJson => {
  const j = sub.toJSON() as { endpoint?: string; keys?: { p256dh?: string; auth?: string } };
  return { endpoint: j.endpoint ?? sub.endpoint, keys: { p256dh: j.keys?.p256dh ?? '', auth: j.keys?.auth ?? '' } };
};

/**
 * [AUDIT C-PUSH-4] Gộp các lần đăng ký CÙNG endpoint đang chạy dở thành 1 request: `usePushDeviceSync` (sau đăng nhập),
 * trang Cài đặt > Thông báo đẩy (lúc mở) và tin `azw-push-resubscribe` của Service Worker đều tự gọi đăng ký, cộng thêm
 * người dùng bấm "Bật" 2 lần -> trước đây bắn nhiều POST /me/push/subscriptions song song cho cùng 1 thiết bị (máy chủ
 * có thể dính trùng khoá UNIQUE -> báo lỗi dù đã bật được). Xong (thành công/lỗi) là nhả để lần sau gọi lại bình thường.
 */
const inflightRegister = new Map<string, Promise<PushDevice>>();

function registerOnce(json: PushSubscriptionJson): Promise<PushDevice> {
  const key = `${json.endpoint}|${json.keys.p256dh}|${json.keys.auth}`;
  const running = inflightRegister.get(key);
  if (running) return running;
  const job = Promise.resolve()
    .then(() => pushApi.register(json))
    .finally(() => {
      inflightRegister.delete(key);
    });
  inflightRegister.set(key, job);
  return job;
}

export class PushPermissionError extends Error {
  constructor(public readonly permission: NotificationPermission) {
    super(permission === 'denied' ? 'Bạn đã chặn thông báo cho Workbase' : 'Chưa cho phép thông báo');
  }
}

/**
 * Bật trên thiết bị này: (trình duyệt hỏi quyền) -> đăng ký với máy chủ push -> gửi lên Workbase.
 * Khoá VAPID đổi -> gỡ đăng ký cũ rồi đăng ký lại.
 */
/**
 * Xin quyền NGAY (đồng bộ trong cú bấm) - Safari / iOS chỉ cho hỏi quyền trong thao tác người dùng, và "khoảng cho phép"
 * có thể hết sau vài lần `await`. Hỗ trợ cả kiểu callback của Safari cũ.
 */
export function requestPermissionInGesture(): Promise<NotificationPermission> {
  if (typeof window === 'undefined' || typeof window.Notification === 'undefined') return Promise.resolve('denied');
  const N = window.Notification;
  if (N.permission !== 'default') return Promise.resolve(N.permission);
  return new Promise((resolve) => {
    try {
      const r = N.requestPermission((p) => resolve(p));
      if (r && typeof r.then === 'function') r.then(resolve, () => resolve(N.permission));
    } catch {
      resolve(N.permission);
    }
  });
}

export async function enablePushOnThisDevice(vapidPublicKey: string): Promise<PushDevice> {
  // PHẢI là lệnh đầu tiên (trước mọi await) - xem requestPermissionInGesture.
  const permission = await requestPermissionInGesture();
  if (permission !== 'granted') throw new PushPermissionError(permission);
  const reg = await ensureServiceWorker();
  if (!reg?.pushManager) throw new Error('Trình duyệt này không hỗ trợ thông báo đẩy');
  const key = urlBase64ToUint8Array(vapidPublicKey);
  let sub = await reg.pushManager.getSubscription();
  if (sub && !sameKey(sub.options?.applicationServerKey, key)) {
    await sub.unsubscribe().catch(() => undefined);
    sub = null;
  }
  if (!sub) {
    try {
      sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key as BufferSource });
    } catch (e) {
      const perm = readPushEnv().permission;
      if (perm && perm !== 'granted') throw new PushPermissionError(perm);
      throw e;
    }
  }
  return registerOnce(toJson(sub));
}

/** Làm mới thiết bị này với máy chủ (mở app / đổi người đăng nhập trên máy dùng chung). Không throw. */
export async function refreshThisDevice(): Promise<PushDevice | null> {
  if (readPushEnv().permission !== 'granted') return null;
  const sub = await getCurrentSubscription();
  if (!sub) return null;
  try {
    return await registerOnce(toJson(sub));
  } catch {
    return null;
  }
}

/** Tắt trên thiết bị này: gỡ trên máy chủ Workbase + gỡ khỏi trình duyệt. */
export async function disablePushOnThisDevice(): Promise<void> {
  const sub = await getCurrentSubscription();
  if (!sub) return;
  try {
    await pushApi.unsubscribe(sub.endpoint);
  } finally {
    await sub.unsubscribe().catch(() => undefined);
  }
}

/**
 * Khi ĐĂNG XUẤT: gỡ thiết bị này (để người dùng kế tiếp trên máy dùng chung không nhận thông báo của người trước).
 * Tối đa `timeoutMs` - không bao giờ chặn việc đăng xuất.
 */
export async function unsubscribeOnLogout(timeoutMs = 2500): Promise<void> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
  const job = disablePushOnThisDevice().catch(() => undefined);
  await Promise.race([job, new Promise((r) => setTimeout(r, timeoutMs))]);
}

export async function collectPushDiagnostics(vapidPublicKey: string | null): Promise<PushDiagnostics> {
  const env = readPushEnv();
  const out: PushDiagnostics = {
    userAgent: env.userAgent,
    standalone: env.standalone,
    permission: env.permission ?? 'unsupported',
    serviceWorker: env.hasServiceWorker ? 'none' : 'unsupported',
    subscribed: false,
    pushHost: null,
    vapidMatches: null,
    badgeApi: typeof navigator !== 'undefined' && 'setAppBadge' in navigator,
  };
  if (!env.hasServiceWorker) return out;
  try {
    const reg = await navigator.serviceWorker.getRegistration('/');
    if (reg) out.serviceWorker = reg.active ? 'active' : reg.waiting ? 'waiting' : reg.installing ? 'installing' : 'none';
    const sub = reg?.pushManager ? await reg.pushManager.getSubscription() : null;
    if (sub) {
      out.subscribed = true;
      try {
        out.pushHost = new URL(sub.endpoint).hostname;
      } catch {
        out.pushHost = null;
      }
      if (vapidPublicKey) {
        const key = sub.options?.applicationServerKey;
        out.vapidMatches = key ? sameKey(key, urlBase64ToUint8Array(vapidPublicKey)) : null;
      }
    }
  } catch {
    // bỏ qua - trả những gì đọc được
  }
  return out;
}
