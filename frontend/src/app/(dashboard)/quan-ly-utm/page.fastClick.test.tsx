import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { App } from 'antd';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

/**
 * B6-07 - Quản lý UTM, tab "UTM của tôi": xác nhận Khoá UTM A (mạng chậm) rồi ngay lập tức xác nhận Khoá UTM B.
 * Trước đây: 2 request chạy song song, nút A hết loading (vì loading chỉ bám `variables` của lần mutate cuối) và
 * react-query v5 bỏ onSuccess/onError của A -> mất toast/báo lỗi của A; bấm lại A = request trùng.
 */

const router = { replace: vi.fn(), push: vi.fn() };
vi.mock('next/navigation', () => ({ useRouter: () => router }));
vi.mock('next/dynamic', () => ({ default: () => () => null }));
const perms = new Set(['utms.my_managed', 'customers.view']);
vi.mock('@/lib/hooks/useMyPermissions', () => ({
  useMyPermissions: () => ({ can: (k: string) => perms.has(k), scope: () => null, isLoading: false }),
}));
vi.mock('@/lib/hooks/useRoleColorMap', () => ({
  useRoleColorMap: () => ({ getRoleColor: () => '#999' }),
  useRoleColors: () => ({ roleColors: [] }),
}));

const caps = { canEditMeta: true, canEditIdentity: true, canDelete: true };
const mk = (id: number, name: string, createdAt: string) => ({
  id, name, description: null, color: '#1677ff', visibility: 'shared', isActive: true, lockedAt: null, sortOrder: 0,
  primaryManager: null, secondaryManagers: [], myRole: 'primary', capabilities: caps,
  createdAt, updatedAt: createdAt,
});
// Sắp xếp mặc định "Mới nhất" -> UTM_A (mới hơn) ở dòng đầu.
const utms = [mk(1, 'UTM_A', '2026-12-02T00:00:00Z'), mk(2, 'UTM_B', '2026-12-01T00:00:00Z')];
const deactivate = vi.fn();
const remove = vi.fn();
vi.mock('@/lib/api/utms.api', () => ({
  utmsApi: {
    getManagedByMe: vi.fn(async () => utms),
    getScoped: vi.fn(async () => utms),
    getCustomerCounts: vi.fn(async () => ({})),
    getDuplicates: vi.fn(async () => []),
    deactivate: (...a: unknown[]) => deactivate(...a),
    activate: vi.fn(),
    remove: (...a: unknown[]) => remove(...a),
  },
}));

import QuanLyUtmPage from './page';

const settle = () => act(() => new Promise((r) => setTimeout(r, 30)));
const buttonsByText = (text: string) =>
  screen.queryAllByText(text).map((el) => el.closest('button') as HTMLButtonElement).filter(Boolean);
/** Nút xác nhận của popconfirm ĐANG MỞ (popup đang đóng có pointer-events: none ở trình duyệt thật). */
const confirmOpenPopconfirm = (okText: string) =>
  buttonsByText(okText)
    .filter((b) => !b.disabled && b.closest('.ant-popconfirm') && !b.closest('[class*="-leave"]'))
    .forEach((b) => fireEvent.click(b));
/** Nút "Khoá" trên dòng của UTM (không tính nút trong popconfirm). */
const rowLockButtons = () => buttonsByText('Khoá').filter((b) => !b.closest('.ant-popconfirm'));

const renderPage = () => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <App>
        <QuanLyUtmPage />
      </App>
    </QueryClientProvider>,
  );
};

beforeEach(() => {
  deactivate.mockReset();
  remove.mockReset();
});

describe('Quản lý UTM - thao tác nhanh trên nhiều dòng', () => {
  it('Khoá UTM A (đang chờ) rồi Khoá UTM B -> chỉ 1 request; nút B bị khoá, nút A vẫn loading', async () => {
    deactivate.mockReturnValue(new Promise(() => {}));
    renderPage();
    await screen.findAllByText('UTM_A');
    fireEvent.click(rowLockButtons()[0]);
    await settle();
    confirmOpenPopconfirm('Khoá');
    await settle();
    expect(deactivate).toHaveBeenCalledTimes(1);

    fireEvent.click(rowLockButtons()[1]);
    await settle();
    confirmOpenPopconfirm('Khoá');
    await settle();
    expect(deactivate).toHaveBeenCalledTimes(1);
    expect(deactivate).toHaveBeenCalledWith(1);
    expect(rowLockButtons()[1].disabled).toBe(true);
    expect(rowLockButtons()[0].className).toContain('ant-btn-loading');
  });
});
