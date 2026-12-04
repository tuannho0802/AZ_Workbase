import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { App } from 'antd';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { PushReminderBanner } from './PushReminderBanner';

const push = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }));
const api = vi.hoisted(() => ({ getConfig: vi.fn() }));
vi.mock('@/lib/api/push.api', async (orig) => ({ ...(await orig<typeof import('@/lib/api/push.api')>()), pushApi: api }));
const envState = vi.hoisted(() => ({ value: 'default' as string }));
vi.mock('@/lib/push/push-support', async (orig) => ({
  ...(await orig<typeof import('@/lib/push/push-support')>()),
  readPushEnv: () => ({}),
  detectPushEnv: () => envState.value,
}));

const renderIt = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <App>
        <PushReminderBanner userId={7} />
      </App>
    </QueryClientProvider>,
  );

describe('PushReminderBanner (Trang chủ)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    envState.value = 'default';
    api.getConfig.mockResolvedValue({ available: true });
  });

  it('chưa hỏi quyền -> hiện, bấm "Bật ngay" mở Cài đặt (không tự xin quyền)', async () => {
    renderIt();
    fireEvent.click(await screen.findByRole('button', { name: 'Bật ngay' }));
    expect(push).toHaveBeenCalledWith('/cai-dat?tab=push');
  });

  it('tắt nhắc -> nhớ theo người, không gọi API lần sau', async () => {
    const { unmount } = renderIt();
    fireEvent.click(await screen.findByRole('button', { name: 'Tắt lời nhắc' }));
    expect(localStorage.getItem('azw-push-reminder-dismissed:7')).toBe('1');
    unmount();
    api.getConfig.mockClear();
    renderIt();
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByText(/Bật thông báo để không bỏ lỡ/)).toBeNull();
    expect(api.getConfig).not.toHaveBeenCalled();
  });

  it('đã cho phép / máy chủ chưa bật -> không hiện; đã cho phép thì không gọi API', async () => {
    envState.value = 'granted';
    const a = renderIt();
    await new Promise((r) => setTimeout(r, 20));
    expect(api.getConfig).not.toHaveBeenCalled();
    a.unmount();
    envState.value = 'default';
    api.getConfig.mockResolvedValue({ available: false });
    renderIt();
    await waitFor(() => expect(api.getConfig).toHaveBeenCalled());
    expect(screen.queryByText(/Bật thông báo để không bỏ lỡ/)).toBeNull();
  });

  it('iPhone chưa cài -> nút "Xem hướng dẫn"', async () => {
    envState.value = 'ios-needs-install';
    renderIt();
    expect(await screen.findByRole('button', { name: 'Xem hướng dẫn' })).toBeTruthy();
  });
});
