import { describe, expect, it } from 'vitest';
import { diagnosePush, formatDiagnostics, pushServiceName, shouldShowPushReminder, type PushDiagnostics, type PushDiagnosisContext } from './push-support';

const CHROME = 'Mozilla/5.0 (Windows NT 10.0) AppleWebKit/537.36 Chrome/124.0 Safari/537.36';
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 Version/17.4 Mobile/15E148 Safari/604.1';
const ok: PushDiagnostics = {
  userAgent: CHROME,
  standalone: false,
  permission: 'granted',
  serviceWorker: 'active',
  subscribed: true,
  pushHost: 'fcm.googleapis.com',
  vapidMatches: true,
  badgeApi: true,
};
const ctx: PushDiagnosisContext = { serverKnows: true, serverEnabled: true, deviceActive: true, quietUntil: null };
const texts = (d: Partial<PushDiagnostics>, c: Partial<PushDiagnosisContext> = {}) => diagnosePush({ ...ok, ...d }, { ...ctx, ...c }).map((i) => `${i.level}:${i.text}`);

describe('diagnosePush', () => {
  it('mọi thứ ổn -> 1 dòng ok kèm mẹo Không làm phiền', () => {
    expect(texts({})).toEqual([expect.stringMatching(/^ok:Thiết bị sẵn sàng.*Không làm phiền/)]);
  });
  it('iPhone chưa mở từ Màn hình chính', () => {
    expect(texts({ userAgent: IPHONE, standalone: false })[0]).toMatch(/^error:iPhone\/iPad chỉ nhận/);
  });
  it('không hỗ trợ -> dừng sớm', () => {
    expect(texts({ permission: 'unsupported', serviceWorker: 'unsupported' })).toEqual([expect.stringMatching(/không hỗ trợ/)]);
  });
  it('chưa hỏi quyền -> KHÔNG được báo "sẵn sàng"', () => {
    const t = texts({ permission: 'default', subscribed: false, pushHost: null, vapidMatches: null }, { serverKnows: false });
    expect(t[0]).toMatch(/^warning:Chưa bật trên thiết bị này/);
    expect(t.some((x) => x.startsWith('ok:'))).toBe(false);
  });

  it('đã chặn / SW chưa chạy / cho phép mà chưa đăng ký', () => {
    expect(texts({ permission: 'denied', subscribed: false })[0]).toMatch(/^error:Đã chặn quyền thông báo/);
    expect(texts({ serviceWorker: 'none' })).toEqual([expect.stringMatching(/^warning:Bộ nhận thông báo/)]);
    expect(texts({ subscribed: false, pushHost: null, vapidMatches: null })).toEqual([expect.stringMatching(/chưa đăng ký/)]);
  });
  it('khoá đổi / máy chủ chưa biết / công tắc tắt / thiết bị tạm tắt / giờ yên lặng', () => {
    expect(texts({ vapidMatches: false })[0]).toMatch(/Khoá máy chủ đã đổi/);
    expect(texts({}, { serverKnows: false })[0]).toMatch(/chưa ghi nhận/);
    expect(texts({}, { serverEnabled: false })[0]).toMatch(/Nhận thông báo đẩy/);
    expect(texts({}, { deviceActive: false })[0]).toMatch(/tạm tắt/);
    expect(texts({}, { quietUntil: '2026-12-05T00:00:00Z' })[0]).toMatch(/giờ yên lặng/);
  });
});

describe('formatDiagnostics / pushServiceName / shouldShowPushReminder', () => {
  it('không lộ endpoint, có tên dịch vụ', () => {
    const t = formatDiagnostics(ok, ctx, diagnosePush(ok, ctx));
    expect(t).toContain('Dịch vụ push: Google (Chrome / Edge / Android)');
    expect(t).not.toContain('/fcm/send');
    expect(pushServiceName('web.push.apple.com')).toBe('Apple (Safari / iPhone)');
    expect(pushServiceName(null)).toBe('—');
  });
  it('lời nhắc Trang chủ', () => {
    expect(shouldShowPushReminder('default', false, true)).toBe(true);
    expect(shouldShowPushReminder('ios-needs-install', false, true)).toBe(true);
    expect(shouldShowPushReminder('granted', false, true)).toBe(false);
    expect(shouldShowPushReminder('denied', false, true)).toBe(false);
    expect(shouldShowPushReminder('default', true, true)).toBe(false);
    expect(shouldShowPushReminder('default', false, false)).toBe(false);
    expect(shouldShowPushReminder('default', false, undefined)).toBe(false);
  });
});
