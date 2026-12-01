import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { App } from 'antd';

const state = vi.hoisted(() => ({ me: { id: 5, role: 'admin' }, canHistory: false }));

vi.mock('@/lib/stores/auth.store', () => ({
    useAuthStore: (sel: (s: { user: unknown }) => unknown) => sel({ user: state.me }),
}));
vi.mock('@/lib/hooks/useMyPermissions', () => ({
    useMyPermissions: () => ({ can: (k: string) => k === 'periodic_tasks.feedback_history_view' && state.canHistory }),
}));
vi.mock('@/lib/hooks/usePeriodicTaskFeedbacks', () => {
    const mut = () => ({ mutate: vi.fn(), isPending: false });
    return {
        usePeriodicTaskFeedbacks: () => ({
            isLoading: false,
            data: [
                { id: 2, taskId: 1, content: 'của người khác', createdAt: '2026-12-01T10:00:00Z', updatedAt: '2026-12-01T10:00:00Z', editCount: 2, editedAt: '2026-12-01T10:05:00Z', user: { id: 9, name: 'B', deleted: false } },
                { id: 1, taskId: 1, content: 'của tôi', createdAt: '2026-12-01T09:00:00Z', updatedAt: '2026-12-01T09:00:00Z', editCount: 0, editedAt: null, user: { id: 5, name: 'Tôi', deleted: false } },
            ],
        }),
        useCreatePeriodicTaskFeedback: mut,
        useDeletePeriodicTaskFeedback: mut,
        useUpdatePeriodicTaskFeedback: mut,
        usePeriodicTaskFeedbackEdits: () => ({ isLoading: false, data: [] }),
    };
});

import { TaskFeedbackModal } from './TaskFeedbackModal';

const mount = () =>
    render(
        <App>
            <TaskFeedbackModal task={{ id: 1, title: 'T' }} open onClose={() => {}} />
        </App>,
    );

describe('TaskFeedbackModal - sửa & lịch sử sửa', () => {
    beforeEach(() => {
        document.body.innerHTML = '';
    });

    it('nút Sửa CHỈ ở feedback của chính mình - kể cả khi là Admin', () => {
        state.me = { id: 5, role: 'admin' };
        mount();
        expect(screen.getAllByRole('button', { name: 'Sửa feedback' })).toHaveLength(1);
    });

    it('feedback đã sửa: có quyền xem lịch sử -> nhãn "Đã sửa (2)" bấm được; không quyền -> chỉ "Đã sửa"', () => {
        state.canHistory = true;
        const { unmount } = mount();
        expect(screen.getByText('Đã sửa (2)')).toBeInTheDocument();
        unmount();
        document.body.innerHTML = '';
        state.canHistory = false;
        mount();
        expect(screen.queryByText('Đã sửa (2)')).toBeNull();
        expect(screen.getByText('Đã sửa')).toBeInTheDocument();
    });
});
