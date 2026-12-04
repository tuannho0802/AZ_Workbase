import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/api/push.api', () => ({ pushApi: { register: vi.fn(), unsubscribe: vi.fn() } }));
import { enablePushOnThisDevice, PushPermissionError, requestPermissionInGesture } from './push-client';

const setNotification = (permission: NotificationPermission, requestPermission: unknown) => {
  Object.defineProperty(window, 'Notification', { configurable: true, writable: true, value: { permission, requestPermission } });
};

describe('push-client (Safari: hỏi quyền ngay trong cú bấm)', () => {
  afterEach(() => {
    delete (window as { Notification?: unknown }).Notification;
  });

  it('requestPermission được gọi ĐỒNG BỘ khi bấm (trước mọi await)', () => {
    const req = vi.fn(() => Promise.resolve('granted'));
    setNotification('default', req);
    void enablePushOnThisDevice('AQID').catch(() => undefined);
    expect(req).toHaveBeenCalledTimes(1);
  });

  it('kiểu callback của Safari cũ', async () => {
    setNotification('default', (cb: (p: string) => void) => {
      cb('granted');
      return undefined;
    });
    await expect(requestPermissionInGesture()).resolves.toBe('granted');
  });

  it('đã quyết định rồi -> không hỏi lại; từ chối -> PushPermissionError', async () => {
    const req = vi.fn();
    setNotification('denied', req);
    await expect(requestPermissionInGesture()).resolves.toBe('denied');
    await expect(enablePushOnThisDevice('AQID')).rejects.toBeInstanceOf(PushPermissionError);
    expect(req).not.toHaveBeenCalled();
  });

  it('không có Notification -> denied', async () => {
    await expect(requestPermissionInGesture()).resolves.toBe('denied');
  });
});
