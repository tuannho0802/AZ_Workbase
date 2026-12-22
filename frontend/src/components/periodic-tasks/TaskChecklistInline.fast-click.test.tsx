import { describe, expect, it, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { App } from 'antd';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

// Mutation giả: request "đang chạy" không tự kết thúc (mô phỏng mạng chậm giữa các lần bấm).
const state = vi.hoisted(() => ({
    updateMutate: vi.fn(),
    addMutate: vi.fn(),
    update: {
        isPending: false,
        variables: undefined as undefined | { itemId: number },
    },
}));

vi.mock('@/lib/hooks/usePeriodicTaskChecklistItems', () => ({
    useTaskChecklistPage: () => ({
        isLoading: false,
        data: {
            data: [
                {
                    id: 1,
                    taskId: 10,
                    content: 'Mục 1',
                    isDone: false,
                    position: 0,
                    createdById: 5,
                    createdAt: '2026-12-01T01:00:00Z',
                    updatedAt: '2026-12-01T01:00:00Z',
                },
                {
                    id: 2,
                    taskId: 10,
                    content: 'Mục 2',
                    isDone: false,
                    position: 1,
                    createdById: 5,
                    createdAt: '2026-12-01T01:00:00Z',
                    updatedAt: '2026-12-01T01:00:00Z',
                },
            ],
            total: 2,
            done: 0,
        },
    }),
    useLinkedChildrenChecklistPage: () => ({ data: { total: 0, done: 0 } }),
    useAddTaskChecklistItem: () => ({
        mutate: state.addMutate,
        isPending: false,
    }),
    useUpdateTaskChecklistItem: () => ({
        mutate: state.updateMutate,
        ...state.update,
    }),
    useRemoveTaskChecklistItem: () => ({ mutate: vi.fn(), isPending: false }),
}));
vi.mock('@/lib/hooks/useChecklistTickGuard', () => ({
    // Không có hộp thoại xác nhận: chạy thẳng thao tác.
    useChecklistTickGuard: () => ({
        guardTick: (_t: unknown, _i: unknown, run: () => void) => run(),
        guardAdd: (_t: unknown, run: (reopen?: boolean) => void) => run(),
        markTaskStatusAfterTick: vi.fn(),
        markTaskReopened: vi.fn(),
    }),
}));
vi.mock('@/lib/hooks/useUsers', () => ({
    useUsersList: () => ({ users: [] }),
}));
vi.mock('@/lib/hooks/useRoleColorMap', () => ({
    useRoleColorMap: () => ({ getRoleColor: () => 'blue' }),
}));
vi.mock('@/app/(dashboard)/attendance-device/UserMiniCard', () => ({
    UserMiniCard: () => null,
}));

import { TaskChecklistInline } from './TaskChecklistInline';

const mount = () =>
    render(
        <QueryClientProvider client={new QueryClient()}>
            <App>
                <TaskChecklistInline taskId={10} canEdit onOpenFull={() => {}} defaultCollapsed={false} />
            </App>
        </QueryClientProvider>,
    );

describe('TaskChecklistInline - C-TASK-13 thao tác nhanh', () => {
    beforeEach(() => {
        document.body.innerHTML = '';
        state.updateMutate.mockReset();
        state.addMutate.mockReset();
        state.update = { isPending: false, variables: undefined };
    });

    it('double-click checkbox khi request tick đầu CHƯA xong -> chỉ gửi 1 lần', () => {
        mount();
        const [first] = screen.getAllByRole('checkbox');
        fireEvent.click(first);
        fireEvent.click(first);
        expect(state.updateMutate).toHaveBeenCalledTimes(1);
        expect(state.updateMutate.mock.calls[0][0]).toMatchObject({
            taskId: 10,
            itemId: 1,
            data: { isDone: true },
        });
    });

    it('tick item khác không bị chặn bởi item đang lưu; lưu xong (onSettled) thì tick lại được', () => {
        mount();
        const [first, second] = screen.getAllByRole('checkbox');
        fireEvent.click(first);
        fireEvent.click(second);
        expect(state.updateMutate).toHaveBeenCalledTimes(2);
        state.updateMutate.mock.calls[0][1].onSettled();
        fireEvent.click(first);
        expect(state.updateMutate).toHaveBeenCalledTimes(3);
    });

    it('item đang lưu (isPending + variables.itemId) -> checkbox của item đó bị khoá', () => {
        state.update = { isPending: true, variables: { itemId: 1 } };
        mount();
        const [first, second] = screen.getAllByRole('checkbox');
        expect(first).toBeDisabled();
        expect(second).not.toBeDisabled();
    });

    it('Enter 2 lần khi thêm item (request đầu chưa xong) -> chỉ tạo 1 item', () => {
        mount();
        const box = screen.getByPlaceholderText('Thêm checklist item mới...');
        fireEvent.change(box, { target: { value: 'Việc mới' } });
        fireEvent.keyDown(box, {
            key: 'Enter',
            code: 'Enter',
            keyCode: 13,
            charCode: 13,
        });
        fireEvent.keyDown(box, {
            key: 'Enter',
            code: 'Enter',
            keyCode: 13,
            charCode: 13,
        });
        expect(state.addMutate).toHaveBeenCalledTimes(1);
    });
});
