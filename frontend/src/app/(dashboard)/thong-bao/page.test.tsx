import { describe, expect, it, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { App } from 'antd';
import NotificationsPage from './page';

const bulkMutate = vi.fn();
const item = (id: number, over = {}) => ({
    id,
    eventType: 'fanpage_kpi.bot_alert',
    category: 'task',
    relation: null,
    actorId: null,
    title: `Thông báo ${id}`,
    params: {},
    isRead: false,
    occurrences: 1,
    sortAt: '2026-12-11T08:00:00.000Z',
    createdAt: '2026-12-11T08:00:00.000Z',
    entity: null,
    ...over,
});
let items = [item(1), item(2), item(3)];
vi.mock('@/lib/hooks/useNotifications', () => ({
    useNotificationList: () => ({ data: { pages: [{ data: items, nextCursor: null }] }, isLoading: false, hasNextPage: false }),
    useNotificationMutations: () => {
        const m = { mutate: vi.fn(), isPending: false };
        return { markAllRead: m, remove: m, restore: m, purge: m, bulk: { mutate: bulkMutate, isPending: false, variables: undefined } };
    },
}));
vi.mock('@/lib/hooks/useNotificationActions', () => ({ useNotificationActions: () => ({ open: vi.fn() }) }));
vi.mock('@/components/notifications/NotificationRow', () => ({
    NotificationRow: ({ item: n, selected, onSelect }: { item: { id: number; title: string }; selected: boolean; onSelect: (i: unknown, c: boolean) => void }) => (
        <label>
            <input type="checkbox" aria-label={`chọn ${n.title}`} checked={selected} onChange={(e) => onSelect(n, e.target.checked)} />
            {n.title}
        </label>
    ),
}));

const renderPage = () =>
    render(
        <App>
            <NotificationsPage />
        </App>,
    );

describe('Trang Thông báo - thao tác hàng loạt (v1.2.1)', () => {
    beforeEach(() => {
        bulkMutate.mockReset();
        items = [item(1), item(2), item(3)];
    });

    it('chọn vài mục -> Đánh dấu đã đọc / Ẩn chỉ áp cho mục đã chọn', () => {
        renderPage();
        const bar = screen.getByTestId('bulk-bar');
        expect(within(bar).getByRole('button', { name: /Đánh dấu đã đọc/ })).toBeDisabled();
        fireEvent.click(screen.getByLabelText('chọn Thông báo 1'));
        fireEvent.click(screen.getByLabelText('chọn Thông báo 3'));
        expect(within(bar).getByText('Đã chọn 2')).toBeInTheDocument();
        fireEvent.click(within(bar).getByRole('button', { name: /Đánh dấu đã đọc/ }));
        expect(bulkMutate.mock.calls[0][0]).toEqual({ action: 'read', ids: [1, 3] });
        fireEvent.click(within(bar).getByRole('button', { name: /Ẩn mục đã chọn/ }));
        expect(bulkMutate.mock.calls[1][0]).toEqual({ action: 'hide', ids: [1, 3] });
    });

    it('Chọn tất cả + Xoá tất cả (theo tab đang xem)', async () => {
        renderPage();
        const bar = screen.getByTestId('bulk-bar');
        fireEvent.click(within(bar).getByRole('checkbox'));
        expect(within(bar).getByText('Đã chọn 3')).toBeInTheDocument();
        fireEvent.click(screen.getByText('Công việc'));
        expect(within(screen.getByTestId('bulk-bar')).getByText('Chọn tất cả')).toBeInTheDocument();
        fireEvent.click(within(screen.getByTestId('bulk-bar')).getByRole('button', { name: /Xoá tất cả/ }));
        fireEvent.click(await screen.findByRole('button', { name: 'Xoá tất cả' }));
        expect(bulkMutate.mock.calls.at(-1)[0]).toEqual({ action: 'hide', all: true, category: 'task' });
    });

    it('tab Đã ẩn: Khôi phục / Xoá vĩnh viễn mục chọn, Xoá tất cả = xoá vĩnh viễn mọi mục đã ẩn', async () => {
        renderPage();
        fireEvent.click(screen.getByText('Đã ẩn'));
        fireEvent.click(screen.getByLabelText('chọn Thông báo 2'));
        const bar = screen.getByTestId('bulk-bar');
        fireEvent.click(within(bar).getByRole('button', { name: /Khôi phục mục đã chọn/ }));
        expect(bulkMutate.mock.calls.at(-1)[0]).toEqual({ action: 'restore', ids: [2] });
        fireEvent.click(within(bar).getByRole('button', { name: /^delete Xoá tất cả$|Xoá tất cả/ }));
        fireEvent.click(await screen.findByRole('button', { name: 'Xoá vĩnh viễn tất cả' }));
        expect(bulkMutate.mock.calls.at(-1)[0]).toEqual({ action: 'purge', all: true });
    });
});
