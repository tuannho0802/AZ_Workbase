import {
  deviceInfoFromUserAgent,
  hashEndpoint,
  isAllowedPushEndpoint,
  isBase64UrlKey,
} from './push-endpoint';

describe('isAllowedPushEndpoint (chống SSRF)', () => {
  it.each([
    'https://fcm.googleapis.com/fcm/send/abc:APA91',
    'https://updates.push.services.mozilla.com/wpush/v2/gAAA',
    'https://wns2-par02p.notify.windows.com/w/?token=BQYAAA',
    'https://web.push.apple.com/QGx',
    'https://api.push.apple.com/3/device/x',
  ])('chấp nhận máy chủ push thật: %s', (u) =>
    expect(isAllowedPushEndpoint(u)).toBe(true),
  );

  it.each([
    'http://fcm.googleapis.com/fcm/send/abc',
    'https://evil.com/fcm.googleapis.com',
    'https://fcm.googleapis.com.evil.com/x',
    'https://localhost/x',
    'https://127.0.0.1/x',
    'https://169.254.169.254/latest/meta-data',
    'https://fcm.googleapis.com:8443/x',
    'https://user:pass@fcm.googleapis.com/x',
    'https://pushservicesmozilla.com/x',
    'not a url',
    '',
    `https://fcm.googleapis.com/${'a'.repeat(2100)}`,
  ])('từ chối: %s', (u) => expect(isAllowedPushEndpoint(u)).toBe(false));
});

describe('helper', () => {
  it('hashEndpoint ổn định, 64 ký tự hex', () => {
    expect(hashEndpoint('x')).toMatch(/^[0-9a-f]{64}$/);
    expect(hashEndpoint('x')).toBe(hashEndpoint('x'));
    expect(hashEndpoint('x')).not.toBe(hashEndpoint('y'));
  });
  it('isBase64UrlKey', () => {
    expect(
      isBase64UrlKey(
        'BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM',
        40,
        255,
      ),
    ).toBe(true);
    expect(isBase64UrlKey('abc$%', 1, 255)).toBe(false);
    expect(isBase64UrlKey('short', 40, 255)).toBe(false);
    expect(isBase64UrlKey(undefined, 1, 255)).toBe(false);
  });
  it.each([
    [
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 Version/17.4 Mobile/15E148 Safari/604.1',
      'ios',
      'iPhone · Web app',
    ],
    [
      'Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 Chrome/124.0 Mobile Safari/537.36',
      'android',
      'Chrome · Android',
    ],
    [
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124.0 Safari/537.36 Edg/124.0',
      'windows',
      'Edge · Windows',
    ],
    [
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_4) AppleWebKit/605.1.15 Version/17.4 Safari/605.1.15',
      'mac',
      'Safari · Mac',
    ],
    [
      'Mozilla/5.0 (X11; Linux x86_64; rv:125.0) Gecko/20100101 Firefox/125.0',
      'linux',
      'Firefox · Linux',
    ],
    [undefined, 'other', 'Trình duyệt · Thiết bị'],
  ])('deviceInfoFromUserAgent(%s)', (ua, platform, label) => {
    expect(deviceInfoFromUserAgent(ua as string | undefined)).toEqual({
      platform,
      label,
    });
  });
});
