import { describe, expect, it, vi } from 'vitest';
import { render } from '@testing-library/react';
import dayjs from 'dayjs';
import { PeriodicTasksCalendarView } from './PeriodicTasksCalendarView';
import type { PeriodicTask } from '@/lib/api/periodic-tasks.api';

vi.mock('@/lib/hooks/useIsMobile', () => ({ useIsMobile: () => true }));
vi.mock('./TaskFeedbackButton', () => ({ TaskFeedbackButton: () => null }));

const today = dayjs().format('YYYY-MM-DD');
const task = {
    id: 1,
    title: 'Đăng 3 video',
    periodType: 'daily',
    periodStartDate: today,
    periodEndDate: today,
    status: { id: 1, name: 'Hoàn thành', color: 'green' },
    primaryAssigneeId: 2,
    primaryAssignee: { id: 2, name: 'An' },
} as unknown as PeriodicTask;

describe('PeriodicTasksCalendarView - lịch mini (mobile)', () => {
    it('mỗi ô ngày chỉ hiện số ngày 1 lần; ngày có Công việc có chấm đánh dấu', () => {
        const { container } = render(<PeriodicTasksCalendarView tasks={[task]} />);
        const cells = [...container.querySelectorAll('td.ant-picker-cell-in-view')];
        expect(cells.length).toBeGreaterThan(27);
        for (const td of cells) {
            // Trước đây: số ngày của antd + số ngày lần 2 (originNode trả lại trong cellRender, nằm ở `-date-content`).
            expect(td.querySelectorAll('.ant-picker-cell-inner')).toHaveLength(1);
            expect(td.querySelector('.ant-picker-calendar-date-content')?.textContent ?? '').not.toMatch(/\d/);
        }
        const marked = cells.filter((td) => td.querySelector('.ant-picker-calendar-date-content span'));
        expect(marked).toHaveLength(1);
    });
});
