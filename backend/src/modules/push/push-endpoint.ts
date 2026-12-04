import { createHash } from 'crypto';

/**
 * CHỐNG SSRF: máy chủ của ta sẽ POST tới `endpoint` do trình duyệt (tức người dùng) gửi lên -> chỉ chấp nhận đúng các
 * máy chủ push của trình duyệt lớn, bắt buộc https, không cổng lạ, không IP.
 *   - Chrome / Edge (Android, Windows, Mac) / Samsung Internet: fcm.googleapis.com
 *   - Firefox: *.push.services.mozilla.com
 *   - Edge cũ / Windows: *.notify.windows.com
 *   - Safari (iOS / iPadOS / macOS): web.push.apple.com, *.push.apple.com
 */
export const PUSH_HOST_PATTERNS: readonly RegExp[] = [
  /^fcm\.googleapis\.com$/,
  /^([a-z0-9-]+\.)*push\.services\.mozilla\.com$/,
  /^([a-z0-9-]+\.)*notify\.windows\.com$/,
  /^web\.push\.apple\.com$/,
  /^([a-z0-9-]+\.)*push\.apple\.com$/,
];

export function isAllowedPushEndpoint(raw: string): boolean {
  if (typeof raw !== 'string' || raw.length > 2000) return false;
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return false;
  }
  if (
    u.protocol !== 'https:' ||
    u.username ||
    u.password ||
    (u.port && u.port !== '443')
  )
    return false;
  return PUSH_HOST_PATTERNS.some((p) => p.test(u.hostname.toLowerCase()));
}

export const hashEndpoint = (endpoint: string) =>
  createHash('sha256').update(endpoint).digest('hex');

/** Khoá base64url của trình duyệt (p256dh ~87 ký tự, auth ~22). */
export const isBase64UrlKey = (v: unknown, min: number, max: number) =>
  typeof v === 'string' &&
  v.length >= min &&
  v.length <= max &&
  /^[A-Za-z0-9_-]+=*$/.test(v);

/** Đoán tên thiết bị + nền tảng từ User-Agent (chỉ để hiển thị - người dùng đổi tên được). */
export function deviceInfoFromUserAgent(ua: string | undefined | null): {
  platform: string;
  label: string;
} {
  const s = ua ?? '';
  const platform = /iPhone|iPad|iPod/i.test(s)
    ? 'ios'
    : /Android/i.test(s)
      ? 'android'
      : /Windows/i.test(s)
        ? 'windows'
        : /Macintosh|Mac OS X/i.test(s)
          ? 'mac'
          : /Linux/i.test(s)
            ? 'linux'
            : 'other';
  const browser = /Edg\//.test(s)
    ? 'Edge'
    : /SamsungBrowser/i.test(s)
      ? 'Samsung Internet'
      : /Firefox|FxiOS/i.test(s)
        ? 'Firefox'
        : /OPR\//.test(s)
          ? 'Opera'
          : /CriOS|Chrome\//.test(s)
            ? 'Chrome'
            : /Safari/i.test(s)
              ? 'Safari'
              : 'Trình duyệt';
  const device = /iPad/i.test(s)
    ? 'iPad'
    : /iPhone|iPod/i.test(s)
      ? 'iPhone'
      : platform === 'android'
        ? 'Android'
        : platform === 'windows'
          ? 'Windows'
          : platform === 'mac'
            ? 'Mac'
            : platform === 'linux'
              ? 'Linux'
              : 'Thiết bị';
  // iPhone/iPad chỉ nhận đẩy khi mở từ Màn hình chính -> ghi "Web app" thay vì tên trình duyệt.
  return {
    platform,
    label:
      platform === 'ios' ? `${device} · Web app` : `${browser} · ${device}`,
  };
}
