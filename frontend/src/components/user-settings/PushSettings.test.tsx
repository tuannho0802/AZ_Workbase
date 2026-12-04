import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { App } from 'antd';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { PushSettings } from './PushSettings';
import type { PushConfig } from '@/lib/api/push.api';

const api = vi.hoisted(() => ({
  getConfig: vi.fn(),
  updateSettings: vi.fn(),
  update: vi.fn(),
  remove: vi.fn(),
  test: vi.fn(),
}));
vi.mock('@/lib/api/push.api', async (orig) => ({ ...(await orig<typeof import('@/lib/api/push.api')>()), pushApi: api }));

const client = vi.hoisted(() => ({
  collectPushDiagnostics: vi.fn(),
  enablePushOnThisDevice: vi.fn(),
  disablePushOnThisDevice: vi.fn(),
  refreshThisDevice: vi.fn(),
}));
const envState = vi.hoisted(() => ({ value: 'default' as string }));
vi.mock('@/lib/push/push-client', async (orig) => ({ ...(await orig<typeof import('@/lib/push/push-client')>()), ...client }));
vi.mock('@/lib/push/push-support', async (orig) => ({
  ...(await orig<typeof import('@/lib/push/push-support')>()),
  readPushEnv: () => ({ userAgent: 'Mozilla/5.0 (Windows NT 10.0) Chrome/124', maxTouchPoints: 0, standalone: false, hasServiceWorker: true, hasPushManager: true, hasNotification: true, permission: 'default' }),
  detectPushEnv: () => envState.value,
}));

const DEV = { id: 3, deviceLabel: 'Chrome · Windows', platform: 'windows', isActive: true, createdAt: '2026-12-01T00:00:00Z', lastSeenAt: '2026-12-04T01:00:00Z', lastSuccessAt: null };
const SETTINGS = {
  enabled: true,
  contentMode: 'detailed' as const,
  disabledKeys: [] as string[],
  quietEnabled: false,
  quietStart: '22:00',
  quietEnd: '07:00',
  quietDays: [] as number[],
  quietAllowManual: false,
  timezone: 'Asia/Ho_Chi_Minh',
  catchupMode: 'summary' as const,
  quietUntil: null,
};
const MODULES: PushConfig['modules'] = [
  {
    key: 'task',
    label: 'Công việc định kỳ',
    groups: [
      { label: 'Trạng thái', keys: [{ key: 'task.status_changed', label: 'Đổi trạng thái' }] },
      {
        label: 'Checklist',
        keys: [
          { key: 'task.checklist.added', label: 'Thêm mục checklist' },
          { key: 'task.checklist.checked', label: 'Tick mục checklist' },
        ],
      },
    ],
  },
  { key: 'manual', label: 'Thông báo từ quản lý', warnOff: 'Bạn có thể bỏ lỡ thông báo quan trọng', groups: [{ label: 'Thông báo', keys: [{ key: 'manual.broadcast', label: 'Thông báo quản lý' }] }] },
];
const cfg = (o: Partial<PushConfig> = {}): PushConfig => ({ available: true, vapidPublicKey: 'PUB', settings: SETTINGS, devices: [], modules: MODULES, ...o });

function renderIt() {
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <App>
        <PushSettings />
      </App>
    </QueryClientProvider>,
  );
}

describe('Cài đặt > Thông báo đẩy', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    envState.value = 'default';
    client.refreshThisDevice.mockResolvedValue(null);
  });

  it('máy chủ chưa cấu hình VAPID -> chỉ báo, không có nút bật', async () => {
    api.getConfig.mockResolvedValue(cfg({ available: false, vapidPublicKey: null }));
    renderIt();
    expect(await screen.findByText('Thông báo đẩy chưa được bật trên máy chủ')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Bật thông báo/ })).toBeNull();
  });

  it('chưa bật: bấm "Bật thông báo trên thiết bị này" -> đăng ký với khoá VAPID', async () => {
    api.getConfig.mockResolvedValue(cfg());
    client.enablePushOnThisDevice.mockResolvedValue(DEV);
    renderIt();
    fireEvent.click(await screen.findByRole('button', { name: /Bật thông báo trên thiết bị này/ }));
    await waitFor(() => expect(client.enablePushOnThisDevice).toHaveBeenCalledWith('PUB'));
    expect(await screen.findByText('Đã bật thông báo trên thiết bị này')).toBeTruthy();
  });

  it('iPhone chưa cài -> hướng dẫn Thêm vào MH chính', async () => {
    envState.value = 'ios-needs-install';
    api.getConfig.mockResolvedValue(cfg());
    renderIt();
    expect(await screen.findByText(/cần thêm Workbase vào Màn hình chính/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Bật thông báo/ })).toBeNull();
  });

  it('đã chặn -> hướng dẫn mở lại quyền', async () => {
    envState.value = 'denied';
    api.getConfig.mockResolvedValue(cfg());
    renderIt();
    expect(await screen.findByText(/Bạn đã chặn thông báo/)).toBeTruthy();
    expect(screen.getByText(/ổ khoá/)).toBeTruthy();
  });

  it('thiết bị này đã bật: gắn nhãn, gửi thử, danh sách thiết bị', async () => {
    envState.value = 'granted';
    client.refreshThisDevice.mockResolvedValue(DEV);
    api.getConfig.mockResolvedValue(cfg({ devices: [DEV, { ...DEV, id: 4, deviceLabel: 'iPhone · Web app', platform: 'ios' }] }));
    api.test.mockResolvedValue({ sent: 1, failed: 0 });
    renderIt();
    expect(await screen.findByText('Đang bật trên thiết bị này')).toBeTruthy();
    expect(screen.getByText('Thiết bị đã bật (2/10)')).toBeTruthy();
    expect(screen.getAllByText('Thiết bị này')).toHaveLength(2); // tiêu đề thẻ + nhãn trong danh sách
    fireEvent.click(screen.getByRole('button', { name: /Gửi thử$/ }));
    await waitFor(() => expect(api.test).toHaveBeenCalledWith(3));
  });

  it('công tắc tổng + bật/tắt riêng 1 thiết bị', async () => {
    api.getConfig.mockResolvedValue(cfg({ devices: [DEV] }));
    api.updateSettings.mockResolvedValue({ ...SETTINGS, enabled: false });
    api.update.mockResolvedValue({ ...DEV, isActive: false });
    renderIt();
    fireEvent.click(await screen.findByRole('switch', { name: 'Nhận thông báo đẩy' }));
    await waitFor(() => expect(api.updateSettings).toHaveBeenCalledWith({ enabled: false }, expect.anything()));
    fireEvent.click(screen.getByRole('switch', { name: `Bật/tắt ${DEV.deviceLabel}` }));
    await waitFor(() => expect(api.update).toHaveBeenCalledWith(3, { isActive: false }));
  });

  it('Loại thông báo: bật/tắt chỉ đổi bản nháp; bấm Lưu mới gửi đúng phần thay đổi', async () => {
    api.getConfig.mockResolvedValue(cfg());
    api.updateSettings.mockImplementation(async (p) => ({ ...SETTINGS, ...p }));
    renderIt();
    fireEvent.click(await screen.findByText('Công việc định kỳ'));
    fireEvent.click(await screen.findByRole('switch', { name: 'Tick mục checklist' }));
    fireEvent.click(screen.getByRole('switch', { name: 'Thông báo Thông báo từ quản lý' }));
    expect(api.updateSettings).not.toHaveBeenCalled();
    expect(screen.getByText(/thay đổi chưa lưu/).textContent).toContain('1');
    fireEvent.click(screen.getByRole('button', { name: /Lưu/ }));
    await waitFor(() =>
      expect(api.updateSettings).toHaveBeenCalledWith({ disabledKeys: ['task.checklist.checked', 'module:manual'] }),
    );
    expect(await screen.findByText('Đã lưu cài đặt thông báo đẩy')).toBeTruthy();
  });

  it('Huỷ bản nháp -> về như đã lưu; bật lại về như cũ -> không còn thay đổi', async () => {
    api.getConfig.mockResolvedValue(cfg());
    renderIt();
    const sw = await screen.findByRole('switch', { name: 'Thông báo Công việc định kỳ' });
    fireEvent.click(sw);
    expect(screen.getByText(/thay đổi chưa lưu/)).toBeTruthy();
    fireEvent.click(sw);
    expect(screen.queryByText(/thay đổi chưa lưu/)).toBeNull();
    fireEvent.click(sw);
    fireEvent.click(screen.getByRole('button', { name: 'Huỷ' }));
    expect(screen.queryByText(/thay đổi chưa lưu/)).toBeNull();
    expect((screen.getByRole('switch', { name: 'Thông báo Công việc định kỳ' }) as HTMLButtonElement).getAttribute('aria-checked')).toBe('true');
  });

  it('Giờ yên lặng: bật + chọn gửi bù -> lưu; đang yên lặng -> hiện đến mấy giờ', async () => {
    api.getConfig.mockResolvedValue(cfg({ settings: { ...SETTINGS, quietEnabled: true, quietUntil: '2026-12-05T00:00:00.000Z' } }));
    api.updateSettings.mockImplementation(async (p) => ({ ...SETTINGS, quietEnabled: true, ...p }));
    renderIt();
    expect(await screen.findByText(/Đang trong giờ yên lặng/)).toBeTruthy();
    fireEvent.click(screen.getByLabelText('Từng thông báo (tối đa 10)'));
    fireEvent.click(screen.getByRole('switch', { name: 'Vẫn đẩy thông báo từ quản lý' }));
    fireEvent.click(screen.getByLabelText('T2'));
    fireEvent.click(screen.getByRole('button', { name: /Lưu/ }));
    await waitFor(() => expect(api.updateSettings).toHaveBeenCalledWith({ catchupMode: 'each', quietAllowManual: true, quietDays: [1] }));
  });

  it('Nội dung màn hình khoá: chọn Tóm gọn -> xem trước 2 kiểu, Lưu gửi contentMode', async () => {
    api.getConfig.mockResolvedValue(cfg());
    api.updateSettings.mockImplementation(async (p) => ({ ...SETTINGS, ...p }));
    renderIt();
    expect(await screen.findByLabelText('Xem trước kiểu Chi tiết')).toBeTruthy();
    expect(screen.getByLabelText('Xem trước kiểu Tóm gọn').textContent).toContain('bạn có 1 thông báo mới');
    fireEvent.click(screen.getByRole('radio', { name: /Tóm gọn/ }));
    expect(screen.getByRole('radio', { name: /Tóm gọn/ }).getAttribute('aria-checked')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: /Lưu/ }));
    await waitFor(() => expect(api.updateSettings).toHaveBeenCalledWith({ contentMode: 'compact' }));
  });

  it('Kiểm tra thiết bị: chạy chẩn đoán và hiện gợi ý', async () => {
    api.getConfig.mockResolvedValue(cfg());
    client.collectPushDiagnostics.mockResolvedValue({
      userAgent: 'Chrome',
      standalone: false,
      permission: 'granted',
      serviceWorker: 'none',
      subscribed: false,
      pushHost: null,
      vapidMatches: null,
      badgeApi: false,
    });
    renderIt();
    fireEvent.click(await screen.findByRole('button', { name: /Kiểm tra thiết bị này/ }));
    expect(await screen.findByText(/Service Worker\) chưa chạy/)).toBeTruthy();
    expect(screen.getByText(/chưa đăng ký - bấm/)).toBeTruthy();
    expect(client.collectPushDiagnostics).toHaveBeenCalledWith('PUB');
  });
});
