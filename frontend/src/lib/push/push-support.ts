/**
 * Nhận biết trạng thái thông báo đẩy của THIẾT BỊ hiện tại (thuần - test được). PLAN_PUSH_NOTIFICATIONS mục 7.
 *   - unsupported       : trình duyệt không có Service Worker / PushManager / Notification.
 *   - ios-needs-install : iPhone/iPad mở bằng Safari thường -> phải "Thêm vào MH chính" rồi mở từ biểu tượng (iOS 16.4+).
 *   - denied            : người dùng đã chặn - chỉ bật lại được trong cài đặt trình duyệt / hệ điều hành.
 *   - default           : chưa hỏi quyền.
 *   - granted           : đã cho phép (có thể đã/chưa đăng ký thiết bị với máy chủ).
 */
export type PushEnvState = 'unsupported' | 'ios-needs-install' | 'denied' | 'default' | 'granted';

export interface PushEnvInput {
  userAgent: string;
  maxTouchPoints: number;
  /** Đang chạy như app đã cài (display-mode standalone / navigator.standalone của iOS). */
  standalone: boolean;
  hasServiceWorker: boolean;
  hasPushManager: boolean;
  hasNotification: boolean;
  permission: NotificationPermission | null;
}

/** iPhone / iPod / iPad (kể cả iPadOS 13+ giả làm Mac: "Macintosh" + màn cảm ứng). */
export const isAppleMobile = (ua: string, maxTouchPoints: number) =>
  /iPhone|iPad|iPod/i.test(ua) || (/Macintosh/i.test(ua) && maxTouchPoints > 1);

export function detectPushEnv(i: PushEnvInput): PushEnvState {
  if (isAppleMobile(i.userAgent, i.maxTouchPoints) && !i.standalone) return 'ios-needs-install';
  if (!i.hasServiceWorker || !i.hasPushManager || !i.hasNotification) return 'unsupported';
  if (i.permission === 'denied') return 'denied';
  if (i.permission === 'granted') return 'granted';
  return 'default';
}

/** Đọc môi trường thật của trình duyệt (SSR -> unsupported). */
export function readPushEnv(): PushEnvInput {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return { userAgent: '', maxTouchPoints: 0, standalone: false, hasServiceWorker: false, hasPushManager: false, hasNotification: false, permission: null };
  }
  const nav = navigator as Navigator & { standalone?: boolean };
  let standalone = nav.standalone === true;
  try {
    standalone = standalone || window.matchMedia?.('(display-mode: standalone)').matches === true;
  } catch {
    // matchMedia không có (môi trường test)
  }
  const hasNotification = typeof window.Notification !== 'undefined';
  return {
    userAgent: nav.userAgent ?? '',
    maxTouchPoints: nav.maxTouchPoints ?? 0,
    standalone,
    hasServiceWorker: 'serviceWorker' in nav,
    hasPushManager: 'PushManager' in window,
    hasNotification,
    permission: hasNotification ? window.Notification.permission : null,
  };
}

/** Hướng dẫn mở lại quyền khi đã chặn - theo nền tảng. */
export function deniedHelp(ua: string, maxTouchPoints = 0): string {
  if (isAppleMobile(ua, maxTouchPoints)) return 'Mở Cài đặt của iPhone/iPad > Thông báo > AZWorkbase > bật "Cho phép thông báo", rồi mở lại Workbase.';
  if (/Android/i.test(ua)) return 'Bấm biểu tượng ⓘ / ổ khoá cạnh thanh địa chỉ > Quyền > Thông báo > Cho phép, rồi tải lại trang.';
  if (/Firefox/i.test(ua)) return 'Bấm biểu tượng ổ khoá cạnh thanh địa chỉ > xoá chặn "Gửi thông báo", rồi tải lại trang.';
  if (/Safari/i.test(ua) && !/Chrome|Edg/i.test(ua)) return 'Safari > Cài đặt > Trang web > Thông báo > chọn "Cho phép" cho Workbase, rồi tải lại trang.';
  return 'Bấm biểu tượng ổ khoá / ⓘ cạnh thanh địa chỉ > Thông báo > Cho phép, rồi tải lại trang. Trên máy tính, kiểm tra thêm thông báo của trình duyệt đã bật trong cài đặt hệ điều hành.';
}

/** Khoá VAPID (base64url) -> Uint8Array cho `pushManager.subscribe`. */
export function urlBase64ToUint8Array(base64: string): Uint8Array {
  const padding = '='.repeat((4 - (base64.length % 4)) % 4);
  const b64 = (base64 + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(b64);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

/** So khoá máy chủ của 1 đăng ký có trùng khoá VAPID hiện tại không (đổi khoá -> phải đăng ký lại). */
export function sameKey(a: ArrayBuffer | null | undefined, b: Uint8Array): boolean {
  if (!a) return true; // trình duyệt không cho đọc -> coi như trùng
  const x = new Uint8Array(a);
  if (x.length !== b.length) return false;
  for (let i = 0; i < x.length; i++) if (x[i] !== b[i]) return false;
  return true;
}
