import { describe, expect, it, vi, beforeEach } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { App } from 'antd';

const getInvalidDataReport = vi.fn();
vi.mock('@/lib/api/customers.api', () => ({
  customersApi: {
    getInvalidDataReport: (...a: unknown[]) => getInvalidDataReport(...a),
    getCreators: () => Promise.resolve([]),
  },
}));
vi.mock('@/lib/api/link-groups.api', () => ({ linkGroupsApi: { getAll: () => Promise.resolve([]) } }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn() }) }));
vi.mock('next/dynamic', () => ({ default: () => () => null }));
vi.mock('@/lib/hooks/useMyPermissions', () => ({ useMyPermissions: () => ({ can: () => true, isLoading: false }) }));
vi.mock('@/lib/hooks/useIsMobile', () => ({ useIsMobile: () => false }));
vi.mock('@/lib/hooks/useRoleColorMap', () => ({
  useRoleColorMap: () => ({ getRoleColor: () => 'blue' }),
  useRoleColors: () => ({ roleColors: [] }),
}));
vi.mock('@/lib/hooks/useCustomerStatuses', () => ({ useCustomerStatuses: () => ({ statuses: [] }) }));
vi.mock('@/lib/hooks/useAssignmentGroups', () => ({ useAssignmentGroupUsers: () => ({ users: [] }) }));
vi.mock('@/components/customers/StatusTag', () => ({ StatusTag: () => null }));
vi.mock('@/app/(dashboard)/attendance-device/UserMiniCard', () => ({ UserMiniCard: () => null }));

import InvalidDataReportPage from './page';

type Deferred<T> = { promise: Promise<T>; resolve: (v: T) => void };
const deferred = <T,>(): Deferred<T> => {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => { resolve = r; });
  return { promise, resolve };
};

const report = (name: string) => ({
  data: [{ id: name.length, name, email: null, phone: null, inputDate: '2026-09-01', createdAt: '2026-09-01T00:00:00.000Z' }],
  total: 1,
  page: 1,
  limit: 20,
});

describe('Báo cáo dữ liệu không hợp lệ - đổi nhanh loại kiểm tra (B5-04)', () => {
  beforeEach(() => {
    getInvalidDataReport.mockReset();
  });

  it('request "Trùng SĐT" (chậm) về SAU request loại mới -> bảng vẫn hiện dữ liệu của loại mới', async () => {
    const pending = new Map<string, Deferred<unknown>>();
    getInvalidDataReport.mockImplementation(({ invalidType }: { invalidType: string }) => {
      const d = deferred<unknown>();
      pending.set(invalidType, d);
      return d.promise;
    });
    render(
      <App>
        <InvalidDataReportPage />
      </App>,
    );
    await waitFor(() => expect(pending.has('duplicate_phone')).toBe(true));
    // Người dùng đổi ngay sang "Ngày nhập lớn hơn hiện tại" khi query trùng SĐT còn đang chạy
    fireEvent.mouseDown(screen.getAllByRole('combobox')[0]);
    fireEvent.click(await screen.findByText(/Ngày nhập lớn hơn hiện tại/));
    await waitFor(() => expect(pending.has('future_date')).toBe(true));
    await act(async () => { pending.get('future_date')!.resolve(report('Khach-ngay-tuong-lai')); });
    await screen.findByText('Khach-ngay-tuong-lai');
    await act(async () => { pending.get('duplicate_phone')!.resolve(report('Khach-trung-sdt')); });
    expect(screen.queryByText('Khach-trung-sdt')).not.toBeInTheDocument();
    expect(screen.getByText('Khach-ngay-tuong-lai')).toBeInTheDocument();
  });
});
