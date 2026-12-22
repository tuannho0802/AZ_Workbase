import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { App } from 'antd';

// Rà soát A4: Ma trận quyền "Theo phòng ban" - bản chỉnh trùng Toàn cục -> Lưu = XOÁ override. Bấm đúp từng gửi 2 DELETE
// vì nút Lưu không tính trạng thái đang xoá.
const h = vi.hoisted(() => ({
  deleteDeptMutate: vi.fn(),
  role: {
    id: 7, code: 'mkt', name: 'Marketing', description: null, isSystem: false, color: '#1677ff',
    permissions: [{ permissionKey: 'customers.view', scope: 'own' }],
  },
}));

vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn() }) }));
vi.mock('@/lib/hooks/useMyPermissions', () => ({ useMyPermissions: () => ({ can: () => true, isLoading: false }) }));
vi.mock('@/lib/hooks/useRoles', async () => {
  const { useState } = await vi.importActual<typeof import('react')>('react');
  const idle = () => ({ mutate: vi.fn(), isPending: false });
  return {
    useRoles: () => ({ roles: [h.role], isLoading: false }),
    useAllPermissions: () => ({
      permissions: [{ key: 'customers.view', resource: 'customers', action: 'view', supportsScope: true, description: null }],
      isLoading: false,
    }),
    useCreateRole: idle,
    useUpdateRole: idle,
    useDeleteRole: idle,
    useUpdateRolePermissions: idle,
    useUpdateDepartmentOverride: idle,
    useUpdatePositionOverride: idle,
    useDeletePositionOverride: idle,
    // Mutation "thật" tối giản: mutate() -> isPending = true (request chưa về).
    useDeleteDepartmentOverride: () => {
      const [pending, setPending] = useState(false);
      return {
        mutate: (...args: unknown[]) => { h.deleteDeptMutate(...args); setPending(true); },
        isPending: pending,
      };
    },
  };
});
// Panel phòng ban: render thẳng editor cho phòng ban 5 với quyền y hệt Toàn cục (không có override).
vi.mock('./DepartmentOverridesPanel', () => ({
  DepartmentOverridesPanel: ({ role, renderEditor }: {
    role: typeof h.role;
    renderEditor: (id: number, perms: unknown[], draft?: unknown) => React.ReactNode;
  }) => <>{renderEditor(5, role.permissions)}</>,
}));
vi.mock('./PositionOverridesPanel', () => ({ PositionOverridesPanel: () => null }));
vi.mock('@/components/common/ColorPickerField', () => ({ ColorPickerField: () => null }));

import PhanQuyenPage from './page';

const buttonsByText = (label: string) =>
  screen.queryAllByText(label, { selector: 'button span' }).map((el) => el.closest('button') as HTMLButtonElement);

beforeEach(() => vi.clearAllMocks());
afterEach(() => cleanup());

describe('PhanQuyenPage - lưu override phòng ban', () => {
  it('bấm "Lưu thay đổi" 2 lần khi đang xoá override -> chỉ 1 request xoá', async () => {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <App>
          <PhanQuyenPage />
        </App>
      </QueryClientProvider>,
    );
    fireEvent.click(buttonsByText('Sửa quyền')[0]);
    fireEvent.click(await screen.findByText('Theo phòng ban'));
    const save = (await screen.findByText('Lưu thay đổi')).closest('button') as HTMLButtonElement;
    fireEvent.click(save);
    fireEvent.click(save);
    expect(h.deleteDeptMutate).toHaveBeenCalledTimes(1);
    expect(h.deleteDeptMutate.mock.calls[0][0]).toBe(5);
    expect(save.className).toContain('ant-btn-loading');
  });
});
