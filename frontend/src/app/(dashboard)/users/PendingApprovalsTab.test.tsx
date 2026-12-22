import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { App } from 'antd';

// Rà soát A4: tab "Chờ duyệt đăng ký" - lý do từ chối gõ dở cho A rò sang lần từ chối B.
vi.mock('@/lib/api/users.api', () => ({
  usersApi: { getPendingApprovals: vi.fn(), approveUser: vi.fn(), rejectUser: vi.fn() },
}));
vi.mock('@/lib/stores/auth.store', () => {
  const state = { user: { id: 1, role: 'admin' } };
  return { useAuthStore: Object.assign(() => state, { getState: () => state }) };
});
vi.mock('@/lib/hooks/useDepartments', () => ({ useDepartments: () => ({ departments: [] }) }));
vi.mock('@/lib/hooks/usePositions', () => ({ usePositions: () => ({ positions: [] }) }));
vi.mock('@/lib/hooks/useRoleColorMap', () => ({
  useRoleColors: () => ({ roleColors: [{ code: 'employee', name: 'Nhân viên', color: 'blue' }] }),
}));
vi.mock('@/components/security/UserLoginIpCell', () => ({ UserLoginIpCell: () => null }));

import { PendingApprovalsTab } from './PendingApprovalsTab';
import { usersApi } from '@/lib/api/users.api';

const api = usersApi as unknown as Record<string, ReturnType<typeof vi.fn>>;

const pending = [
  { id: 11, name: 'Ứng Viên A', email: 'a@x.com', role: 'employee', createdAt: '2026-12-01T00:00:00Z' },
  { id: 12, name: 'Ứng Viên B', email: 'b@x.com', role: 'employee', createdAt: '2026-12-02T00:00:00Z' },
];

const renderTab = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <App>
        <PendingApprovalsTab />
      </App>
    </QueryClientProvider>,
  );

const buttonsByText = (label: string) =>
  screen.queryAllByText(label, { selector: 'button span' }).map((el) => el.closest('button') as HTMLButtonElement);
const dialogOf = (title: string) => screen.getByText(title).closest('.ant-modal') as HTMLElement;

beforeEach(() => {
  vi.clearAllMocks();
  api.getPendingApprovals.mockResolvedValue(pending);
});
afterEach(() => cleanup());

describe('PendingApprovalsTab', () => {
  it('gõ lý do từ chối A rồi Huỷ, mở Từ chối cho B -> ô lý do trống', async () => {
    renderTab();
    await screen.findByText('Ứng Viên A');
    fireEvent.click(buttonsByText('Từ chối')[0]);
    await screen.findByText('Từ chối tài khoản: Ứng Viên A');
    const dialog = dialogOf('Từ chối tài khoản: Ứng Viên A');
    const textarea = () => dialog.querySelector('textarea') as HTMLTextAreaElement;
    fireEvent.change(textarea(), { target: { value: 'Lý do riêng của A' } });
    expect(textarea().value).toBe('Lý do riêng của A');
    // Nút Huỷ = nút không phải primary ở footer
    fireEvent.click(dialog.querySelector('.ant-modal-footer .ant-btn:not(.ant-btn-primary)') as HTMLButtonElement);
    fireEvent.click(buttonsByText('Từ chối')[1]);
    await screen.findByText('Từ chối tài khoản: Ứng Viên B');
    expect(textarea().value).toBe('');
  });
});
