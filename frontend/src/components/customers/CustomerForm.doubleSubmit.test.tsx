import { describe, expect, it, vi, beforeEach } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { App } from 'antd';

// B5-01: bấm "Thêm khách hàng" 2 lần trong lúc đang chạy bước kiểm tra trùng
// SĐT/Email (request mạng) -> trước đây `confirmLoading` chỉ bật SAU bước này
// nên lần bấm thứ 2 lọt qua -> tạo 2 khách hàng trùng.
const checkDuplicateContact = vi.fn();
const createCustomer = vi.fn();
vi.mock('@/lib/api/customers.api', () => ({
  customersApi: {
    checkDuplicateContact: (...a: unknown[]) => checkDuplicateContact(...a),
    createCustomer: (...a: unknown[]) => createCustomer(...a),
    updateCustomer: vi.fn(),
  },
}));
vi.mock('@/lib/api/link-groups.api', () => ({
  customerGroupMembershipsApi: { getForCustomer: vi.fn(), setMembership: vi.fn() },
}));
vi.mock('@/lib/hooks/useMediaSources', () => ({ useMediaSources: () => ({ sources: [{ name: 'Facebook' }] }) }));
vi.mock('@/lib/hooks/useCustomerStatuses', () => ({
  useCustomerStatuses: () => ({ statuses: [{ code: 'pending', name: 'Chờ xử lý', color: 'blue' }] }),
}));
vi.mock('@/lib/hooks/useLinkGroups', () => ({ useAllActiveLinkGroups: () => ({ groups: [], isLoading: false }) }));
vi.mock('@/lib/hooks/useAssignmentGroups', () => ({ useAssignmentGroupUsers: () => ({ users: [] }) }));
vi.mock('@/lib/hooks/useUiVisibility', () => ({ useMyHiddenElements: () => ({ hiddenKeys: [] }) }));
vi.mock('@/lib/stores/auth.store', () => ({
  useAuthStore: (sel: (s: { user: { id: number } }) => unknown) => sel({ user: { id: 1 } }),
}));
vi.mock('./SalesUserSelect', () => ({ SalesUserSelect: () => null }));
vi.mock('./GroupPickerModal', () => ({ GroupPickerModal: () => null }));
vi.mock('@/components/utms/UtmSelect', () => ({ UtmSelect: () => null }));
vi.mock('@/app/(dashboard)/attendance-device/UserMiniCard', () => ({ UserMiniCard: () => null }));

import { CustomerForm } from './CustomerForm';

describe('CustomerForm - bấm đúp khi đang kiểm tra trùng (B5-01)', () => {
  beforeEach(() => {
    checkDuplicateContact.mockReset();
    createCustomer.mockReset();
  });

  it('bấm "Thêm khách hàng" 2 lần khi bước kiểm tra trùng SĐT chưa xong -> chỉ gọi tạo 1 lần', async () => {
    let resolveDup!: (v: unknown) => void;
    checkDuplicateContact.mockImplementation(() => new Promise((r) => { resolveDup = r; }));
    createCustomer.mockResolvedValue({ id: 99 });
    const onSuccess = vi.fn();
    render(
      <App>
        <CustomerForm open onClose={vi.fn()} onSuccess={onSuccess} />
      </App>,
    );
    fireEvent.change(screen.getByPlaceholderText('Nguyễn Văn A'), { target: { value: 'Khách A' } });
    fireEvent.change(screen.getByPlaceholderText('Số điện thoại (Không bắt buộc)'), { target: { value: '0912345678' } });
    const okBtn = screen.getByRole('button', { name: /Thêm khách hàng/ });
    fireEvent.click(okBtn);
    await waitFor(() => expect(checkDuplicateContact).toHaveBeenCalledTimes(1));
    // Người dùng sốt ruột bấm lại trong lúc kiểm tra trùng còn treo.
    fireEvent.click(screen.getByRole('button', { name: /Thêm khách hàng/ }));
    await act(async () => { await new Promise((r) => setTimeout(r, 50)); });
    await act(async () => { resolveDup({ hasDuplicate: false }); });
    await waitFor(() => expect(onSuccess).toHaveBeenCalled());
    await act(async () => { await new Promise((r) => setTimeout(r, 50)); });
    expect(checkDuplicateContact).toHaveBeenCalledTimes(1);
    expect(createCustomer).toHaveBeenCalledTimes(1);
  });

  it('người dùng Huỷ ở hộp cảnh báo trùng -> mở khoá lại nút, không tạo', async () => {
    checkDuplicateContact.mockResolvedValue({
      hasDuplicate: true,
      phoneMatch: { creatorName: 'B', salesUserName: null, groupNames: [] },
    });
    render(
      <App>
        <CustomerForm open onClose={vi.fn()} onSuccess={vi.fn()} />
      </App>,
    );
    fireEvent.change(screen.getByPlaceholderText('Nguyễn Văn A'), { target: { value: 'Khách A' } });
    fireEvent.change(screen.getByPlaceholderText('Số điện thoại (Không bắt buộc)'), { target: { value: '0912345678' } });
    fireEvent.click(screen.getByRole('button', { name: /Thêm khách hàng/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Huỷ' }));
    await waitFor(() =>
      expect(screen.getByRole('button', { name: /Thêm khách hàng/ })).not.toHaveClass('ant-btn-loading'),
    );
    expect(createCustomer).not.toHaveBeenCalled();
  });
});
