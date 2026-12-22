import { describe, expect, it, vi, beforeEach } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { App } from 'antd';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const getTrash = vi.fn();
const restoreCustomer = vi.fn();
const hardDeleteCustomer = vi.fn();
vi.mock('@/lib/api/customers.api', () => ({
  customersApi: {
    getTrash: (...a: unknown[]) => getTrash(...a),
    restoreCustomer: (...a: unknown[]) => restoreCustomer(...a),
    hardDeleteCustomer: (...a: unknown[]) => hardDeleteCustomer(...a),
  },
}));
// user phải là object ỔN ĐỊNH giữa các lần render (như store zustand thật) - fetchTrash phụ thuộc `user`.
const authState = { user: { id: 1, role: 'admin' } };
vi.mock('@/lib/stores/auth.store', () => ({ useAuthStore: () => authState }));
vi.mock('@/lib/hooks/useMyPermissions', () => ({
  useMyPermissions: () => ({ can: () => true, isLoading: false }),
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn() }) }));
vi.mock('@/lib/hooks/useUsers', () => ({ fetchUsersForSelect: () => Promise.resolve([]) }));
vi.mock('@/lib/hooks/useMediaSources', () => ({ useMediaSources: () => ({ sources: [] }) }));
vi.mock('@/lib/hooks/useRoleColorMap', () => ({
  useRoleColorMap: () => ({ getRoleColor: () => 'blue' }),
  useRoleColors: () => ({ roleColors: [] }),
}));
vi.mock('@/components/customers/SourceTag', () => ({ SourceTag: () => null }));
vi.mock('@/app/(dashboard)/attendance-device/UserMiniCard', () => ({ UserMiniCard: () => null }));

import TrashCanPage from './page';

type Deferred<T> = { promise: Promise<T>; resolve: (v: T) => void };
const deferred = <T,>(): Deferred<T> => {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => { resolve = r; });
  return { promise, resolve };
};

const row = (id: number, name: string) => ({
  id, name, phone: null, source: null, salesUser: null, deletedBy: null,
  createdAt: '2026-09-01T00:00:00.000Z', deletedAt: '2026-09-02T00:00:00.000Z',
});

const renderPage = () =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <App>
        <TrashCanPage />
      </App>
    </QueryClientProvider>,
  );

describe('Thùng rác - thao tác nhanh (B5-02/B5-03)', () => {
  beforeEach(() => {
    getTrash.mockReset();
    restoreCustomer.mockReset();
    hardDeleteCustomer.mockReset();
  });

  it('B5-02: bấm nhanh trang 2 rồi trang 3, response trang 2 về SAU -> bảng vẫn hiện dữ liệu trang 3', async () => {
    const pending = new Map<number, Deferred<unknown>>();
    getTrash.mockImplementation(({ page }: { page: number }) => {
      if (page === 1) return Promise.resolve({ data: [row(1, 'Khach-trang-1')], total: 60 });
      const d = deferred<unknown>();
      pending.set(page, d);
      return d.promise;
    });
    renderPage();
    await screen.findByText('Khach-trang-1');
    fireEvent.click(screen.getByTitle('2'));
    await waitFor(() => expect(pending.has(2)).toBe(true));
    fireEvent.click(screen.getByTitle('3'));
    await waitFor(() => expect(pending.has(3)).toBe(true));
    await act(async () => { pending.get(3)!.resolve({ data: [row(3, 'Khach-trang-3')], total: 60 }); });
    await screen.findByText('Khach-trang-3');
    await act(async () => { pending.get(2)!.resolve({ data: [row(2, 'Khach-trang-2')], total: 60 }); });
    expect(screen.queryByText('Khach-trang-2')).not.toBeInTheDocument();
    expect(screen.getByText('Khach-trang-3')).toBeInTheDocument();
  });

  it('B5-03: khôi phục xong -> dòng biến mất NGAY (không chờ refetch), không bấm khôi phục lần 2 được', async () => {
    let restored = false;
    const refetch = deferred<unknown>();
    getTrash.mockImplementation(() =>
      restored ? refetch.promise : Promise.resolve({ data: [row(5, 'Khach-can-khoi-phuc')], total: 1 }),
    );
    restoreCustomer.mockImplementation(async () => { restored = true; return {}; });
    renderPage();
    const name = await screen.findByText('Khach-can-khoi-phuc');
    const tr = name.closest('tr') as HTMLElement;
    fireEvent.click(within(tr).getAllByRole('button')[0]);
    fireEvent.click(await screen.findByRole('button', { name: 'Khôi phục' }));
    await waitFor(() => expect(restoreCustomer).toHaveBeenCalledTimes(1));
    // refetch còn treo (mạng chậm) nhưng dòng phải biến mất ngay
    await waitFor(() => expect(screen.queryByText('Khach-can-khoi-phuc')).not.toBeInTheDocument());
    await act(async () => { refetch.resolve({ data: [], total: 0 }); });
  });
});
