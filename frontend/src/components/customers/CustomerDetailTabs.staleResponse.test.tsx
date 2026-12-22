import { describe, expect, it, vi, beforeEach } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { App } from 'antd';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

// B5-06 / B5-07: các tab trong Drawer chi tiết khách hàng tự fetch bằng
// useEffect theo `customerId`. Đổi nhanh khách A -> B (đóng Drawer, mở khách
// khác) mà response của A về SAU response của B thì bảng hiện dữ liệu của A
// dưới tên B (vd bấm "Thu hồi" -> thu hồi nhầm lượt gán của khách A).

const getDeposits = vi.fn();
vi.mock('@/lib/api/customers.api', () => ({
  customersApi: {
    getCustomerDeposits: (...a: unknown[]) => getDeposits(...a),
    updateDepositNote: vi.fn(),
    deleteDeposit: vi.fn(),
  },
}));
const getForCustomer = vi.fn();
const setMembership = vi.fn();
vi.mock('@/lib/api/link-groups.api', () => ({
  customerGroupMembershipsApi: {
    getForCustomer: (...a: unknown[]) => getForCustomer(...a),
    setMembership: (...a: unknown[]) => setMembership(...a),
  },
}));
const getAssignmentHistory = vi.fn();
vi.mock('@/lib/api/assignments.api', () => ({
  assignmentsApi: {
    getAssignmentHistory: (...a: unknown[]) => getAssignmentHistory(...a),
    reclaimAssignment: vi.fn(),
    updateAssignment: vi.fn(),
  },
}));
vi.mock('@/lib/api/users.api', () => ({ usersApi: { getAllForSelect: () => Promise.resolve([]) } }));
vi.mock('@/lib/api/axios-instance', () => ({ default: { patch: vi.fn() } }));
vi.mock('@/lib/stores/auth.store', () => ({ useAuthStore: () => ({ user: { id: 1, role: 'admin' } }) }));
vi.mock('@/lib/hooks/useMyPermissions', () => ({ useMyPermissions: () => ({ can: () => true }) }));
vi.mock('@/lib/hooks/useBulkUndoToast', () => ({ useBulkUndoToast: () => vi.fn() }));
vi.mock('@/lib/hooks/useRoleColorMap', () => ({
  useRoleColorMap: () => ({ getRoleColor: () => 'blue' }),
  useRoleColors: () => ({ roleColors: [] }),
}));

import { CustomerDepositTable } from './CustomerDepositTable';
import { CustomerGroupMembershipsTab } from './CustomerGroupMembershipsTab';
import { CustomerAssignmentsTab } from './CustomerAssignmentsTab';

type Deferred<T> = { promise: Promise<T>; resolve: (v: T) => void };
const deferred = <T,>(): Deferred<T> => {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => { resolve = r; });
  return { promise, resolve };
};

const wrap = (ui: React.ReactNode) => (
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <App>{ui}</App>
  </QueryClientProvider>
);

const deposit = (id: number, broker: string) => ({
  id, customerId: 0, amount: 100, depositDate: '2026-09-20', broker, note: null,
  createdAt: '2026-09-20T03:00:00.000Z', createdBy: { id: 1, name: 'Admin' },
});

const membershipRow = (groupId: number, groupName: string, joined = false) => ({
  groupId, groupName, groupUrl: `https://g/${groupId}`, joined,
  categoryId: 1, categoryName: 'Zalo', categoryColor: 'blue',
});

describe('Drawer chi tiết khách - response cũ của khách trước không ghi đè (B5-06)', () => {
  beforeEach(() => {
    getDeposits.mockReset();
    getForCustomer.mockReset();
    setMembership.mockReset();
    getAssignmentHistory.mockReset();
  });

  it('CustomerDepositTable: đổi khách A -> B, response A về sau -> vẫn hiện phiếu nạp của B', async () => {
    const a = deferred<unknown[]>();
    const b = deferred<unknown[]>();
    getDeposits.mockImplementation((id: number) => (id === 1 ? a.promise : b.promise));
    const { rerender } = render(wrap(<CustomerDepositTable customerId={1} />));
    rerender(wrap(<CustomerDepositTable customerId={2} />));
    await act(async () => { b.resolve([deposit(22, 'SAN-CUA-B')]); });
    await screen.findByText(/SAN-CUA-B/);
    await act(async () => { a.resolve([deposit(11, 'SAN-CUA-A')]); });
    expect(screen.queryByText(/SAN-CUA-A/)).not.toBeInTheDocument();
    expect(screen.getByText(/SAN-CUA-B/)).toBeInTheDocument();
  });

  it('CustomerGroupMembershipsTab: đổi khách A -> B, response A về sau -> vẫn hiện checklist của B', async () => {
    const a = deferred<unknown>();
    const b = deferred<unknown>();
    getForCustomer.mockImplementation((id: number) => (id === 1 ? a.promise : b.promise));
    const { rerender } = render(wrap(<CustomerGroupMembershipsTab customerId={1} />));
    rerender(wrap(<CustomerGroupMembershipsTab customerId={2} />));
    await act(async () => { b.resolve({ items: [membershipRow(2, 'Nhom-cua-B')], canManage: true }); });
    await screen.findByText('Nhom-cua-B');
    await act(async () => { a.resolve({ items: [membershipRow(1, 'Nhom-cua-A')], canManage: true }); });
    expect(screen.queryByText('Nhom-cua-A')).not.toBeInTheDocument();
    expect(screen.getByText('Nhom-cua-B')).toBeInTheDocument();
  });

  it('CustomerAssignmentsTab: đổi khách A -> B, response A về sau -> vẫn hiện lượt gán của B', async () => {
    const a = deferred<unknown[]>();
    const b = deferred<unknown[]>();
    getAssignmentHistory.mockImplementation((id: number) => (id === 1 ? a.promise : b.promise));
    const row = (id: number, reason: string) => ({
      id, customerId: id, assignedToId: 5, assignedById: 1, status: 'active', reason,
      createdAt: '2026-09-20T03:00:00.000Z', assignedTo: { id: 5, name: 'Sale X' }, assignedBy: { id: 1, name: 'Admin' },
    });
    const { rerender } = render(wrap(<CustomerAssignmentsTab customerId={1} />));
    rerender(wrap(<CustomerAssignmentsTab customerId={2} />));
    await act(async () => { b.resolve([row(2, 'ly-do-cua-B')]); });
    await screen.findByText('ly-do-cua-B');
    await act(async () => { a.resolve([row(1, 'ly-do-cua-A')]); });
    expect(screen.queryByText('ly-do-cua-A')).not.toBeInTheDocument();
    expect(screen.getByText('ly-do-cua-B')).toBeInTheDocument();
  });
});

describe('CustomerGroupMembershipsTab - bật nhanh 2 Switch (B5-07)', () => {
  beforeEach(() => {
    getForCustomer.mockReset();
    setMembership.mockReset();
  });

  it('Switch 1 lưu xong trước KHÔNG mở khoá Switch 2 khi request của Switch 2 còn treo', async () => {
    getForCustomer.mockResolvedValue({
      items: [membershipRow(1, 'Nhom 1'), membershipRow(2, 'Nhom 2')],
      canManage: true,
    });
    const reqs = new Map<number, Deferred<void>>();
    setMembership.mockImplementation((_c: number, groupId: number) => {
      const d = deferred<void>();
      reqs.set(groupId, d);
      return d.promise;
    });
    render(wrap(<CustomerGroupMembershipsTab customerId={7} />));
    await screen.findByText('Nhom 1');
    const switches = () => screen.getAllByRole('switch');
    fireEvent.click(switches()[0]);
    fireEvent.click(switches()[1]);
    await waitFor(() => expect(setMembership).toHaveBeenCalledTimes(2));
    await act(async () => { reqs.get(1)!.resolve(); });
    // Switch 2 vẫn đang lưu -> phải còn khoá, bấm lại không được gửi thêm request
    expect(switches()[1]).toBeDisabled();
    fireEvent.click(switches()[1]);
    expect(setMembership).toHaveBeenCalledTimes(2);
    await act(async () => { reqs.get(2)!.resolve(); });
    await waitFor(() => expect(switches()[1]).not.toBeDisabled());
  });
});
