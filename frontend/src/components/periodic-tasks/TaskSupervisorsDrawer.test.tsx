import { describe, expect, it, vi, beforeEach } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { App } from 'antd';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const list = vi.fn();
const upsert = vi.fn(async (_id: number, p: Record<string, unknown>) => ({ userId: _id, isActive: true, ...p }));
const remove = vi.fn(async () => ({ success: true }));
type AccessResult = { ok: boolean; message: string | null; reason: string | null; missingDepartments: { id: number; name: string }[] };
const checkAccess = vi.fn(
  async (_id: number, _p: Record<string, unknown>): Promise<AccessResult> => ({ ok: true, message: null, reason: null, missingDepartments: [] }),
);
vi.mock('@/lib/api/periodic-task-supervisors.api', async (orig) => ({
  ...(await orig<typeof import('@/lib/api/periodic-task-supervisors.api')>()),
  taskSupervisorsApi: {
    list: () => list(),
    upsert: (id: number, p: Record<string, unknown>) => upsert(id, p),
    remove: () => remove(),
    checkAccess: (id: number, p: Record<string, unknown>) => checkAccess(id, p),
  },
}));
vi.mock('@/lib/hooks/useUsers', () => ({
  useUsersList: () => ({
    users: [
      { id: 1, name: 'Lê Hoàng Tuấn', isActive: true },
      { id: 2, name: 'Lương Yến Thư', isActive: true },
      { id: 3, name: 'Nguyễn Thị Kim Ngân', isActive: true },
    ],
  }),
}));
vi.mock('@/lib/hooks/useDepartments', () => ({ useDepartments: () => ({ departments: [{ id: 10, name: 'Phòng Media' }, { id: 11, name: 'Phòng Sale' }] }) }));
vi.mock('@/lib/hooks/useIsMobile', () => ({ useIsMobile: () => false }));

import { TaskSupervisorsDrawer } from './TaskSupervisorsDrawer';

const renderDrawer = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <App>
        <TaskSupervisorsDrawer open onClose={() => {}} />
      </App>
    </QueryClientProvider>,
  );

const pick = async (label: RegExp | string, option: string) => {
  const combo = await screen.findByLabelText(label);
  fireEvent.mouseDown(combo);
  const opts = await screen.findAllByText(option);
  fireEvent.click(opts[opts.length - 1]);
};

describe('Người giám sát Công việc (Drawer)', () => {
  beforeEach(() => {
    list.mockReset();
    upsert.mockClear();
    checkAccess.mockClear();
  });

  it('hiện danh sách với phạm vi (phòng ban / người)', async () => {
    list.mockResolvedValue([
      { userId: 2, user: { id: 2, name: 'Lương Yến Thư', role: 'manager', isActive: true }, scope: 'departments', departments: [{ id: 10, name: 'Phòng Media' }], watchedUsers: [], isActive: true, note: 'Trưởng phòng', updatedAt: '' },
      { userId: 3, user: { id: 3, name: 'Nguyễn Thị Kim Ngân', role: 'employee', isActive: true }, scope: 'all', departments: [], watchedUsers: [], isActive: false, note: null, updatedAt: '' },
    ]);
    renderDrawer();
    expect(await screen.findByText('Phòng Media')).toBeTruthy();
    expect(screen.getAllByText('Theo phòng ban').length).toBeGreaterThan(1); // nhãn phạm vi (+ dòng giải thích)
    expect(screen.getAllByText('Toàn bộ hệ thống').length).toBeGreaterThan(1);
    expect(screen.getByText('Trưởng phòng')).toBeTruthy();
  });

  it('thêm người giám sát theo phòng ban -> gửi đúng phạm vi; người đã là giám sát không có trong danh sách chọn', async () => {
    list.mockResolvedValue([
      { userId: 3, user: { id: 3, name: 'Nguyễn Thị Kim Ngân', role: 'employee', isActive: true }, scope: 'all', departments: [], watchedUsers: [], isActive: true, note: null, updatedAt: '' },
    ]);
    renderDrawer();
    await screen.findByText('Nguyễn Thị Kim Ngân');
    fireEvent.click(screen.getByRole('button', { name: /Thêm người giám sát/ }));
    const dialog = (await screen.findByText('Thêm người giám sát', { selector: '.ant-modal-title' })).closest('.ant-modal') as HTMLElement;
    // Mặc định khi thêm mới: Toàn bộ hệ thống + ĐANG BẬT nhận thông báo.
    expect(within(dialog).getByRole('switch').getAttribute('aria-checked')).toBe('true');
    expect((within(dialog).getByRole('radio', { name: 'Toàn bộ hệ thống' }) as HTMLInputElement).checked).toBe(true);
    fireEvent.mouseDown(within(dialog).getByLabelText('Người giám sát'));
    await waitFor(() => expect(screen.getAllByText('Lương Yến Thư').length).toBeGreaterThan(0));
    expect(screen.queryAllByRole('option').map((o) => o.textContent)).not.toContain('Nguyễn Thị Kim Ngân');
    fireEvent.click(screen.getAllByText('Lương Yến Thư').at(-1)!);
    fireEvent.click(within(dialog).getByRole('radio', { name: 'Theo phòng ban' }));
    await pick('Phòng ban', 'Phòng Sale');
    await act(async () => fireEvent.click(within(dialog).getByRole('button', { name: 'Lưu' })));
    await waitFor(() => expect(upsert).toHaveBeenCalledWith(2, { scope: 'departments', departmentIds: [11], userIds: undefined, isActive: true, note: null }));
  });

  it('phạm vi "Theo người" bắt buộc chọn ít nhất 1 người -> không gửi', async () => {
    list.mockResolvedValue([]);
    renderDrawer();
    fireEvent.click(await screen.findByRole('button', { name: /Thêm người giám sát/ }));
    const dialog = (await screen.findByText('Thêm người giám sát', { selector: '.ant-modal-title' })).closest('.ant-modal') as HTMLElement;
    fireEvent.mouseDown(within(dialog).getByLabelText('Người giám sát'));
    fireEvent.click((await screen.findAllByText('Lê Hoàng Tuấn')).at(-1)!);
    fireEvent.click(within(dialog).getByRole('radio', { name: 'Theo người' }));
    await screen.findByLabelText('Những người được giám sát');
    await act(async () => fireEvent.click(within(dialog).getByRole('button', { name: 'Lưu' })));
    expect(await screen.findByText('Chọn ít nhất 1 người')).toBeTruthy();
    expect(upsert).not.toHaveBeenCalled();
  });

  it('người được chọn không có quyền truy cập phòng ban -> cảnh báo đúng câu, khoá nút Lưu; tạm dừng thì mở khoá', async () => {
    const MSG = 'Nhân viên "Lương Yến Thư" không có quyền truy cập phòng ban "Phòng Sale", bạn hãy setup lại quyền truy cập trước khi bổ nhiệm giám sát viên.';
    checkAccess.mockImplementation(async (_id, p) =>
      (p.departmentIds as number[] | undefined)?.includes(11)
        ? { ok: false, message: MSG, reason: 'missing_departments', missingDepartments: [{ id: 11, name: 'Phòng Sale' }] }
        : { ok: true, message: null, reason: null, missingDepartments: [] },
    );
    list.mockResolvedValue([]);
    renderDrawer();
    fireEvent.click(await screen.findByRole('button', { name: /Thêm người giám sát/ }));
    const dialog = (await screen.findByText('Thêm người giám sát', { selector: '.ant-modal-title' })).closest('.ant-modal') as HTMLElement;
    fireEvent.mouseDown(within(dialog).getByLabelText('Người giám sát'));
    fireEvent.click((await screen.findAllByText('Lương Yến Thư')).at(-1)!);
    fireEvent.click(within(dialog).getByRole('radio', { name: 'Theo phòng ban' }));
    await pick('Phòng ban', 'Phòng Sale');

    expect(await within(dialog).findByText(MSG)).toBeTruthy();
    await waitFor(() => expect(checkAccess).toHaveBeenLastCalledWith(2, { scope: 'departments', departmentIds: [11], userIds: undefined }));
    const save = within(dialog).getByRole('button', { name: 'Lưu' });
    expect((save as HTMLButtonElement).disabled).toBe(true);
    await act(async () => fireEvent.click(save));
    expect(upsert).not.toHaveBeenCalled();

    // Tạm dừng nhận thông báo -> cho lưu (sửa quyền sau)
    fireEvent.click(within(dialog).getByRole('switch'));
    await waitFor(() => expect(within(dialog).queryByText(MSG)).toBeNull());
    expect((within(dialog).getByRole('button', { name: 'Lưu' }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('đủ quyền -> không cảnh báo, lưu bình thường', async () => {
    list.mockResolvedValue([]);
    renderDrawer();
    fireEvent.click(await screen.findByRole('button', { name: /Thêm người giám sát/ }));
    const dialog = (await screen.findByText('Thêm người giám sát', { selector: '.ant-modal-title' })).closest('.ant-modal') as HTMLElement;
    fireEvent.mouseDown(within(dialog).getByLabelText('Người giám sát'));
    fireEvent.click((await screen.findAllByText('Lê Hoàng Tuấn')).at(-1)!);
    await waitFor(() => expect(checkAccess).toHaveBeenCalledWith(1, { scope: 'all', departmentIds: undefined, userIds: undefined }));
    expect(within(dialog).queryByRole('alert')).toBeNull();
    await act(async () => fireEvent.click(within(dialog).getByRole('button', { name: 'Lưu' })));
    await waitFor(() => expect(upsert).toHaveBeenCalledWith(1, expect.objectContaining({ scope: 'all' })));
  });
});
