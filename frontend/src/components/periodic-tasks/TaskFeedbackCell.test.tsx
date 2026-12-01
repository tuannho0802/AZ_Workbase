import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import type { PeriodicTask } from '@/lib/api/periodic-tasks.api';
import { TaskFeedbackCell } from './TaskFeedbackCell';
import { TaskFeedbackLimitContext } from './TaskFeedbackContext';

const fb = (id: number, name: string, content: string) => ({
    id,
    taskId: 1,
    content,
    createdAt: '2026-12-01T09:00:00.000Z',
    updatedAt: '2026-12-01T09:00:00.000Z',
    user: { id, name, deleted: false },
});
const task = (extra: Partial<PeriodicTask>) => ({ id: 1, title: 'Clip', ...extra }) as unknown as PeriodicTask;

describe('TaskFeedbackCell', () => {
    it('chưa có feedback -> nhãn trống + nút thêm', () => {
        render(<TaskFeedbackCell task={task({ feedbackCount: 0, latestFeedbacks: [] })} />);
        expect(screen.getByText('Chưa có feedback')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: /Thêm feedback/ })).toBeInTheDocument();
    });

    it('chỉ hiện N feedback gần nhất theo bộ lọc + "Xem tất cả (tổng)"', () => {
        const t = task({ feedbackCount: 7, latestFeedbacks: [fb(3, 'Mentor A', 'Cắt intro'), fb(2, 'Sếp B', 'Đổi nhạc'), fb(1, 'C', 'cũ')] });
        render(
            <TaskFeedbackLimitContext.Provider value={2}>
                <TaskFeedbackCell task={t} />
            </TaskFeedbackLimitContext.Provider>,
        );
        expect(screen.getByText('Cắt intro')).toBeInTheDocument();
        expect(screen.getByText('Đổi nhạc')).toBeInTheDocument();
        expect(screen.queryByText('cũ')).toBeNull();
        expect(screen.getByText('Mentor A')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: /Xem tất cả \(7\)/ })).toBeInTheDocument();
    });
});
