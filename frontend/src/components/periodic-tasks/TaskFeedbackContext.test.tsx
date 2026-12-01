import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from 'antd';
import type { PeriodicTask } from '@/lib/api/periodic-tasks.api';

vi.mock('@/lib/stores/auth.store', () => ({ useAuthStore: (sel: (s: { user: unknown }) => unknown) => sel({ user: { id: 5, role: 'manager' } }) }));
vi.mock('@/lib/hooks/useMyPermissions', () => ({ useMyPermissions: () => ({ can: () => false }) }));
vi.mock('@/lib/hooks/usePeriodicTaskFeedbacks', () => {
    const mut = () => ({ mutate: vi.fn(), isPending: false });
    return {
        usePeriodicTaskFeedbacks: () => ({ isLoading: false, data: [] }),
        useCreatePeriodicTaskFeedback: mut,
        useDeletePeriodicTaskFeedback: mut,
        useUpdatePeriodicTaskFeedback: mut,
        usePeriodicTaskFeedbackEdits: () => ({ isLoading: false, data: [] }),
    };
});

import { TaskFeedbackProvider } from './TaskFeedbackContext';
import { TaskFeedbackCell } from './TaskFeedbackCell';

const task = { id: 1, title: 'Việc A', feedbackCount: 0, latestFeedbacks: [] } as unknown as PeriodicTask;

describe('TaskFeedbackProvider', () => {
    it('Modal giữ ở cấp trang: bảng tải lại (ô bị unmount) thì Modal VẪN mở', async () => {
        const ui = (showTable: boolean) => (
            <App>
                <TaskFeedbackProvider limit={2}>{showTable ? <TaskFeedbackCell task={task} /> : <div>Đang tải…</div>}</TaskFeedbackProvider>
            </App>
        );
        const { rerender } = render(ui(true));
        await userEvent.click(screen.getByRole('button', { name: /Thêm feedback/ }));
        expect(await screen.findByText('Feedback - "Việc A"')).toBeInTheDocument();

        rerender(ui(false)); // mô phỏng danh sách refetch -> bảng thay bằng khung chờ
        expect(screen.getByText('Feedback - "Việc A"')).toBeInTheDocument();
    });
});
