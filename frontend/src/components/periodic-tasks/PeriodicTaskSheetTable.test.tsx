import { describe, it, expect, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { PeriodicTask } from '@/lib/api/periodic-tasks.api';
import { PeriodicTaskSheetTable } from './PeriodicTaskSheetTable';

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
const props = { canEdit: true, canEditLocked: true, canApprove: true, canDelete: true, onLink: noop, onChecklist: noop, onAudit: noop, onEdit: noop, onLock: noop, onUnlock: noop, onDelete: noop, isUnlocking: () => false };

describe('PeriodicTaskSheetTable', () => {
    it('gộp ô TÊN theo người, hiện tiến độ, link từ productLink và nút thao tác từng dòng', () => {
        const { container } = render(
            <PeriodicTaskSheetTable
                {...props}
                tasks={[mk(1, 1, 'Lư Ngọc'), mk(2, 1, 'Lư Ngọc', { productLink: 'https://drive.google.com/x/TAP_13.mp4', note: 'ghi chú A' }), mk(3, 2, 'Yến Thư')]}
            />,
        );
        expect(container.querySelectorAll('td[rowspan="2"]')).toHaveLength(1); // Lư Ngọc 2 dòng gộp
        expect(screen.getByText('LƯ NGỌC')).toBeInTheDocument();
        expect(screen.getByText('YẾN THƯ')).toBeInTheDocument();
        expect(screen.getAllByText('Đang làm')).toHaveLength(3);
        expect(screen.getByRole('link', { name: 'TAP_13.mp4' })).toHaveAttribute('href', 'https://drive.google.com/x/TAP_13.mp4');
        expect(screen.getByText('ghi chú A')).toBeInTheDocument();
        expect([1, 2, 3].every((i) => screen.getByTestId(`act-${i}`))).toBe(true);
        expect(screen.getAllByText('26/11/2026')).toHaveLength(3);
    });
    it('người phụ trách đã xoá -> ô TÊN vẫn hiện tên + Tag \"Đã xoá\"; người còn hoạt động thì không có Tag', () => {
        render(
            <PeriodicTaskSheetTable
                {...props}
                tasks={[mk(1, 113, 'Ngọc Anh', { primaryAssigneeDeleted: true }), mk(2, 2, 'Yến Thư')]}
            />,
        );
        expect(screen.getByText('NGỌC ANH')).toBeInTheDocument();
        expect(screen.queryByText('#113')).not.toBeInTheDocument();
        expect(screen.getAllByText('Đã xoá')).toHaveLength(1);
    });
    it('productLink: không có -> không hiện link; link không hợp lệ (javascript:) -> không render href', () => {
        render(<PeriodicTaskSheetTable {...props} tasks={[mk(1, 1, 'A'), mk(2, 1, 'A', { productLink: 'javascript:alert(1)' })]} />);
        expect(screen.queryAllByRole('link')).toHaveLength(0);
    });
    it('Task đã xong -> tình trạng "Đã xong"', () => {
        render(<PeriodicTaskSheetTable {...props} tasks={[mk(1, 1, 'A', { status: { id: 9, code: 'done', name: 'Hoàn thành', color: '#0050b3', isDoneState: true } as PeriodicTask['status'] })]} />);
        expect(screen.getByText('Đã xong')).toBeInTheDocument();
    });

    it('Đã xong có completedAt -> hiện giờ hoàn thành; không có -> chỉ nhãn', () => {
        const done = { id: 9, code: 'done', name: 'Hoàn thành', color: '#0050b3', isDoneState: true } as PeriodicTask['status'];
        render(<PeriodicTaskSheetTable {...props} tasks={[mk(1, 1, 'A', { status: done, completedAt: '2020-11-30T10:59:00' }), mk(2, 2, 'B', { status: done, completedAt: null })]} />);
        expect(screen.getAllByText('Đã xong')).toHaveLength(2);
        expect(screen.getByText('10:59 30/11')).toBeInTheDocument();
    });

    it('Đã xong thiếu completedAt (dữ liệu cũ) -> lấy giờ cập nhật gần nhất (updatedAt)', () => {
        const done = { id: 9, code: 'done', name: 'Hoàn thành', color: '#0050b3', isDoneState: true } as PeriodicTask['status'];
        render(<PeriodicTaskSheetTable {...props} tasks={[mk(1, 1, 'A', { status: done, completedAt: null, updatedAt: '2020-11-30T18:05:00' })]} />);
        expect(screen.getByText('18:05 30/11')).toBeInTheDocument();
    });

    describe('dayColumn (bảng chung có cột NGÀY)', () => {
        const tasks = [
            mk(1, 1, 'A', { periodStartDate: '2026-11-26' }),
            mk(2, 2, 'B', { periodStartDate: '2026-11-25', status: { id: 9, code: 'done', name: 'Hoàn thành', color: '#0050b3', isDoneState: true } as PeriodicTask['status'] }),
            mk(3, 1, 'A', { periodStartDate: '2026-11-25' }),
        ];
        it('mặc định (tắt) KHÔNG có cột NGÀY, vẫn có NGÀY THỰC HIỆN', () => {
            render(<PeriodicTaskSheetTable {...props} tasks={tasks} />);
            expect(screen.queryByRole('columnheader', { name: 'NGÀY' })).toBeNull();
            expect(screen.getByRole('columnheader', { name: 'NGÀY THỰC HIỆN' })).toBeInTheDocument();
        });
        it('bật: thêm cột NGÀY, bỏ NGÀY THỰC HIỆN, gộp dòng theo ngày tăng dần, đếm đã xong', () => {
            const { container } = render(<PeriodicTaskSheetTable {...props} tasks={tasks} dayColumn />);
            expect(screen.getByRole('columnheader', { name: 'NGÀY' })).toBeInTheDocument();
            expect(screen.queryByRole('columnheader', { name: 'NGÀY THỰC HIỆN' })).toBeNull();
            const dates = screen.getAllByText(/^\d{2}\/11\/2026$/).map((e) => e.textContent);
            // 25/11 (2 việc) đứng trước 26/11 (1 việc); chỉ in 1 lần/ngày (ô gộp) + deadline không trùng định dạng này vì 2099
            expect(dates).toEqual(['25/11/2026', '26/11/2026']);
            expect(container.querySelectorAll('td[rowspan="2"]').length).toBeGreaterThanOrEqual(1);
            expect(screen.getByText('1/2 đã xong')).toBeInTheDocument();
            expect([1, 2, 3].every((i) => screen.getByTestId(`act-${i}`))).toBe(true);
        });
    });

    describe('sửa nhanh ngay trên ô (onInlineSave)', () => {
        const statuses = [
            { id: 1, code: 'doing', name: 'Đang làm', color: '#52c41a', sortOrder: 2, isDoneState: false },
            { id: 2, code: 'todo', name: 'To-Do', color: '#faad14', sortOrder: 1, isDoneState: false },
        ] as never;
        const setup = (task: PeriodicTask, extra: Record<string, unknown> = {}) => {
            const onInlineSave = vi.fn().mockResolvedValue(true);
            render(<PeriodicTaskSheetTable {...props} tasks={[task]} statuses={statuses} onInlineSave={onInlineSave} {...extra} />);
            return onInlineSave;
        };

        it('không truyền onInlineSave -> không có ô sửa nhanh (bảng chỉ đọc như cũ)', () => {
            render(<PeriodicTaskSheetTable {...props} tasks={[mk(1, 1, 'A')]} />);
            expect(screen.queryByRole('button', { name: 'Sửa tên công việc' })).toBeNull();
            expect(screen.queryByRole('combobox')).toBeNull();
        });

        it('Tên và Mô tả sửa tách riêng: Enter lưu đúng field', async () => {
            const user = userEvent.setup();
            const task = mk(1, 1, 'A', { description: 'mô tả cũ' });
            const onInlineSave = setup(task);
            await user.click(screen.getByRole('button', { name: 'Sửa tên công việc' }));
            const title = screen.getByRole('textbox', { name: 'tên công việc' });
            await user.clear(title);
            await user.type(title, 'Tên mới{Enter}');
            await waitFor(() => expect(onInlineSave).toHaveBeenCalledWith(task, { title: 'Tên mới' }));

            await user.click(screen.getByRole('button', { name: 'Sửa mô tả' }));
            const desc = screen.getByRole('textbox', { name: 'mô tả' });
            await user.clear(desc);
            await user.type(desc, 'mô tả mới{Enter}');
            await waitFor(() => expect(onInlineSave).toHaveBeenCalledWith(task, { description: 'mô tả mới' }));
        });

        it('Tên không được để trống -> báo lỗi, không gọi lưu; Esc huỷ', async () => {
            const user = userEvent.setup();
            const onInlineSave = setup(mk(1, 1, 'A'));
            await user.click(screen.getByRole('button', { name: 'Sửa tên công việc' }));
            await user.clear(screen.getByRole('textbox', { name: 'tên công việc' }));
            await user.keyboard('{Enter}');
            expect(screen.getByText('Không được để trống')).toBeInTheDocument();
            await user.keyboard('{Escape}');
            expect(onInlineSave).not.toHaveBeenCalled();
            expect(screen.getByText('Việc 1')).toBeInTheDocument();
        });

        it('không đổi gì -> không gọi API', async () => {
            const user = userEvent.setup();
            const onInlineSave = setup(mk(1, 1, 'A', { note: 'giữ nguyên' }));
            await user.click(screen.getByRole('button', { name: 'Sửa ghi chú' }));
            await user.keyboard('{Enter}');
            expect(onInlineSave).not.toHaveBeenCalled();
        });

        it('Link sản phẩm: sai định dạng bị chặn; xoá trống gửi null; hợp lệ gửi nguyên chuỗi', async () => {
            const user = userEvent.setup();
            const task = mk(1, 1, 'A', { productLink: 'https://a.com/x.mp4' });
            const onInlineSave = setup(task);
            await user.click(screen.getByRole('button', { name: 'Sửa link sản phẩm' }));
            const input = screen.getByRole('textbox', { name: 'link sản phẩm' });
            await user.clear(input);
            await user.type(input, 'abc{Enter}');
            expect(screen.getByText(/phải bắt đầu bằng http/)).toBeInTheDocument();
            expect(onInlineSave).not.toHaveBeenCalled();

            await user.clear(input);
            await user.type(input, 'https://b.com/y{Enter}');
            await waitFor(() => expect(onInlineSave).toHaveBeenCalledWith(task, { productLink: 'https://b.com/y' }));

            await user.click(screen.getByRole('button', { name: 'Sửa link sản phẩm' }));
            await user.clear(screen.getByRole('textbox', { name: 'link sản phẩm' }));
            await user.keyboard('{Enter}');
            await waitFor(() => expect(onInlineSave).toHaveBeenLastCalledWith(task, { productLink: null }));
        });

        it('bấm vào link sản phẩm KHÔNG vào chế độ sửa', async () => {
            const user = userEvent.setup();
            setup(mk(1, 1, 'A', { productLink: 'https://a.com/x.mp4' }));
            await user.click(screen.getByRole('link', { name: 'x.mp4' }));
            expect(screen.queryByRole('textbox', { name: 'link sản phẩm' })).toBeNull();
        });

        it('lưu thất bại (false) -> ô giữ chế độ sửa để thử lại', async () => {
            const user = userEvent.setup();
            const onInlineSave = setup(mk(1, 1, 'A'));
            onInlineSave.mockResolvedValue(false);
            await user.click(screen.getByRole('button', { name: 'Sửa ghi chú' }));
            await user.type(screen.getByRole('textbox', { name: 'ghi chú' }), 'abc{Enter}');
            await waitFor(() => expect(onInlineSave).toHaveBeenCalled());
            expect(screen.getByRole('textbox', { name: 'ghi chú' })).toBeInTheDocument();
        });

        it('Task khoá mà thiếu quyền sửa khi khoá / không có quyền sửa -> chỉ đọc', () => {
            const { unmount } = render(
                <PeriodicTaskSheetTable {...props} canEditLocked={false} tasks={[mk(1, 1, 'A', { isLocked: true })]} statuses={statuses} onInlineSave={vi.fn()} />,
            );
            expect(screen.queryByRole('button', { name: 'Sửa tên công việc' })).toBeNull();
            expect(screen.queryByRole('combobox')).toBeNull();
            unmount();
            render(<PeriodicTaskSheetTable {...props} canEdit={false} tasks={[mk(2, 1, 'A')]} statuses={statuses} onInlineSave={vi.fn()} />);
            expect(screen.queryByRole('button', { name: 'Sửa tên công việc' })).toBeNull();
        });

        it('Tiến độ: Select đổi trạng thái gửi statusId', async () => {
            const user = userEvent.setup();
            const task = mk(1, 1, 'A', { status: { id: 1, code: 'doing', name: 'Đang làm', color: '#52c41a', isDoneState: false } as PeriodicTask['status'] });
            const onInlineSave = setup(task);
            await user.click(screen.getByRole('combobox', { name: 'Đổi tiến độ công việc' }));
            const option = await screen.findByText('To-Do', { selector: '.ant-select-item-option-content *' }).catch(() => screen.findByText('To-Do'));
            await user.click(option);
            await waitFor(() => expect(onInlineSave).toHaveBeenCalledWith(task, { statusId: 2 }));
        });

        it('Deadline & Ngày thực hiện: hiện ô chọn ngày/giờ với giá trị hiện tại (giờ mặc định 23:59)', () => {
            setup(mk(1, 1, 'A'));
            expect(screen.getByDisplayValue('26/11/2026')).toBeInTheDocument(); // Ngày thực hiện
            expect(screen.getByDisplayValue('26/11/2099')).toBeInTheDocument(); // Deadline
            expect(screen.getByDisplayValue('23:59')).toBeInTheDocument();
        });
    });

    it('Loại kỳ: Tag nhỏ dưới ngày (cột NGÀY khi Hiện dạng cột Ngày, cột NGÀY THỰC HIỆN khi tắt); ngày có nhiều loại kỳ -> kèm số + Tag từng Task', () => {
        const { unmount } = render(<PeriodicTaskSheetTable {...props} dayColumn tasks={[mk(1, 1, 'A', { periodType: 'weekly' })]} />);
        const day = screen.getByTestId('day-period-types');
        expect(day.textContent).toBe('Tuần');
        expect(screen.getAllByText('Tuần')).toHaveLength(1);
        unmount();

        const { unmount: u2 } = render(
            <PeriodicTaskSheetTable
                {...props}
                dayColumn
                tasks={[mk(1, 1, 'A', { periodType: 'weekly' }), mk(2, 1, 'A', { periodType: 'weekly' }), mk(3, 2, 'B', { periodType: 'daily' })]}
            />,
        );
        expect(screen.getByTestId('day-period-types').textContent).toBe('Ngày · 1Tuần · 2');
        expect(screen.getAllByText('Tuần')).toHaveLength(2);
        expect(screen.getAllByText('Ngày')).toHaveLength(1);
        u2();

        render(<PeriodicTaskSheetTable {...props} tasks={[mk(1, 1, 'A', { periodType: 'monthly' })]} />);
        expect(screen.queryByTestId('day-period-types')).toBeNull();
        expect(screen.getByText('Tháng')).toBeTruthy();
    });
});
