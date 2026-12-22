import { describe, expect, it, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { App } from 'antd';

// Mutation giả: GIỮ request "đang chạy" (không gọi callback) để mô phỏng mạng chậm giữa 2 lần bấm.
const createMutate = vi.hoisted(() => vi.fn());

vi.mock('@/lib/stores/auth.store', () => ({
    useAuthStore: (sel: (s: { user: unknown }) => unknown) => sel({ user: { id: 5, role: 'employee' } }),
}));
vi.mock('@/lib/hooks/useMyPermissions', () => ({
    useMyPermissions: () => ({ can: () => false }),
}));
vi.mock('@/lib/hooks/usePeriodicTaskFeedbacks', () => ({
    usePeriodicTaskFeedbacks: () => ({ isLoading: false, data: [] }),
    useCreatePeriodicTaskFeedback: () => ({
        mutate: createMutate,
        isPending: false,
    }),
    useDeletePeriodicTaskFeedback: () => ({ mutate: vi.fn(), isPending: false }),
    useUpdatePeriodicTaskFeedback: () => ({ mutate: vi.fn(), isPending: false }),
    usePeriodicTaskFeedbackEdits: () => ({ isLoading: false, data: [] }),
}));

import { TaskFeedbackModal } from './TaskFeedbackModal';

const mount = () =>
    render(
        <App>
            <TaskFeedbackModal task={{ id: 1, title: 'T' }} open onClose={() => {}} />
        </App>,
    );

describe('TaskFeedbackModal - C-TASK-12 gửi trùng khi thao tác nhanh', () => {
    beforeEach(() => {
        document.body.innerHTML = '';
        createMutate.mockReset();
    });

    it('Enter 2 lần + bấm Gửi khi request đầu CHƯA xong -> chỉ gửi 1 feedback', () => {
        mount();
        const box = screen.getByPlaceholderText('Nhập feedback cho Task này...');
        fireEvent.change(box, { target: { value: 'Đã xong phần A' } });
        fireEvent.keyDown(box, {
            key: 'Enter',
            code: 'Enter',
            keyCode: 13,
            charCode: 13,
        });
        fireEvent.keyDown(box, {
            key: 'Enter',
            code: 'Enter',
            keyCode: 13,
            charCode: 13,
        });
        fireEvent.click(screen.getByRole('button', { name: /Gửi/ }));
        expect(createMutate).toHaveBeenCalledTimes(1);
        expect(createMutate.mock.calls[0][0]).toEqual({
            taskId: 1,
            content: 'Đã xong phần A',
        });
    });

    it('request đầu xong (onSettled) -> gửi tiếp được feedback mới', () => {
        mount();
        const box = screen.getByPlaceholderText('Nhập feedback cho Task này...');
        fireEvent.change(box, { target: { value: 'Lần 1' } });
        fireEvent.keyDown(box, {
            key: 'Enter',
            code: 'Enter',
            keyCode: 13,
            charCode: 13,
        });
        expect(createMutate).toHaveBeenCalledTimes(1);
        // Kết thúc lượt 1 (thành công hay lỗi đều gọi onSettled).
        createMutate.mock.calls[0][1].onSettled();
        fireEvent.keyDown(box, {
            key: 'Enter',
            code: 'Enter',
            keyCode: 13,
            charCode: 13,
        });
        expect(createMutate).toHaveBeenCalledTimes(2);
    });
});
