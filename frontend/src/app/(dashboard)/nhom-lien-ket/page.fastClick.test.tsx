import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { App } from 'antd';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactElement } from 'react';

/**
 * B6-02 / B6-06 - thao tác nhanh ở trang "Quản lý nhóm liên kết":
 *  - bấm đúp "Khoá" category / "Ẩn" nhóm khi request đầu chưa xong -> chỉ 1 request;
 *  - đã xác nhận Xoá category (đang chờ BE) -> không mở lại được popconfirm Xoá để gửi DELETE thứ 2;
 *  - quyền tải XONG sau khi mount -> thiếu link_groups.view vẫn phải bị điều hướng.
 */

const replace = vi.fn();
const router = { replace, push: vi.fn() };
const perm: { keys: Set<string>; isLoading: boolean } = { keys: new Set(), isLoading: false };
const authState = { user: { id: 1, role: 'admin' } };

vi.mock('next/navigation', () => ({ useRouter: () => router }));
vi.mock('@/lib/hooks/useMyPermissions', () => ({
  useMyPermissions: () => ({ can: (k: string) => perm.keys.has(k), isLoading: perm.isLoading }),
}));
vi.mock('@/lib/stores/auth.store', () => ({ useAuthStore: (sel: (s: unknown) => unknown) => sel(authState) }));
vi.mock('@/lib/hooks/useAssignmentGroups', () => ({ useAssignmentGroupUsers: () => ({ users: [], isLoading: false }) }));

const categories = [
  { id: 1, name: 'Zalo', color: '#1677ff', isLocked: false, sortOrder: 0 },
  { id: 2, name: 'Facebook', color: '#1677ff', isLocked: false, sortOrder: 1 },
];
const groups = [
  { id: 11, name: 'Nhóm Zalo A', url: 'https://zalo.me/g/a', categoryId: 1, isActive: true, sortOrder: 0, primaryManagerId: null, secondaryManagers: [], contentStaff: [] },
];
const lockCategory = vi.fn();
const removeCategory = vi.fn();
const deactivateGroup = vi.fn();
vi.mock('@/lib/api/link-groups.api', () => ({
  linkCategoriesApi: {
    getAll: vi.fn(async () => categories),
    create: vi.fn(),
    update: vi.fn(),
    lock: (...a: unknown[]) => lockCategory(...a),
    unlock: vi.fn(),
    remove: (...a: unknown[]) => removeCategory(...a),
  },
  linkGroupsApi: {
    getAll: vi.fn(async () => groups),
    create: vi.fn(),
    update: vi.fn(),
    activate: vi.fn(),
    deactivate: (...a: unknown[]) => deactivateGroup(...a),
    remove: vi.fn(),
  },
  linkGroupManagersApi: { getManagers: vi.fn(), listManagedByMe: vi.fn(async () => []) },
  customerGroupMembershipsApi: {},
}));

import LinkGroupsAdminPage from './page';

const renderPage = (ui: ReactElement) => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrap = (node: ReactElement) => (
    <QueryClientProvider client={qc}>
      <App>{node}</App>
    </QueryClientProvider>
  );
  const utils = render(wrap(ui));
  return { ...utils, rerenderPage: (next: ReactElement) => utils.rerender(wrap(next)) };
};

const settle = () => act(() => new Promise((r) => setTimeout(r, 30)));
// Query theo role trong jsdom + antd cssinjs rất chậm (getComputedStyle mỗi phần tử) -> tìm nút theo text.
const buttonsByText = (text: string) =>
  screen.queryAllByText(text).map((el) => el.closest('button') as HTMLButtonElement).filter(Boolean);
const clickableOk = () =>
  buttonsByText('OK').filter((b) => !b.disabled && !b.closest('[class*="-leave"]'));

beforeEach(() => {
  replace.mockClear();
  lockCategory.mockReset();
  removeCategory.mockReset();
  deactivateGroup.mockReset();
  perm.keys = new Set(['link_groups.view', 'link_groups.manage', 'link_groups.delete']);
  perm.isLoading = false;
});

describe('Quản lý nhóm liên kết - thao tác nhanh', () => {
  it('bấm đúp "Khoá" category khi request đầu chưa xong -> chỉ 1 request lock', async () => {
    lockCategory.mockReturnValue(new Promise(() => {}));
    renderPage(<LinkGroupsAdminPage />);
    fireEvent.click((await screen.findAllByText('Khoá'), buttonsByText('Khoá'))[0]);
    await settle();
    fireEvent.click(buttonsByText('Khoá')[0]);
    await settle();
    // Bấm sang category khác khi request đầu chưa xong cũng không gửi thêm.
    fireEvent.click(buttonsByText('Khoá')[1]);
    await settle();
    expect(lockCategory).toHaveBeenCalledTimes(1);
    expect(lockCategory).toHaveBeenCalledWith(1);
  });

  it('bấm đúp "Ẩn" nhóm khi request đầu chưa xong -> chỉ 1 request deactivate', async () => {
    deactivateGroup.mockReturnValue(new Promise(() => {}));
    renderPage(<LinkGroupsAdminPage />);
    fireEvent.click((await screen.findAllByRole('button', { name: /expand row/i }))[0]);
    // Sau khi mở dòng con, query theo role (tính accessible name + getComputedStyle) cực chậm trong jsdom -> dùng text.
    const hideBtn = async () => (await screen.findByText('Ẩn')).closest('button') as HTMLButtonElement;
    fireEvent.click(await hideBtn());
    await settle();
    fireEvent.click(await hideBtn());
    await settle();
    expect(deactivateGroup).toHaveBeenCalledTimes(1);
  });

  it('đã xác nhận Xoá category (đang chờ BE) -> bấm Xoá lần nữa không gửi DELETE thứ 2', async () => {
    removeCategory.mockReturnValue(new Promise(() => {}));
    renderPage(<LinkGroupsAdminPage />);
    // Category Facebook (dòng 2) - dòng 1 là Zalo.
    fireEvent.click((await screen.findAllByText('Xoá'), buttonsByText('Xoá'))[1]);
    await waitFor(() => expect(clickableOk()).toHaveLength(1));
    fireEvent.click(clickableOk()[0]);
    await settle();
    expect(removeCategory).toHaveBeenCalledTimes(1);

    fireEvent.click(buttonsByText('Xoá')[1]);
    await settle();
    clickableOk().forEach((b) => fireEvent.click(b));
    await settle();
    expect(removeCategory).toHaveBeenCalledTimes(1);
  });
});

describe('Quản lý nhóm liên kết - route guard khi quyền tải xong SAU khi mount', () => {
  it('đang tải quyền -> tải xong KHÔNG có link_groups.view -> điều hướng về /customers', async () => {
    perm.isLoading = true;
    perm.keys = new Set();
    const { rerenderPage } = renderPage(<LinkGroupsAdminPage />);
    expect(replace).not.toHaveBeenCalled();
    perm.isLoading = false;
    rerenderPage(<LinkGroupsAdminPage />);
    await waitFor(() => expect(replace).toHaveBeenCalledWith('/customers'));
  });
});
