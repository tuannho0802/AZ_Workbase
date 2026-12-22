import { describe, expect, it, vi, beforeEach } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { App } from 'antd';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

// Bước kiểm tra trùng SĐT là 1 request mạng chạy TRƯỚC `createMut.mutateAsync` -> giữ nó treo để mô phỏng mạng chậm.
// Giữ MỌI request đang treo để trả lời hết một lượt (bản lỗi gọi kiểm tra 2 lần -> cả 2 cùng đi tiếp tạo khách).
let pending: Array<(v: { hasDuplicate: boolean }) => void> = [];
const resolveCheck = (v: { hasDuplicate: boolean }) => {
    pending.forEach((r) => r(v));
    pending = [];
};
const checkDuplicateContact = vi.fn(
    () =>
        new Promise<{ hasDuplicate: boolean }>((r) => {
            pending.push(r);
        }),
);
const createMut = { isPending: false, mutateAsync: vi.fn().mockResolvedValue({ id: 1 }) };
const noteMut = { isPending: false, mutateAsync: vi.fn().mockResolvedValue({ id: 1 }) };

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock('@/lib/hooks/useMyPermissions', () => ({ useMyPermissions: () => ({ can: () => true, scope: () => 'all', isLoading: false }) }));
vi.mock('@/lib/hooks/useCustomerStatuses', () => ({ useCustomerStatuses: () => ({ statuses: [] }) }));
vi.mock('@/lib/hooks/useMediaSources', () => ({ useMediaSources: () => ({ sources: [{ name: 'Facebook' }] }) }));
vi.mock('@/lib/api/customers.api', () => ({ customersApi: { checkDuplicateContact: () => checkDuplicateContact(), deleteCustomer: vi.fn() } }));
vi.mock('@/lib/hooks/useFanpages', () => ({
    fanpageKeys: { all: ['fanpages'] },
    useCreateFanpageLead: () => createMut,
    useFanpageLeads: () => ({ leads: { data: [], total: 0, page: 1, limit: 10, totalPages: 0, customerScope: 'all' }, isLoading: false, isFetching: false }),
    useFanpageNotes: () => ({ notes: [], isLoading: false }),
    useCreateFanpageNote: () => noteMut,
    useUpdateFanpageNote: () => ({ isPending: false, mutateAsync: vi.fn() }),
    useDeleteFanpageNote: () => ({ isPending: false, mutateAsync: vi.fn() }),
}));

import { FanpageLeadsTab } from './FanpageLeadsTab';
import { FanpageNotesTab } from './FanpageNotesTab';
import type { Fanpage, FanpageFlags } from '@/lib/api/fanpages.api';

const page = { id: 5, name: 'Page A', archivedAt: null, platform: { id: 1, name: 'Facebook' } } as unknown as Fanpage;

const wrap = (ui: React.ReactElement) =>
    render(
        <QueryClientProvider client={new QueryClient()}>
            <App>{ui}</App>
        </QueryClientProvider>,
    );

beforeEach(() => {
    pending = [];
    checkDuplicateContact.mockClear();
    createMut.mutateAsync.mockClear();
    noteMut.mutateAsync.mockClear();
});

describe('Bấm đúp khi đang kiểm tra trùng SĐT (mạng chậm) chỉ tạo 1 khách', () => {
    it('FanpageLeadsTab: bấm "Thêm khách" 2 lần trong lúc chờ kiểm tra trùng -> chỉ 1 lần kiểm tra + 1 lần tạo', async () => {
        wrap(<FanpageLeadsTab fanpage={page} />);
        fireEvent.click(screen.getByRole('button', { name: /Thêm khách/ }));
        fireEvent.change(await screen.findByPlaceholderText('Nguyễn Văn A'), { target: { value: 'Khách A' } });
        fireEvent.change(screen.getByPlaceholderText('0912345678'), { target: { value: '0912345678' } });

        const ok = () => screen.getAllByRole('button', { name: /Thêm khách/ }).at(-1) as HTMLElement;
        fireEvent.click(ok());
        await waitFor(() => expect(checkDuplicateContact).toHaveBeenCalledTimes(1));
        fireEvent.click(ok()); // bấm lần 2 khi request kiểm tra trùng còn treo
        await new Promise((r) => setTimeout(r, 30));
        await act(async () => resolveCheck({ hasDuplicate: false }));

        await waitFor(() => expect(createMut.mutateAsync).toHaveBeenCalled());
        await new Promise((r) => setTimeout(r, 30));
        expect(checkDuplicateContact).toHaveBeenCalledTimes(1);
        expect(createMut.mutateAsync).toHaveBeenCalledTimes(1);
    });

    it('FanpageNotesTab: ghi chú kèm khách, bấm "Thêm ghi chú" 2 lần trong lúc chờ kiểm tra trùng -> chỉ 1 ghi chú', async () => {
        const flags = { canEdit: true, canDelete: true, canManageNotes: true, canDeleteNotes: true, canManageMetrics: false, canExport: false } as FanpageFlags;
        wrap(<FanpageNotesTab fanpageId={5} flags={flags} canCreateLead platformName="Facebook" />);
        fireEvent.change(screen.getAllByRole('textbox')[0], { target: { value: 'Ghi chú 1' } });
        fireEvent.click(screen.getByText(/Thêm khách hàng từ ghi chú này/));
        fireEvent.change(await screen.findByPlaceholderText('Nguyễn Văn A'), { target: { value: 'Khách A' } });
        fireEvent.change(screen.getByPlaceholderText('0912345678'), { target: { value: '0912345678' } });

        const btn = () => screen.getByRole('button', { name: /Thêm ghi chú/ });
        fireEvent.click(btn());
        await waitFor(() => expect(checkDuplicateContact).toHaveBeenCalledTimes(1));
        fireEvent.click(btn());
        await new Promise((r) => setTimeout(r, 30));
        await act(async () => resolveCheck({ hasDuplicate: false }));

        await waitFor(() => expect(noteMut.mutateAsync).toHaveBeenCalled());
        await new Promise((r) => setTimeout(r, 30));
        expect(checkDuplicateContact).toHaveBeenCalledTimes(1);
        expect(noteMut.mutateAsync).toHaveBeenCalledTimes(1);
    });
});
