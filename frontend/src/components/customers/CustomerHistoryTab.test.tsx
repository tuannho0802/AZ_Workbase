import { describe, expect, it, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { App } from 'antd';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const historySpy = vi.fn();
vi.mock('@/lib/api/customers.api', () => ({
  customersApi: { getCustomerHistory: (...a: unknown[]) => historySpy(...a) },
}));
vi.mock('@/lib/hooks/useRoleColorMap', () => ({ useRoleColors: () => ({ roleColors: [] }) }));
vi.mock('@/components/customers/StatusTag', () => ({ StatusTag: ({ status }: { status: string }) => <span>{status}</span> }));

import { CustomerHistoryTab, changedFieldLabels } from './CustomerHistoryTab';

const page = (over: Record<string, unknown> = {}) => ({
  data: [
    {
      id: 9,
      action: 'UPDATE_CUSTOMER',
      entityType: 'customer',
      entityId: 20,
      createdAt: '2026-12-14T08:00:00.000Z',
      user: { id: 1, name: 'Huỳnh Trà My', deleted: false },
      oldData: { status: 'new', note: 'a', phone: '090' },
      newData: { status: 'closed', note: 'b', phone: '090' },
    },
    {
      id: 8,
      action: 'DELETE_NOTE',
      entityType: 'customer_note',
      entityId: 4,
      createdAt: '2026-12-14T07:00:00.000Z',
      user: { id: 2, name: 'Lê Nguyễn Thúy Vy', deleted: true },
      oldData: { note: 'Gọi lại sau' },
      newData: null,
    },
  ],
  total: 2,
  page: 1,
  limit: 15,
  performers: [
    { id: 1, name: 'Huỳnh Trà My', count: 1 },
    { id: 2, name: 'Lê Nguyễn Thúy Vy', count: 1 },
  ],
  actions: [
    { action: 'UPDATE_CUSTOMER', count: 1 },
    { action: 'DELETE_NOTE', count: 1 },
  ],
  ...over,
});

const renderTab = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <App>
        <CustomerHistoryTab customerId={20} />
      </App>
    </QueryClientProvider>,
  );

describe('CustomerHistoryTab (Lịch sử cập nhật)', () => {
  beforeEach(() => {
    historySpy.mockReset();
    historySpy.mockResolvedValue(page());
  });

  it('CH-FE-01: hiện từng thao tác: nhãn hành động, người thực hiện (kể cả đã xoá), giờ, trường đã đổi', async () => {
    renderTab();
    await waitFor(() => expect(screen.getAllByTestId('customer-history-item')).toHaveLength(2));
    expect(historySpy).toHaveBeenCalledWith(20, { page: 1, limit: 15, userId: undefined, action: undefined });
    expect(screen.getByText('Sửa khách hàng')).toBeTruthy();
    expect(screen.getByText('Xóa ghi chú')).toBeTruthy();
    expect(screen.getByText('Huỳnh Trà My')).toBeTruthy();
    expect(screen.getByText('(đã xoá)')).toBeTruthy();
    expect(screen.getByText('Ghi chú #4')).toBeTruthy();
    expect(screen.getByText('Đổi: Trạng thái, Ghi chú')).toBeTruthy();
    expect(screen.getByText('2 thao tác')).toBeTruthy();
  });

  it('CH-FE-02: "Xem chi tiết" mở dữ liệu trước / sau của đúng dòng đó', async () => {
    renderTab();
    await waitFor(() => expect(screen.getAllByText('Xem chi tiết')).toHaveLength(2));
    fireEvent.click(screen.getAllByText('Xem chi tiết')[1]);
    await waitFor(() => expect(screen.getByText('Gọi lại sau')).toBeTruthy());
    expect(screen.getByText('Ẩn chi tiết')).toBeTruthy();
  });

  it('CH-FE-03: lọc theo người thực hiện -> gọi lại API với userId, về trang 1', async () => {
    renderTab();
    const combo = await screen.findByLabelText('Lọc theo người thực hiện');
    fireEvent.mouseDown(combo);
    const opt = await screen.findAllByText('Lê Nguyễn Thúy Vy (1)');
    fireEvent.click(opt[opt.length - 1]);
    await waitFor(() =>
      expect(historySpy).toHaveBeenLastCalledWith(20, { page: 1, limit: 15, userId: 2, action: undefined }),
    );
  });

  it('CH-FE-04: chưa có log -> thông báo trống', async () => {
    historySpy.mockResolvedValue(page({ data: [], total: 0, performers: [], actions: [] }));
    renderTab();
    await waitFor(() => expect(screen.getByText('Chưa có lịch sử cập nhật')).toBeTruthy());
  });

  it('changedFieldLabels chỉ lấy trường thật sự đổi, tạo / xoá thì rỗng', () => {
    expect(changedFieldLabels({ oldData: { a: 1, status: 'x' }, newData: { a: 1, status: 'y' } })).toEqual(['Trạng thái']);
    expect(changedFieldLabels({ oldData: null, newData: { note: 'x' } })).toEqual([]);
  });
});
