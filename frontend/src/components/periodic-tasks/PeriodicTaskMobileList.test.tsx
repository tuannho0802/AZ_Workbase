import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import type { PeriodicTask } from '@/lib/api/periodic-tasks.api';
import { PeriodicTaskMobileList } from './PeriodicTaskMobileList';

vi.mock('./TaskActionsBar', () => ({ TaskActionsBar: ({ task }: { task: PeriodicTask }) => <span data-testid={`act-${task.id}`} /> }));

const mk = (id: number, aid: number, name: string, extra: Partial<PeriodicTask> = {}) =>
    ({
        id,
        title: `Việc ${id}`,
        description: null,
        note: null,
        color: null,
        isLocked: false,
        overdueMarkedAt: null,
        periodStartDate: '2026-11-26',
        periodEndDate: '2099-11-26',
        primaryAssigneeId: aid,
        primaryAssignee: { id: aid, name },
        status: { id: 1, code: 'doing', name: 'Đang làm', color: '#52c41a', isDoneState: false },
        productLink: null,
        ...extra,
    }) as unknown as PeriodicTask;

const noop = () => {};
const props = { canEdit: false, canEditLocked: false, canApprove: true, canDelete: true, onLink: noop, onChecklist: noop, onAudit: noop, onEdit: noop, onLock: noop, onUnlock: noop, onDelete: noop, isUnlocking: () => false };

describe('PeriodicTaskMobileList', () => {
    it('mỗi Task 1 thẻ có nút thao tác; groupByAssignee gom 1 thanh tên cho mỗi người kèm số đã xong/tổng', () => {
        const done = { id: 9, code: 'done', name: 'Hoàn thành', color: '#0050b3', isDoneState: true } as PeriodicTask['status'];
        render(<PeriodicTaskMobileList {...props} groupByAssignee tasks={[mk(1, 1, 'Lư Ngọc'), mk(2, 1, 'Lư Ngọc', { status: done }), mk(3, 2, 'Yến Thư')]} />);
        expect([1, 2, 3].every((i) => screen.getByTestId(`act-${i}`))).toBe(true);
        expect(screen.getAllByText('LƯ NGỌC')).toHaveLength(1);
        expect(screen.getByText('1/2')).toBeInTheDocument();
        expect(screen.getByText('YẾN THƯ')).toBeInTheDocument();
    });
    it('không gom nhóm: hiện tên người phụ trách ngay trong từng thẻ', () => {
        render(<PeriodicTaskMobileList {...props} tasks={[mk(1, 1, 'Lư Ngọc'), mk(2, 2, 'Yến Thư')]} />);
        expect(screen.getByText('LƯ NGỌC')).toBeInTheDocument();
        expect(screen.getByText('YẾN THƯ')).toBeInTheDocument();
    });
    it('link hợp lệ -> thẻ <a>; javascript: -> không có href; chỉ-đọc mà không có link/ghi chú -> ẩn dòng đó', () => {
        render(
            <PeriodicTaskMobileList
                {...props}
                tasks={[mk(1, 1, 'A', { productLink: 'https://drive.google.com/x/TAP_13.mp4', note: 'ghi chú A' }), mk(2, 1, 'A', { productLink: 'javascript:alert(1)' }), mk(3, 1, 'A')]}
            />,
        );
        expect(screen.getAllByRole('link')).toHaveLength(1);
        expect(screen.getByRole('link', { name: 'TAP_13.mp4' })).toHaveAttribute('href', 'https://drive.google.com/x/TAP_13.mp4');
        expect(screen.getByText('ghi chú A')).toBeInTheDocument();
        expect(screen.getAllByText('Link sản phẩm')).toHaveLength(2); // Task 3 không link -> ẩn dòng
        expect(screen.getAllByText('Ghi chú')).toHaveLength(1);
    });
    it('Task đã xong -> nhãn Đã xong + giờ hoàn thành', () => {
        const done = { id: 9, code: 'done', name: 'Hoàn thành', color: '#0050b3', isDoneState: true } as PeriodicTask['status'];
        render(<PeriodicTaskMobileList {...props} tasks={[mk(1, 1, 'A', { status: done, completedAt: '2020-11-30T10:59:00' })]} />);
        expect(screen.getByText('Đã xong · 10:59 30/11')).toBeInTheDocument();
    });
});
