import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup, act } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { App } from 'antd';

// Rà soát A4: bấm nhanh 2 nhân viên ở "Quản lý Profile" -> hồ sơ người trước về sau không được đè lên người đang chọn.
const h = vi.hoisted(() => ({ me: { id: 1, name: 'Admin', role: 'admin' } }));

vi.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams('') }));
vi.mock('next/link', () => ({ default: ({ children }: { children: React.ReactNode }) => <>{children}</> }));
vi.mock('@/lib/stores/auth.store', () => ({
  useAuthStore: Object.assign(() => ({ user: h.me }), { getState: () => ({ user: h.me }) }),
}));
vi.mock('@/lib/api/users.api', () => ({
  usersApi: { getUsers: vi.fn(), getUserDetail: vi.fn(), softDeleteUser: vi.fn() },
}));
vi.mock('@/lib/hooks/useMe', () => ({
  fetchMeCached: vi.fn(async () => ({ id: 1, name: 'Admin', email: 'admin@az.com', role: 'admin' })),
  ME_MAX_AGE_MS: 1,
}));
vi.mock('@/lib/hooks/useMyPermissions', () => ({
  useMyPermissions: () => ({ can: (k: string) => k === 'users.view' || k === 'users.delete', isLoading: false }),
}));
vi.mock('@/lib/hooks/useLinkGroups', () => ({
  useManagedByMe: () => ({ groups: [], isLoading: false, refetch: vi.fn() }),
  useAllLinkGroups: () => ({ groups: [], isLoading: false }),
}));
vi.mock('@/lib/hooks/useUsers', () => ({ invalidateUserLists: vi.fn() }));
vi.mock('@/lib/hooks/useRoleColorMap', () => ({
  useRoleColorMap: () => ({ getRoleColor: () => 'blue' }),
  useRoleColors: () => ({ roleColors: [], isLoading: false }),
}));
vi.mock('@/components/common/AvatarUpload', () => ({ AvatarUpload: () => null }));
vi.mock('@/components/sessions/MySessionsSection', () => ({ MySessionsSection: () => null }));
vi.mock('@/components/sessions/UserSessionsSection', () => ({ UserSessionsSection: () => null }));

import ProfilePage from './page';
import { usersApi } from '@/lib/api/users.api';

const api = usersApi as unknown as Record<string, ReturnType<typeof vi.fn>>;

function deferred<T>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => { resolve = r; });
  return { promise, resolve };
}

const detailOf = (id: number, name: string) => ({
  id, name, email: `${name.replace(/\s/g, '').toLowerCase()}@az.com`, role: 'employee', isActive: true, createdAt: '2026-01-01',
});

const portalName = () => document.querySelector('h4')?.textContent;

beforeEach(() => {
  vi.clearAllMocks();
  api.getUsers.mockResolvedValue({
    data: [
      { id: 2, name: 'Nhân Viên A', email: 'a@az.com', role: 'employee' },
      { id: 3, name: 'Nhân Viên B', email: 'b@az.com', role: 'employee' },
    ],
    total: 2,
  });
});
afterEach(() => cleanup());

describe('ProfilePage - đổi nhanh nhân viên đang xem', () => {
  it('hồ sơ A về SAU hồ sơ B -> khung chi tiết vẫn là B (đang chọn)', async () => {
    const a = deferred<ReturnType<typeof detailOf>>();
    const b = deferred<ReturnType<typeof detailOf>>();
    api.getUserDetail.mockImplementation((id: number) => (id === 2 ? a.promise : b.promise));
    render(
      <QueryClientProvider client={new QueryClient()}>
        <App>
          <ProfilePage />
        </App>
      </QueryClientProvider>,
    );
    await screen.findByText('Nhân Viên A');
    await waitFor(() => expect(portalName()).toBe('Admin')); // mặc định chọn chính mình
    fireEvent.click(screen.getByText('Nhân Viên A'));
    fireEvent.click(screen.getByText('Nhân Viên B'));
    await waitFor(() => expect(api.getUserDetail).toHaveBeenCalledTimes(2));
    await act(async () => b.resolve(detailOf(3, 'Nhân Viên B')));
    await waitFor(() => expect(portalName()).toBe('Nhân Viên B'));
    await act(async () => a.resolve(detailOf(2, 'Nhân Viên A')));
    await new Promise((r) => setTimeout(r, 50));
    expect(portalName()).toBe('Nhân Viên B');
  });
});
