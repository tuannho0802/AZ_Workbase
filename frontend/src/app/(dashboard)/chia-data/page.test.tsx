import { describe, expect, it, vi, beforeEach } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { App } from 'antd';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const axiosGet = vi.fn();
const axiosDelete = vi.fn();
vi.mock('@/lib/api/axios-instance', () => ({
  default: {
    get: (...a: unknown[]) => axiosGet(...a),
    delete: (...a: unknown[]) => axiosDelete(...a),
    patch: vi.fn(),
  },
}));
const authState = { user: { id: 1, role: 'admin', name: 'Admin' }, isAuthenticated: true, isHydrated: true };
vi.mock('@/lib/stores/auth.store', () => ({ useAuthStore: () => authState }));
vi.mock('@/lib/hooks/useMyPermissions', () => ({
  useMyPermissions: () => ({ can: () => true, scope: () => 'all', isLoading: false }),
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn() }) }));
vi.mock('@/lib/hooks/useCustomerStatuses', () => ({ useCustomerStatuses: () => ({ statuses: [] }) }));
vi.mock('@/lib/hooks/useMediaSources', () => ({ useMediaSources: () => ({ sources: [] }) }));
vi.mock('@/lib/hooks/useDepartments', () => ({ useDepartments: () => ({ departments: [] }) }));
vi.mock('@/lib/hooks/usePositions', () => ({ usePositions: () => ({ positions: [] }) }));
vi.mock('@/lib/hooks/useRoleColorMap', () => ({
  useRoleColorMap: () => ({ getRoleColor: () => 'blue' }),
  useRoleColors: () => ({ roleColors: [] }),
}));
vi.mock('@/lib/hooks/useAssignmentGroups', () => ({ useAssignmentGroupUsers: () => ({ users: [] }) }));
vi.mock('@/lib/hooks/useBulkUndoToast', () => ({ useBulkUndoToast: () => vi.fn() }));
vi.mock('@/components/customers/CustomerDetailDrawer', () => ({ CustomerDetailDrawer: () => null }));
vi.mock('@/components/customers/SourceTag', () => ({ SourceTag: () => null }));
vi.mock('@/components/customers/StatusTag', () => ({ StatusTag: () => null }));
vi.mock('@/app/(dashboard)/attendance-device/UserMiniCard', () => ({ UserMiniCard: () => null }));

import ChiaDataPage from './page';

type Deferred<T> = { promise: Promise<T>; resolve: (v: T) => void };
const deferred = <T,>(): Deferred<T> => {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => { resolve = r; });
  return { promise, resolve };
};

const customer = (id: number, name: string) => ({
  id, name, phone: null, source: null, status: 'pending', inputDate: '2026-09-01',
  createdAt: '2026-09-01T00:00:00.000Z', salesUser: null, marketingUser: null, recentNotes: [],
});
let unassignedRows = [customer(1, 'Khach Mot'), customer(2, 'Khach Hai')];

const unassignedCalls = () =>
  axiosGet.mock.calls.filter(([url]) => url === '/customers/unassigned').map(([, cfg]) => cfg?.params?.search);

const renderPage = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <App>
        <ChiaDataPage />
      </App>
    </QueryClientProvider>,
  );

describe('/chia-data - thao tác nhanh (B5-12, B5-13)', () => {
  beforeEach(() => {
    unassignedRows = [customer(1, 'Khach Mot'), customer(2, 'Khach Hai')];
    axiosGet.mockReset();
    axiosDelete.mockReset();
    axiosGet.mockImplementation((url: string) => {
      if (url === '/customers/unassigned') {
        return Promise.resolve({ data: { customers: unassignedRows, pagination: { total: unassignedRows.length } } });
      }
      if (url === '/customers/assigned') return Promise.resolve({ data: { customers: [], pagination: { total: 0 } } });
      return Promise.resolve({ data: [] });
    });
  });

  it('B5-12: gõ nhanh "0912" -> chỉ 1 request tìm kiếm (debounce), không bắn 1 request mỗi phím', async () => {
    renderPage();
    await screen.findByText('Khach Mot');
    const input = screen.getAllByPlaceholderText('Tên, SĐT...')[0];
    for (const v of ['0', '09', '091', '0912']) fireEvent.change(input, { target: { value: v } });
    await waitFor(() => expect(unassignedCalls()).toContain('0912'), { timeout: 3000 });
    await act(async () => { await new Promise((r) => setTimeout(r, 100)); });
    const searches = unassignedCalls().filter((s) => s !== undefined);
    expect(searches).toEqual(['0912']);
  });

  it('B5-13: chọn 2 khách rồi xoá 1 -> "Đã chọn" còn 1; nút Xóa loading, không xoá 2 lần', async () => {
    const del = deferred<unknown>();
    axiosDelete.mockImplementation(() => del.promise);
    renderPage();
    const row1 = (await screen.findByText('Khach Mot')).closest('tr') as HTMLElement;
    const row2 = screen.getByText('Khach Hai').closest('tr') as HTMLElement;
    fireEvent.click(within(row1).getByRole('checkbox'));
    fireEvent.click(within(row2).getByRole('checkbox'));
    expect(await screen.findByText(/Chia 2 khách/)).toBeInTheDocument();

    const btns = within(row1).getAllByRole('button');
    fireEvent.click(btns[btns.length - 1]);
    fireEvent.click(await screen.findByRole('button', { name: 'Xóa' }));
    await waitFor(() => expect(axiosDelete).toHaveBeenCalledWith('/customers/1'));
    await waitFor(() => expect(screen.getByRole('button', { name: /Xóa/ })).toHaveClass('ant-btn-loading'));
    fireEvent.click(screen.getByRole('button', { name: /Xóa/ }));
    expect(axiosDelete).toHaveBeenCalledTimes(1);
    unassignedRows = [customer(2, 'Khach Hai')];
    await act(async () => { del.resolve({}); });
    expect(await screen.findByText(/Chia 1 khách/)).toBeInTheDocument();
  });
});
