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

/** Thông tin chẩn đoán thiết bị (Cài đặt > Thông báo đẩy > Kiểm tra thiết bị) - KHÔNG chứa endpoint/khoá đầy đủ. */
export interface PushDiagnostics {
  userAgent: string;
  standalone: boolean;
  permission: NotificationPermission | 'unsupported';
  serviceWorker: 'unsupported' | 'none' | 'installing' | 'waiting' | 'active';
  subscribed: boolean;
  /** Máy chủ push của trình duyệt (vd fcm.googleapis.com, web.push.apple.com) - chỉ tên miền. */
  pushHost: string | null;
  /** Đăng ký hiện tại dùng đúng khoá VAPID của máy chủ không (null = không đọc được / chưa đăng ký). */
  vapidMatches: boolean | null;
  badgeApi: boolean;
}

export interface PushDiagnosisContext {
  /** Máy chủ Workbase đã nhận diện thiết bị này (có trong danh sách). */
  serverKnows: boolean;
  serverEnabled: boolean;
  deviceActive: boolean | null;
  quietUntil: string | null;
}

export interface PushIssue {
  level: 'error' | 'warning' | 'ok';
  text: string;
}

const PUSH_SERVICE_NAMES: [RegExp, string][] = [
  [/googleapis\.com$/, 'Google (Chrome / Edge / Android)'],
  [/mozilla\.com$/, 'Mozilla (Firefox)'],
  [/apple\.com$/, 'Apple (Safari / iPhone)'],
  [/windows\.com$/, 'Microsoft (Windows)'],
];
export const pushServiceName = (host: string | null) => (host ? (PUSH_SERVICE_NAMES.find(([re]) => re.test(host))?.[1] ?? host) : '—');

/** Đọc kết quả kiểm tra -> danh sách vấn đề + cách sửa (theo thứ tự nên làm). Không có vấn đề -> 1 dòng "ok". */
export function diagnosePush(d: PushDiagnostics, ctx: PushDiagnosisContext): PushIssue[] {
  const out: PushIssue[] = [];
  const apple = isAppleMobile(d.userAgent, 0) || /iPad|iPhone/.test(d.userAgent);
  if (apple && !d.standalone) out.push({ level: 'error', text: 'iPhone/iPad chỉ nhận thông báo khi mở Workbase từ biểu tượng trên Màn hình chính.' });
  if (d.permission === 'unsupported' || d.serviceWorker === 'unsupported') {
    if (!out.length) out.push({ level: 'error', text: 'Trình duyệt này không hỗ trợ thông báo đẩy - dùng Chrome, Edge, Firefox hoặc Safari bản mới.' });
    return out;
  }
  if (d.permission === 'denied') out.push({ level: 'error', text: `Đã chặn quyền thông báo. ${deniedHelp(d.userAgent)}` });
  if (d.permission === 'default') out.push({ level: 'warning', text: 'Chưa bật trên thiết bị này - bấm "Bật thông báo trên thiết bị này" và chọn Cho phép.' });
  if (d.serviceWorker !== 'active') out.push({ level: 'warning', text: 'Bộ nhận thông báo (Service Worker) chưa chạy - tải lại trang (F5) rồi kiểm tra lại.' });
  if (d.permission === 'granted' && !d.subscribed) out.push({ level: 'warning', text: 'Đã cho phép nhưng thiết bị chưa đăng ký - bấm "Bật thông báo trên thiết bị này".' });
  if (d.subscribed && d.vapidMatches === false) out.push({ level: 'error', text: 'Khoá máy chủ đã đổi - bấm "Tắt trên thiết bị này" rồi bật lại.' });
  if (d.subscribed && !ctx.serverKnows) out.push({ level: 'warning', text: 'Máy chủ chưa ghi nhận thiết bị này - tải lại trang hoặc bấm bật lại.' });
  if (!ctx.serverEnabled) out.push({ level: 'warning', text: 'Công tắc "Nhận thông báo đẩy" đang tắt - không thiết bị nào nhận.' });
  if (ctx.deviceActive === false) out.push({ level: 'warning', text: 'Thiết bị này đang bị tạm tắt trong danh sách "Thiết bị đã bật".' });
  if (ctx.quietUntil) out.push({ level: 'warning', text: 'Đang trong giờ yên lặng - thông báo (trừ Gửi thử) được giữ lại để gửi bù.' });
  if (!out.length) {
    out.push({
      level: 'ok',
      text: 'Thiết bị sẵn sàng. Nếu bấm Gửi thử mà không thấy: tắt chế độ Không làm phiền / Tập trung và kiểm tra thông báo của trình duyệt trong cài đặt hệ điều hành.',
    });
  }
  return out;
}

/** Văn bản để "Sao chép thông tin" gửi cho quản trị viên khi cần hỗ trợ. */
export function formatDiagnostics(d: PushDiagnostics, ctx: PushDiagnosisContext, issues: PushIssue[]): string {
  const yn = (v: boolean | null) => (v === null ? '—' : v ? 'có' : 'không');
  return [
    `Trình duyệt: ${d.userAgent}`,
    `Chạy như app (Màn hình chính): ${yn(d.standalone)}`,
    `Quyền thông báo: ${d.permission}`,
    `Service Worker: ${d.serviceWorker}`,
    `Đã đăng ký trên trình duyệt: ${yn(d.subscribed)}`,
    `Dịch vụ push: ${pushServiceName(d.pushHost)}`,
    `Khoá máy chủ khớp: ${yn(d.vapidMatches)}`,
    `Máy chủ đã ghi nhận thiết bị: ${yn(ctx.serverKnows)}`,
    `Công tắc tổng: ${ctx.serverEnabled ? 'bật' : 'tắt'}`,
    `Hỗ trợ số trên biểu tượng app: ${yn(d.badgeApi)}`,
    '',
    ...issues.map((i) => `- ${i.text}`),
  ].join('\n');
}

/** Lời nhắc ở Trang chủ (PLAN_PUSH GĐ 5): chỉ khi máy chủ đã bật đẩy, thiết bị CHƯA hỏi quyền (hoặc iPhone chưa cài), chưa tắt nhắc. */
export function shouldShowPushReminder(env: PushEnvState | null, dismissed: boolean, serverAvailable: boolean | undefined): boolean {
  return !dismissed && serverAvailable === true && (env === 'default' || env === 'ios-needs-install');
}

export const pushReminderKey = (userId: number) => `azw-push-reminder-dismissed:${userId}`;
