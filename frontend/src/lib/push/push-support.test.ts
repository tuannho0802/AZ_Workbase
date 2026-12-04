import { describe, expect, it } from 'vitest';
import { deniedHelp, detectPushEnv, isAppleMobile, sameKey, urlBase64ToUint8Array, type PushEnvInput } from './push-support';

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 Version/17.4 Mobile/15E148 Safari/604.1';
const IPAD_DESKTOP = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/17.4 Safari/605.1.15';
const CHROME_WIN = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124.0 Safari/537.36';
const ANDROID = 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/124.0 Mobile Safari/537.36';

const env = (o: Partial<PushEnvInput> = {}): PushEnvInput => ({
  userAgent: CHROME_WIN,
  maxTouchPoints: 0,
  standalone: false,
  hasServiceWorker: true,
  hasPushManager: true,
  hasNotification: true,
  permission: 'default',
  ...o,
});

describe('detectPushEnv', () => {
  it('PC / Android: theo quyền', () => {
    expect(detectPushEnv(env())).toBe('default');
    expect(detectPushEnv(env({ permission: 'granted' }))).toBe('granted');
    expect(detectPushEnv(env({ permission: 'denied', userAgent: ANDROID }))).toBe('denied');
  });
  it('thiếu API -> unsupported', () => {
    expect(detectPushEnv(env({ hasPushManager: false }))).toBe('unsupported');
    expect(detectPushEnv(env({ hasServiceWorker: false }))).toBe('unsupported');
    expect(detectPushEnv(env({ hasNotification: false, permission: null }))).toBe('unsupported');
  });
  it('iPhone mở bằng Safari thường -> cần cài lên Màn hình chính (dù thiếu PushManager)', () => {
    expect(detectPushEnv(env({ userAgent: IPHONE, hasPushManager: false, hasNotification: false }))).toBe('ios-needs-install');
  });
  it('iPadOS giả làm Mac (có cảm ứng) cũng cần cài', () => {
    expect(detectPushEnv(env({ userAgent: IPAD_DESKTOP, maxTouchPoints: 5 }))).toBe('ios-needs-install');
    // Mac thật (không cảm ứng) -> bình thường
    expect(detectPushEnv(env({ userAgent: IPAD_DESKTOP, maxTouchPoints: 0 }))).toBe('default');
  });
  it('iPhone đã mở từ Màn hình chính -> bình thường', () => {
    expect(detectPushEnv(env({ userAgent: IPHONE, standalone: true }))).toBe('default');
    expect(detectPushEnv(env({ userAgent: IPHONE, standalone: true, hasPushManager: false }))).toBe('unsupported');
  });
});

describe('helper', () => {
  it('isAppleMobile', () => {
    expect(isAppleMobile(IPHONE, 5)).toBe(true);
    expect(isAppleMobile(ANDROID, 5)).toBe(false);
  });
  it('deniedHelp theo nền tảng', () => {
    expect(deniedHelp(IPHONE, 5)).toMatch(/Cài đặt của iPhone/);
    expect(deniedHelp(ANDROID)).toMatch(/Quyền > Thông báo/);
    expect(deniedHelp(CHROME_WIN)).toMatch(/ổ khoá/);
    expect(deniedHelp(IPAD_DESKTOP)).toMatch(/Safari > Cài đặt/);
  });
  it('urlBase64ToUint8Array + sameKey', () => {
    const k = urlBase64ToUint8Array('AQID_-8');
    expect(Array.from(k)).toEqual([1, 2, 3, 255, 239]);
    expect(sameKey(k.buffer as ArrayBuffer, k)).toBe(true);
    expect(sameKey(new Uint8Array([1, 2]).buffer, k)).toBe(false);
    expect(sameKey(null, k)).toBe(true);
  });
});
