import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { PeriodicTask } from '@/lib/api/periodic-tasks.api';

const opened = vi.hoisted(() => ({ task: null as null | { id: number } }));
vi.mock('./TaskFeedbackContext', () => ({ useOpenTaskFeedback: () => (t: { id: number }) => (opened.task = t) }));
vi.mock('./TaskFeedbackModal', () => ({ TaskFeedbackModal: () => null }));

import { TaskFeedbackButton } from './TaskFeedbackButton';

const task = (extra: Partial<PeriodicTask>) => ({ id: 3, title: 'K', ...extra }) as unknown as PeriodicTask;

describe('TaskFeedbackButton (Kanban/Lịch)', () => {
    it('hiện số feedback trên icon và bấm mở Modal Feedback của trang', async () => {
        render(<TaskFeedbackButton task={task({ feedbackCount: 4, latestFeedbacks: [] })} />);
        const btn = screen.getByRole('button', { name: 'Feedback (4)' });
        expect(screen.getByText('4')).toBeInTheDocument();
        await userEvent.click(btn);
        expect(opened.task).toMatchObject({ id: 3 });
    });

    it('chưa có feedback -> không hiện số (Badge 0 ẩn)', () => {
        render(<TaskFeedbackButton task={task({ feedbackCount: 0 })} />);
        expect(screen.getByRole('button', { name: 'Feedback (0)' })).toBeInTheDocument();
        expect(screen.queryByText('0')).toBeNull();
    });
});
