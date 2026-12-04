import { describe, expect, it, vi, beforeEach } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { App } from 'antd';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const SAVED = {
  themeMode: 'light',
  primaryColor: null,
  fontFamily: 'default',
  fontSize: null,
  density: 'comfortable',
  sidebarTheme: 'dark',
  sidebarConfig: null,
  customFonts: [],
};
const update = vi.fn(async (p: Record<string, unknown>) => ({ ...SAVED, ...p }));
vi.mock('@/lib/api/user-preferences.api', () => ({
  userPreferencesApi: { get: vi.fn(async () => SAVED), update: (p: Record<string, unknown>) => update(p), reset: vi.fn(), getFontFile: vi.fn() },
}));
vi.mock('@/lib/api/shared-fonts.api', async (orig) => ({
  ...(await orig<typeof import('@/lib/api/shared-fonts.api')>()),
  sharedFontsApi: { list: vi.fn(async () => []), getFile: vi.fn() },
}));
vi.mock('@/lib/stores/auth.store', () => ({
  useAuthStore: (sel: (s: unknown) => unknown) => sel({ user: { id: 1, name: 'Test', role: 'employee' } }),
}));
vi.mock('@/lib/hooks/useMyPermissions', () => ({ useMyPermissions: () => ({ can: () => true }) }));

import SettingsPage from './page';
import { useUiPrefsStore } from '@/lib/stores/ui-prefs.store';

const renderPage = () =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <App>
        <SettingsPage />
      </App>
    </QueryClientProvider>,
  );

describe('Trang Cài đặt: đổi = xem trước, chỉ gửi request khi bấm Lưu', () => {
  beforeEach(() => {
    update.mockClear();
    useUiPrefsStore.getState().reset();
  });

  it('bấm thử nhiều màu / chế độ -> 0 request; giao diện dùng bản nháp; Lưu -> đúng 1 request gộp', async () => {
    renderPage();
    fireEvent.click(screen.getByRole('button', { name: 'Xanh chàm' }));
    fireEvent.click(screen.getByRole('button', { name: 'Xanh ngọc' }));
    fireEvent.click(screen.getByRole('radio', { name: /Tối \(Dark\)/ }));
    expect(update).not.toHaveBeenCalled();
    expect(useUiPrefsStore.getState().preview).toEqual({ primaryColor: '#13c2c2', themeMode: 'dark' });
    expect(useUiPrefsStore.getState().primaryColor).toBeNull(); // giá trị đã lưu chưa đổi
    expect(screen.getByText(/thay đổi - chưa lưu/)).toBeTruthy();

    await act(async () => fireEvent.click(screen.getByRole('button', { name: /Lưu thay đổi/ })));
    expect(update).toHaveBeenCalledTimes(1);
    expect(update).toHaveBeenCalledWith({ primaryColor: '#13c2c2', themeMode: 'dark' });
    expect(useUiPrefsStore.getState().preview).toBeNull();
    expect(useUiPrefsStore.getState().primaryColor).toBe('#13c2c2');
  });

  it('Huỷ -> bỏ nháp, không gửi gì; rời trang (unmount) cũng bỏ nháp', () => {
    const { unmount } = renderPage();
    fireEvent.click(screen.getByRole('button', { name: 'Xanh chàm' }));
    fireEvent.click(screen.getByRole('button', { name: 'Huỷ' }));
    expect(useUiPrefsStore.getState().preview).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Xanh chàm' }));
    unmount();
    expect(useUiPrefsStore.getState().preview).toBeNull();
    expect(update).not.toHaveBeenCalled();
  });
});
