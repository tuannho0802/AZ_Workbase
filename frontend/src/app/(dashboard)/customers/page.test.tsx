import { describe, expect, it, vi, beforeEach } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { App } from 'antd';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

// ── API ──────────────────────────────────────────────────────────────
const getStats = vi.fn();
const deleteCustomer = vi.fn();
vi.mock('@/lib/api/customers.api', () => ({
  customersApi: {
    getStats: (...a: unknown[]) => getStats(...a),
    deleteCustomer: (...a: unknown[]) => deleteCustomer(...a),
    getCreators: () => Promise.resolve([]),
    locateInList: () => Promise.resolve({ found: false }),
  },
}));

// ── Hooks ────────────────────────────────────────────────────────────
const customersRows = [
  { id: 1, name: 'Khach Mot', status: 'pending', source: 'Facebook', inputDate: '2026-09-01' },
  { id: 2, name: 'Khach Hai', status: 'pending', source: 'Facebook', inputDate: '2026-09-01' },
];
const customersResult = { data: { data: customersRows, total: 2 }, isLoading: false, refetch: vi.fn() };
vi.mock('@/lib/hooks/useCustomers', () => ({ useCustomers: () => customersResult }));
vi.mock('@/lib/hooks/useCustomerStats', () => ({
  useCustomersToday: () => ({ data: undefined, isLoading: false }),
  useCustomersByStatus: () => ({ data: undefined, isLoading: false }),
  useAllDepositsStats: () => ({ data: undefined, isLoading: false }),
  useAllWithdrawalsStats: () => ({ data: undefined, isLoading: false }),
  useCustomerPeriodStats: () => ({ data: undefined, isLoading: false }),
}));
vi.mock('@/lib/hooks/useUsers', () => ({ fetchUsersForSelect: () => Promise.resolve([]) }));
vi.mock('@/lib/hooks/useMyPermissions', () => ({ useMyPermissions: () => ({ can: () => true }) }));
vi.mock('@/lib/hooks/useUiVisibility', () => ({ useMyHiddenElements: () => ({ hiddenKeys: [] }) }));
vi.mock('@/lib/hooks/useAssignmentGroups', () => ({ useAssignmentGroupUsers: () => ({ users: [] }) }));
const authState = { user: { id: 1, role: 'admin' } };
vi.mock('@/lib/stores/auth.store', () => ({ useAuthStore: () => authState }));
const searchParams = new URLSearchParams();
vi.mock('next/navigation', () => ({ useSearchParams: () => searchParams, usePathname: () => '/customers' }));

// ── Components con (nặng) -> stub tối giản, chỉ giữ đúng props cần kiểm tra ──
vi.mock('@/components/customers/StatsCards', () => ({
  StatsCards: ({ stats }: { stats: { total?: number } | null }) => <div data-testid="stats-total">{stats ? String(stats.total) : '-'}</div>,
}));
vi.mock('@/components/customers/CustomerFilters', () => ({
  CustomerFilters: ({ filters, onFiltersChange }: { filters: Record<string, unknown>; onFiltersChange: (f: Record<string, unknown>) => void }) => (
    <div>
      <button onClick={() => onFiltersChange({ ...filters, status: 'A', page: 1 })}>loc-A</button>
      <button onClick={() => onFiltersChange({ ...filters, status: 'B', page: 1 })}>loc-B</button>
    </div>
  ),
}));
vi.mock('@/components/customers/CustomerStatusSelect', () => ({
  CustomerStatusSelect: ({ customerId, onSaved }: { customerId: number; onSaved?: (s: string) => void }) => (
    <button onClick={(e) => { e.stopPropagation(); onSaved?.('closed'); }}>{`doi-status-${customerId}`}</button>
  ),
}));
vi.mock('@/components/customers/CustomerPeriodStats', () => ({
  CustomerPeriodStats: () => null,
  PeriodPicker: () => null,
  formatPeriodLabel: () => '',
  formatPeriodRange: () => '',
}));
vi.mock('@/components/customers/ImportExcelModal', () => ({ ImportExcelModal: () => null }));
vi.mock('@/components/customers/ExportCustomersModal', () => ({ ExportCustomersModal: () => null }));
vi.mock('@/components/customers/BulkAssignModal', () => ({ BulkAssignModal: () => null }));
vi.mock('@/components/customers/BulkStatusModal', () => ({ BulkStatusModal: () => null }));
vi.mock('@/components/customers/CustomerForm', () => ({ CustomerForm: () => null }));
vi.mock('@/components/customers/CustomerDetailDrawer', () => ({ CustomerDetailDrawer: () => null }));
vi.mock('@/components/customers/StatModals', () => ({ StatModals: () => null }));
vi.mock('@/components/customers/WithdrawalStatModals', () => ({ WithdrawalStatModals: () => null }));
vi.mock('@/components/customers/SourceTag', () => ({ SourceTag: () => null }));
vi.mock('@/components/customers/StatusTag', () => ({ StatusTag: () => null }));
vi.mock('@/components/utms/UtmTag', () => ({ UtmTag: () => null }));
vi.mock('@/components/customers/CustomerCells', () => ({
  renderSalesTag: () => null,
  renderMarketingTag: () => null,
  renderJoinedGroupsTag: () => null,
}));

import CustomersPage from './page';

type Deferred<T> = { promise: Promise<T>; resolve: (v: T) => void };
const deferred = <T,>(): Deferred<T> => {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => { resolve = r; });
  return { promise, resolve };
};

const renderPage = () =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <App>
        <CustomersPage />
      </App>
    </QueryClientProvider>,
  );

describe('/customers - thao tác nhanh / xung đột (B5-05, B5-08, B5-09, B5-11)', () => {
  beforeEach(() => {
    getStats.mockReset();
    deleteCustomer.mockReset();
    customersResult.refetch.mockReset();
  });

  it('B5-05: đổi filter A rồi B nhanh, response thống kê của A về SAU -> thẻ thống kê vẫn là số của B', async () => {
    const pending = new Map<string, Deferred<unknown>>();
    getStats.mockImplementation((p: { status?: string }) => {
      if (!p.status) return Promise.resolve({ total: 100 });
      const d = deferred<unknown>();
      pending.set(p.status, d);
      return d.promise;
    });
    renderPage();
    await waitFor(() => expect(screen.getByTestId('stats-total')).toHaveTextContent('100'));
    fireEvent.click(screen.getByText('loc-A'));
    await waitFor(() => expect(pending.has('A')).toBe(true));
    fireEvent.click(screen.getByText('loc-B'));
    await waitFor(() => expect(pending.has('B')).toBe(true));
    await act(async () => { pending.get('B')!.resolve({ total: 22 }); });
    await waitFor(() => expect(screen.getByTestId('stats-total')).toHaveTextContent('22'));
    await act(async () => { pending.get('A')!.resolve({ total: 11 }); });
    expect(screen.getByTestId('stats-total')).toHaveTextContent('22');
  });

  it('B5-08/B5-11: đổi trạng thái nhanh tại bảng -> làm mới thẻ thống kê với ĐÚNG bộ lọc đang áp', async () => {
    getStats.mockResolvedValue({ total: 5 });
    renderPage();
    await waitFor(() => expect(getStats).toHaveBeenCalled());
    fireEvent.click(screen.getByText('loc-B'));
    await waitFor(() => expect(getStats).toHaveBeenLastCalledWith(expect.objectContaining({ status: 'B' })));
    getStats.mockClear();
    fireEvent.click(screen.getByText('doi-status-1'));
    await waitFor(() => expect(getStats).toHaveBeenCalledTimes(1));
    expect(getStats).toHaveBeenLastCalledWith(expect.objectContaining({ status: 'B' }));
  });

  it('B5-09/B5-10: chọn 2 dòng rồi xoá 1 dòng -> lựa chọn hàng loạt chỉ còn 1; xoá được gọi đúng 1 lần', async () => {
    getStats.mockResolvedValue({ total: 2 });
    const del = deferred<unknown>();
    deleteCustomer.mockImplementation(() => del.promise);
    renderPage();
    const row1 = screen.getByText('Khach Mot').closest('tr') as HTMLElement;
    const row2 = screen.getByText('Khach Hai').closest('tr') as HTMLElement;
    fireEvent.click(within(row1).getByRole('checkbox'));
    fireEvent.click(within(row2).getByRole('checkbox'));
    expect(await screen.findByRole('button', { name: /Đổi trạng thái \(2\)/ })).toBeInTheDocument();

    fireEvent.click(within(row1).getByTitle('Xóa khách hàng'));
    const okBtn = await screen.findByRole('button', { name: 'Xóa' });
    fireEvent.click(okBtn);
    await waitFor(() => expect(deleteCustomer).toHaveBeenCalledWith(1));
    // Đang xoá: nút "Xóa" của Popconfirm phải đang loading (bấm lại không gửi thêm request)
    await waitFor(() => expect(screen.getByRole('button', { name: /Xóa/ })).toHaveClass('ant-btn-loading'));
    fireEvent.click(screen.getByRole('button', { name: /Xóa/ }));
    expect(deleteCustomer).toHaveBeenCalledTimes(1);
    await act(async () => { del.resolve({}); });
    expect(await screen.findByRole('button', { name: /Đổi trạng thái \(1\)/ })).toBeInTheDocument();
  });
});
