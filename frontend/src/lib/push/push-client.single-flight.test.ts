import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/api/push.api', () => ({
    pushApi: { register: vi.fn(), unsubscribe: vi.fn() },
}));
import { pushApi } from '@/lib/api/push.api';
import { enablePushOnThisDevice, refreshThisDevice } from './push-client';

/**
 * [AUDIT C-PUSH-4] Nhiều nơi tự "đăng ký / làm mới thiết bị" cùng lúc (usePushDeviceSync sau đăng nhập, trang Cài đặt >
 * Thông báo đẩy lúc mở, tin `azw-push-resubscribe` của Service Worker, bấm "Bật" 2 lần). Trước bản sửa mỗi nơi bắn 1
 * POST /me/push/subscriptions riêng cho CÙNG 1 endpoint -> máy chủ có thể dính trùng khoá UNIQUE và trả lỗi.
 */
const ENDPOINT = 'https://fcm.googleapis.com/fcm/send/abc';
const fakeSub = {
    endpoint: ENDPOINT,
    options: { applicationServerKey: new Uint8Array([1, 2, 3]).buffer },
    toJSON: () => ({
        endpoint: ENDPOINT,
        keys: { p256dh: 'P256', auth: 'AUTH' },
    }),
    unsubscribe: vi.fn(() => Promise.resolve(true)),
};
const reg = {
    pushManager: {
        getSubscription: vi.fn(() => Promise.resolve(fakeSub)),
        subscribe: vi.fn(),
    },
};

const register = pushApi.register as unknown as ReturnType<typeof vi.fn>;

describe('push-client - gộp đăng ký thiết bị đang chạy dở (single-flight)', () => {
    beforeAll(() => {
        Object.defineProperty(window, 'Notification', {
            configurable: true,
            writable: true,
            value: {
                permission: 'granted',
                requestPermission: vi.fn(() => Promise.resolve('granted')),
            },
        });
        Object.defineProperty(navigator, 'serviceWorker', {
            configurable: true,
            value: {
                register: vi.fn(() => Promise.resolve(reg)),
                getRegistration: vi.fn(() => Promise.resolve(reg)),
            },
        });
    });

    afterAll(() => {
        delete (window as { Notification?: unknown }).Notification;
        delete (navigator as { serviceWorker?: unknown }).serviceWorker;
    });

    beforeEach(() => {
        register.mockReset();
    });

    it('2 lần làm mới song song -> chỉ 1 POST, cả 2 nhận cùng kết quả', async () => {
        let release!: (v: unknown) => void;
        register.mockImplementation(() => new Promise((r) => (release = r)));

        const a = refreshThisDevice();
        const b = refreshThisDevice();
        await vi.waitFor(() => expect(register).toHaveBeenCalledTimes(1));
        release({ id: 7 });

        await expect(a).resolves.toEqual({ id: 7 });
        await expect(b).resolves.toEqual({ id: 7 });
        expect(register).toHaveBeenCalledTimes(1);
    });

    it('bấm "Bật" trong lúc trang đang tự làm mới -> vẫn chỉ 1 POST', async () => {
        let release!: (v: unknown) => void;
        register.mockImplementation(() => new Promise((r) => (release = r)));

        const refresh = refreshThisDevice();
        const enable = enablePushOnThisDevice('AQID');
        await vi.waitFor(() => expect(register).toHaveBeenCalledTimes(1));
        // chờ thêm 1 nhịp để nhánh "Bật" chắc chắn đã tới bước đăng ký
        await new Promise((r) => setTimeout(r, 0));
        release({ id: 8 });

        await expect(refresh).resolves.toEqual({ id: 8 });
        await expect(enable).resolves.toEqual({ id: 8 });
        expect(register).toHaveBeenCalledTimes(1);
        expect(register).toHaveBeenCalledWith({
            endpoint: ENDPOINT,
            keys: { p256dh: 'P256', auth: 'AUTH' },
        });
    });

    it('xong rồi (kể cả lỗi) thì lần sau gọi lại bình thường - không giữ kết quả cũ', async () => {
        register.mockRejectedValueOnce(new Error('net')).mockResolvedValueOnce({ id: 9 });

        await expect(refreshThisDevice()).resolves.toBeNull(); // refresh không throw
        await expect(refreshThisDevice()).resolves.toEqual({ id: 9 });
        expect(register).toHaveBeenCalledTimes(2);
    });
});
