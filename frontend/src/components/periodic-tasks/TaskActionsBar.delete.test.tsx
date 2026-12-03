import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { App } from 'antd';

vi.mock('@/lib/hooks/usePeriodicTasks', () => ({
    useMarkPeriodicTaskOverdue: () => ({ mutateAsync: vi.fn(), isPending: false }),
    useUnmarkPeriodicTaskOverdue: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));

import { TaskActionsBar } from './TaskActionsBar';
import type { PeriodicTask } from '@/lib/api/periodic-tasks.api';

const task = { id: 1, title: 'T', isLocked: false, createdById: 5, primaryAssigneeId: 6, departmentId: 30 } as unknown as PeriodicTask;
const noop = () => {};
const bar = (canDelete: boolean | ((t: PeriodicTask) => boolean | string), onDelete = vi.fn()) => (
    <App>
        <TaskActionsBar
            task={task}
            canEdit={false}
            canEditLocked={false}
            canApprove={false}
            canDelete={canDelete}
            onLink={noop}
            onChecklist={noop}
            onAudit={noop}
            onEdit={noop}
            onLock={noop}
            onUnlock={noop}
            onDelete={onDelete}
        />
    </App>
);

describe('TaskActionsBar - nút Xoá theo phạm vi', () => {
    it('true -> nút Xoá bấm được', () => {
        const onDelete = vi.fn();
        render(bar(() => true, onDelete));
        fireEvent.click(screen.getByRole('button', { name: /Xoá/ }));
        expect(onDelete).toHaveBeenCalledWith(task);
    });
    it('chuỗi lý do -> nút Xoá MỜ (không bấm được), rê chuột thấy lý do', async () => {
        const onDelete = vi.fn();
        render(bar(() => 'Phạm vi xoá của bạn là "Của mình"', onDelete));
        const btn = screen.getByRole('button', { name: 'Xoá (không đủ phạm vi)' });
        expect(btn).toBeDisabled();
        fireEvent.mouseEnter(btn.parentElement as HTMLElement);
        expect(await screen.findByText('Phạm vi xoá của bạn là "Của mình"')).toBeInTheDocument();
        expect(onDelete).not.toHaveBeenCalled();
    });
    it('false (không có quyền xoá) -> ẩn hẳn nút', () => {
        render(bar(false));
        expect(screen.queryByRole('button', { name: /Xoá/ })).toBeNull();
    });
});
