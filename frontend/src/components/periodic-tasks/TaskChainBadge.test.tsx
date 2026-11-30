import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { TaskChainBadge } from './TaskTitlePill';

const chain = { chainId: 1, color: '#9254de', memberIds: [1, 2, 3], index: 0 };
const tasks: Record<number, never> = {
    1: { title: 'Việc cha', periodStartDate: '2026-09-21', primaryAssignee: { id: 1, name: 'Hoàng Tuấn' }, secondaryAssignees: [{ id: 2, name: 'Lư Ngọc' }, { id: 3, name: 'Yến Thư' }] } as never,
    2: { title: 'Việc con', periodStartDate: '2026-09-21', primaryAssignee: { id: 2, name: 'Lư Ngọc' }, secondaryAssignees: [] } as never,
};

describe('TaskChainBadge - Chuỗi liên kết hiện Phụ trách chính/phụ', () => {
    it('mỗi thành viên có dòng "Chính: ... · Phụ: ..."; chưa tra được Task thì không hiện người phụ trách', async () => {
        const user = userEvent.setup();
        render(<TaskChainBadge chain={chain} currentTaskId={1} resolveTask={(id) => tasks[id]} />);
        await user.hover(screen.getByText('2'));
        expect(await screen.findByText(/Chính: Hoàng Tuấn/)).toHaveTextContent('Phụ: Lư Ngọc, Yến Thư');
        expect(screen.getByText(/Chính: Lư Ngọc$/)).toBeInTheDocument(); // Task con không có phụ trách phụ -> không có "Phụ:"
        expect(screen.getByText(/Công việc #3/).textContent).not.toMatch(/Chính:/);
    });
});
