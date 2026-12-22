import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { App } from 'antd';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { GroupManagersModal } from './GroupManagersModal';

/**
 * B6-07 - Gỡ Quản lý phụ / Nhân viên Content liên tiếp 2 người khi request đầu chưa xong: nút "loading" chỉ bám theo
 * `variables` của lần mutate() CUỐI, nên nút của người A hết loading (bấm lại được -> request gỡ trùng) và react-query v5
 * bỏ qua onSuccess/onError của lần A (mất toast "Đã gỡ A" hoặc mất báo lỗi). Phải khoá các nút Gỡ khác khi đang gỡ.
 */

const authState = { user: { id: 1, role: 'admin' } };
vi.mock('@/lib/stores/auth.store', () => ({ useAuthStore: (sel: (s: unknown) => unknown) => sel(authState) }));
vi.mock('@/lib/hooks/useAssignmentGroups', () => ({ useAssignmentGroupUsers: () => ({ users: [], isLoading: false }) }));
vi.mock('@/components/customers/SalesUserSelect', () => ({ SalesUserSelect: () => null }));

const managers = {
  groupId: 5,
  groupName: 'Nhóm Zalo A',
  primaryManager: { id: 9, name: 'Chính', email: 'c@x', role: 'marketing' },
  secondaryManagers: [
    { id: 21, name: 'Phụ A', email: 'a@x', role: 'marketing', addedAt: '' },
    { id: 22, name: 'Phụ B', email: 'b@x', role: 'marketing', addedAt: '' },
  ],
  contentStaff: [
    { id: 31, name: 'Content A', email: 'ca@x', role: 'marketing', addedAt: '' },
    { id: 32, name: 'Content B', email: 'cb@x', role: 'marketing', addedAt: '' },
  ],
};
const removeSecondaryManager = vi.fn();
const removeContentStaff = vi.fn();
vi.mock('@/lib/api/link-groups.api', () => ({
  linkCategoriesApi: {},
  linkGroupsApi: {},
  customerGroupMembershipsApi: {},
  linkGroupManagersApi: {
    getManagers: vi.fn(async () => managers),
    removeSecondaryManager: (...a: unknown[]) => removeSecondaryManager(...a),
    removeContentStaff: (...a: unknown[]) => removeContentStaff(...a),
    addSecondaryManager: vi.fn(),
    addContentStaff: vi.fn(),
  },
}));

const settle = () => act(() => new Promise((r) => setTimeout(r, 30)));
/** Nút OK của popconfirm ĐANG MỞ (popup đang đóng có pointer-events: none ở trình duyệt thật). */
const clickableOk = () =>
  screen
    .queryAllByText('Gỡ')
    .map((el) => el.closest('button') as HTMLButtonElement)
    .filter((b) => b && !b.disabled && b.closest('.ant-popconfirm') && !b.closest('[class*="-leave"]'));
/** Nút thùng rác cạnh tên người (trong dòng của SimpleList). */
const trashOf = (name: string) => {
  let el: HTMLElement | null = screen.getByText(name);
  while (el && !el.querySelector('button')) el = el.parentElement;
  return el?.querySelector('button') as HTMLButtonElement;
};

const renderModal = () => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <App>
        <GroupManagersModal open onClose={() => {}} groupId={5} groupName="Nhóm Zalo A" />
      </App>
    </QueryClientProvider>,
  );
};

const confirmRemove = async (name: string) => {
  fireEvent.click(trashOf(name));
  await settle();
  clickableOk().forEach((b) => fireEvent.click(b));
  await settle();
};

beforeEach(() => {
  removeSecondaryManager.mockReset();
  removeContentStaff.mockReset();
});

describe('GroupManagersModal - gỡ liên tiếp khi request trước chưa xong', () => {
  it('gỡ Quản lý phụ A (đang chờ) rồi gỡ B -> chỉ 1 request, nút của B bị khoá', async () => {
    removeSecondaryManager.mockReturnValue(new Promise(() => {}));
    renderModal();
    await screen.findByText('Phụ A');
    await confirmRemove('Phụ A');
    expect(removeSecondaryManager).toHaveBeenCalledTimes(1);
    await confirmRemove('Phụ B');
    expect(removeSecondaryManager).toHaveBeenCalledTimes(1);
    expect(trashOf('Phụ B').disabled).toBe(true);
    // Nút của A vẫn loading (không bấm lại được).
    await waitFor(() => expect(trashOf('Phụ A').className).toContain('ant-btn-loading'));
  });

  it('gỡ Nhân viên Content A (đang chờ) rồi gỡ B -> chỉ 1 request', async () => {
    removeContentStaff.mockReturnValue(new Promise(() => {}));
    renderModal();
    await screen.findByText('Content A');
    await confirmRemove('Content A');
    await confirmRemove('Content B');
    expect(removeContentStaff).toHaveBeenCalledTimes(1);
    expect(removeContentStaff).toHaveBeenCalledWith(5, 31);
  });
});
