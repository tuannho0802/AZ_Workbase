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

    it('chuỗi có cạnh -> dựng cây KHÔNG nhãn Cha/Con; Task cha chữ đậm + to hơn Task lá; Task đang xem có ghi chú', async () => {
        const user = userEvent.setup();
        // 1 -> 2 -> 4 ; 1 -> 3   (1 và 2 là Task cha; 3, 4 là lá)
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
        expect(await screen.findByText('Tuần A')).toHaveStyle({ fontWeight: '700', fontSize: '14px' });
        expect(screen.getByText('Ngày B')).toHaveStyle({ fontWeight: '700' }); // vừa đang xem vừa là cha -> vẫn đậm
        expect(screen.getByText('Ngày C')).toHaveStyle({ fontWeight: '400', fontSize: '12.5px' });
        expect(screen.getByText('Giờ D')).toHaveStyle({ fontWeight: '400' });
        expect(screen.queryByText('Cha')).toBeNull();
        expect(screen.queryByText('Con')).toBeNull();
        expect(screen.queryByText('Đang xem')).toBeNull();
        expect(screen.queryByText(/cha\/tổ tiên/)).toBeNull();
        expect(screen.getByText(/đang xem/)).toBeInTheDocument();
    });

    it('Task thuộc chuỗi nhưng bị bộ lọc ẩn (chỉ có trong nodes từ BE) vẫn hiện đúng tiêu đề, badge vẫn đếm đủ', async () => {
        const user = userEvent.setup();
        const chain = {
            chainId: 1,
            color: '#9254de',
            memberIds: [1, 2, 3],
            index: 0,
            edges: [
                { parentTaskId: 1, childTaskId: 2 },
                { parentTaskId: 1, childTaskId: 3 },
            ],
        };
        // Chỉ Task 1 (Tuần) đang hiển thị; 2,3 lấy từ `nodes`.
        const nodes: Record<number, never> = {
            1: { title: 'Tuần A', periodStartDate: '2026-11-30', periodType: 'weekly' } as never,
            2: { title: 'Ngày B', periodStartDate: '2026-12-01', periodType: 'daily', primaryAssignee: { id: 5, name: 'Lan' } } as never,
            3: { title: 'Ngày C', periodStartDate: '2026-12-02', periodType: 'daily', primaryAssignee: null } as never,
        };
        render(<TaskChainBadge chain={chain} currentTaskId={1} resolveTask={(id) => nodes[id]} />);
        await user.hover(screen.getByText('2')); // 2 Task còn lại trong chuỗi
        expect(await screen.findByText('Ngày B')).toBeInTheDocument();
        expect(screen.getByText('Ngày C')).toBeInTheDocument();
        expect(screen.queryByText(/Công việc #/)).toBeNull();
    });
});
