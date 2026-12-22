import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup, act } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { App } from 'antd';
import { VIEWPORTS, resetViewport, setViewport } from '@/test-utils/viewport';

// Rà soát A4: thao tác nhanh/mâu thuẫn ở trang Nhân viên (bấm đúp Lưu, phản hồi về sai thứ tự, quyền nút trên mobile).
const h = vi.hoisted(() => ({
  perms: new Set<string>(['users.view', 'users.manage']),
  me: { id: 1, name: 'Admin', role: 'admin', isRootAdmin: false } as Record<string, unknown>,
}));

vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn() }) }));
vi.mock('@/lib/stores/auth.store', () => ({
  useAuthStore: Object.assign(() => ({ user: h.me }), { getState: () => ({ user: h.me }) }),
}));
vi.mock('@/lib/api/users.api', () => ({
  usersApi: {
    getUsers: vi.fn(),
    updateUser: vi.fn(),
    createUser: vi.fn(),
    resetPassword: vi.fn(),
    unlockLogin: vi.fn(),
    softDeleteUser: vi.fn(),
  },
}));
vi.mock('@/lib/hooks/useMyPermissions', () => ({
  useMyPermissions: () => ({
    can: (k: string) => h.perms.has(k),
    scope: (k: string) => (h.perms.has(k) ? 'all' : null),
    isLoading: false,
  }),
}));
vi.mock('@/lib/hooks/useDepartments', () => ({ useDepartments: () => ({ departments: [] }) }));
vi.mock('@/lib/hooks/usePositions', () => ({ usePositions: () => ({ positions: [] }) }));
vi.mock('@/lib/hooks/useUsers', () => ({ useUsersList: () => ({ users: [] }), invalidateUserLists: vi.fn() }));
vi.mock('@/lib/hooks/useRoleColorMap', () => ({
  useRoleColorMap: () => ({ getRoleColor: () => 'blue' }),
  useRoleColors: () => ({
    roleColors: [
      { code: 'admin', name: 'Admin', color: 'red' },
      { code: 'employee', name: 'Nhân viên', color: 'blue' },
    ],
    isLoading: false,
  }),
}));
vi.mock('./PendingApprovalsTab', () => ({ PendingApprovalsTab: () => null }));
vi.mock('./TrashTab', () => ({ TrashTab: () => null }));
vi.mock('./LoginIpBlocksTab', () => ({ LoginIpBlocksTab: () => null }));
vi.mock('@/components/sessions/UserSessionsModal', () => ({ UserSessionsModal: () => null }));
vi.mock('@/components/security/UserLoginIpCell', () => ({ UserLoginIpCell: () => null }));

import UsersPage from './page';
import { usersApi } from '@/lib/api/users.api';

const api = usersApi as unknown as Record<string, ReturnType<typeof vi.fn>>;

const staff = { id: 2, name: 'Nhân Viên A', email: 'a@az.com', role: 'employee', isActive: true, approvalStatus: 'approved' };
const self = { id: 1, name: 'Admin', email: 'admin@az.com', role: 'admin', isActive: true, approvalStatus: 'approved' };

function deferred<T>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => { resolve = r; });
  return { promise, resolve };
}

const renderPage = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <App>
        <UsersPage />
      </App>
    </QueryClientProvider>,
  );

/** Nút có chữ đúng `label` (getByRole chậm với DOM antd lớn -> tra bằng text). */
const buttonsByText = (label: string) =>
  screen.queryAllByText(label, { selector: 'button span' }).map((el) => el.closest('button') as HTMLButtonElement);

const okButtonOf = (dialogTitle: string) => {
  const dialog = screen.getByText(dialogTitle).closest('.ant-modal') as HTMLElement;
  return dialog.querySelector('.ant-modal-footer .ant-btn-primary') as HTMLButtonElement;
};

beforeEach(() => {
  vi.clearAllMocks();
  h.perms = new Set(['users.view', 'users.manage']);
  h.me = { id: 1, name: 'Admin', role: 'admin', isRootAdmin: false };
  api.getUsers.mockResolvedValue({ data: [staff, self], total: 2 });
});
afterEach(() => {
  cleanup();
  resetViewport();
});

describe('UsersPage - thao tác nhanh / mâu thuẫn', () => {
  it('bấm "OK" 2 lần nhanh ở Modal Sửa chỉ gửi 1 request cập nhật', async () => {
    let finish!: () => void;
    api.updateUser.mockImplementation(() => new Promise<void>((r) => { finish = r; }));
    renderPage();
    await screen.findByText('Nhân Viên A');
    fireEvent.click(buttonsByText('Sửa')[0]);
    await screen.findByText('Sửa thông tin nhân viên');
    const ok = okButtonOf('Sửa thông tin nhân viên');
    fireEvent.click(ok);
    fireEvent.click(ok);
    await waitFor(() => expect(api.updateUser).toHaveBeenCalledTimes(1));
    // Lần bấm thứ 2 (khi lần 1 còn đang chờ) cũng không được gửi thêm.
    fireEvent.click(ok);
    await new Promise((r) => setTimeout(r, 50));
    expect(api.updateUser).toHaveBeenCalledTimes(1);
    await act(async () => finish());
  });

  it('bấm "OK" 2 lần ở Modal Reset Pass chỉ gửi 1 request đặt lại mật khẩu', async () => {
    let finish!: () => void;
    api.resetPassword.mockImplementation(() => new Promise<void>((r) => { finish = r; }));
    renderPage();
    await screen.findByText('Nhân Viên A');
    fireEvent.click(buttonsByText('Reset Pass')[0]);
    await screen.findByText(/Đặt lại mật khẩu cho: Nhân Viên A/);
    fireEvent.change(screen.getByPlaceholderText('Nhập ít nhất 8 ký tự...'), { target: { value: 'Abcdef@12345' } });
    const ok = okButtonOf('Đặt lại mật khẩu cho: Nhân Viên A');
    fireEvent.click(ok);
    fireEvent.click(ok);
    await waitFor(() => expect(api.resetPassword).toHaveBeenCalledTimes(1));
    fireEvent.click(ok);
    await new Promise((r) => setTimeout(r, 50));
    expect(api.resetPassword).toHaveBeenCalledTimes(1);
    await act(async () => finish());
  });

  it('kết quả tìm kiếm CŨ về sau không đè lên kết quả MỚI', async () => {
    const first = deferred<{ data: unknown[]; total: number }>();
    const second = deferred<{ data: unknown[]; total: number }>();
    api.getUsers.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    renderPage();
    await waitFor(() => expect(api.getUsers).toHaveBeenCalledTimes(1));
    fireEvent.change(screen.getByPlaceholderText('Tìm theo tên, email, mã NV...'), { target: { value: 'moi' } });
    await waitFor(() => expect(api.getUsers).toHaveBeenCalledTimes(2), { timeout: 3000 });
    expect(api.getUsers.mock.calls[1][0]).toMatchObject({ search: 'moi' });
    await act(async () => second.resolve({ data: [{ ...staff, id: 9, name: 'Kết quả MỚI' }], total: 1 }));
    await screen.findByText('Kết quả MỚI');
    await act(async () => first.resolve({ data: [{ ...staff, id: 8, name: 'Kết quả CŨ' }], total: 1 }));
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByText('Kết quả CŨ')).toBeNull();
    expect(screen.getByText('Kết quả MỚI')).toBeInTheDocument();
  });

  it('mobile: chỉ có users.view (không users.manage) -> không thấy nút Sửa / Reset Pass', async () => {
    h.perms = new Set(['users.view']);
    setViewport(VIEWPORTS.phone);
    renderPage();
    await screen.findByText('Nhân Viên A');
    expect(buttonsByText('Sửa')).toHaveLength(0);
    expect(buttonsByText('Reset Pass')).toHaveLength(0);
  });

  it('mobile: có users.manage -> vẫn thấy nút Sửa / Reset Pass', async () => {
    setViewport(VIEWPORTS.phone);
    renderPage();
    await screen.findByText('Nhân Viên A');
    expect(buttonsByText('Sửa').length).toBeGreaterThan(0);
    expect(buttonsByText('Reset Pass').length).toBeGreaterThan(0);
  });

  it('sửa CHÍNH MÌNH: ô Vai trò bị khoá (BE chặn tự đổi role)', async () => {
    renderPage();
    await screen.findByText('Nhân Viên A');
    // dòng thứ 2 là chính mình (id=1)
    fireEvent.click(buttonsByText('Sửa')[1]);
    await screen.findByText('Sửa thông tin nhân viên');
    const dialog = screen.getByText('Sửa thông tin nhân viên').closest('.ant-modal') as HTMLElement;
    const roleSelect = dialog.querySelectorAll('.ant-select')[0];
    expect(roleSelect.className).toContain('ant-select-disabled');
  });
});
