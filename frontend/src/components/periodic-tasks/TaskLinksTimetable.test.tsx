import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { TaskLinksTimetable } from './TaskLinksTimetable';
import type { PeriodicTask } from '@/lib/api/periodic-tasks.api';

const mk = (id: number, title: string, start: string, end: string, periodType: 'daily' | 'weekly' = 'daily') =>
    ({
        id,
        title,
        periodType,
        periodStartDate: start,
        periodEndDate: end,
        color: null,
        status: { id: 1, code: 'x', name: 'Hoàn thành', color: 'green', isDoneState: true },
        primaryAssignee: { id: 1, name: 'Lương Yến Thư' },
    }) as unknown as PeriodicTask;

describe('TaskLinksTimetable', () => {
    it('xếp Task theo ngày bắt đầu, hiện đủ khoảng kỳ và gọi onOpenTask', () => {
        const onOpen = vi.fn();
        render(
            <TaskLinksTimetable
                onOpenTask={onOpen}
                tasks={[
                    mk(1, 'TASK NGÀY 3/12', '2026-12-03', '2026-12-03'),
                    mk(2, 'TUẦN 30/11', '2026-11-30', '2026-12-06', 'weekly'),
                ]}
            />,
        );
        expect(screen.getByText('TUẦN 30/11 - 06/12/2026')).toBeTruthy();
        expect(screen.getByText('30/11 - 06/12/2026')).toBeTruthy();
        fireEvent.click(screen.getByText('TASK NGÀY 3/12'));
        expect(onOpen).toHaveBeenCalledWith(expect.objectContaining({ id: 1 }));
    });
});
