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

    it('chuỗi có cạnh -> dựng cây: nhãn Cha/Tổ tiên/Con/Cháu/Đang xem tính theo Task đang xem, con của cha khác không bị gắn nhãn', async () => {
        const user = userEvent.setup();
        // 1 -> 2 -> 4 ; 1 -> 3   (đang xem Task 2: cha=1, con=4, 3 là anh em -> không nhãn)
        const treeChain = {
            chainId: 1,
            color: '#9254de',
            memberIds: [1, 2, 4, 3],
            index: 1,
            edges: [
                { parentTaskId: 1, childTaskId: 2 },
                { parentTaskId: 2, childTaskId: 4 },
                { parentTaskId: 1, childTaskId: 3 },
            ],
        };
        const t: Record<number, never> = {
            1: { title: 'Tuần A', periodStartDate: '2026-11-30', periodType: 'weekly' } as never,
            2: { title: 'Ngày B', periodStartDate: '2026-12-01', periodType: 'daily' } as never,
            3: { title: 'Ngày C', periodStartDate: '2026-12-02', periodType: 'daily' } as never,
            4: { title: 'Giờ D', periodStartDate: '2026-12-01', periodType: 'daily' } as never,
        };
        render(<TaskChainBadge chain={treeChain} currentTaskId={2} resolveTask={(id) => t[id]} />);
        await user.hover(screen.getByText('3'));
        expect(await screen.findByText('Đang xem')).toBeInTheDocument();
        expect(screen.getByText('Cha')).toBeInTheDocument();
        expect(screen.getByText('Con')).toBeInTheDocument();
        expect(screen.queryByText('Tổ tiên')).toBeNull();
        expect(screen.queryByText('Cháu')).toBeNull();
        expect(screen.getByText(/1 cha\/tổ tiên · 1 con\/cháu/)).toBeInTheDocument();
    });
});
