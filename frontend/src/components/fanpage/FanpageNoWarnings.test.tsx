import { describe, it, expect, vi, afterEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { App } from 'antd';
import type { FanpageFlags } from '@/lib/api/fanpages.api';

/**
 * Chốt chặn cảnh báo dev của antd/rc-field-form cho các component Fanpage (đã từng dính):
 *  - `[antd: Timeline] items.children is deprecated` (đổi sang `content`)
 *  - `[antd: Modal] maskClosable is deprecated` (đổi sang `mask.closable`)
 *  - `Instance created by useForm is not connected to any Form element` (gọi form.* khi <Form> chưa mount)
 * Test render rồi chờ 1 nhịp timer và yêu cầu console sạch; đồng thời khoá: Bài đăng + Số liệu CHỈ XEM (bot quét cập nhật).
 */
const noteMut = { isPending: false, variables: undefined, mutateAsync: vi.fn().mockResolvedValue({}) };
vi.mock('@/lib/hooks/useFanpages', () => {
    const mut = () => ({ isPending: false, mutateAsync: vi.fn().mockResolvedValue({}) });
    return {
        useFanpagePosts: () => ({
            posts: [{ id: 1, fanpageId: 1, url: 'https://x.com/a', title: 'T', postedDate: '2026-11-01', note: null, createdAt: '2026-11-01T00:00:00Z', createdBy: null, metrics: {} }],
            isLoading: false,
        }),
        useFanpageSnapshots: () => ({
            snapshots: [{ id: 1, snapshotDate: '2026-11-01', followers: 10, periodStart: null, views: 1, note: null, updatedAt: 'x' }],
            isLoading: false,
        }),
        useFanpageTargets: () => ({ targets: [] }),
        useUpdateFanpagePostNote: () => noteMut,
        useSetFanpageTarget: mut,
        useFanpageHistory: () => ({
            isLoading: false,
            events: [{ id: 1, type: 'OWNERS_CHANGED', at: '2026-11-01T00:00:00Z', actor: { name: 'A' }, before: null, after: null }],
        }),
    };
});

import { FanpagePostsTab } from './FanpagePostsTab';
import { FanpageSnapshotsTab } from './FanpageSnapshotsTab';
import { FanpageHistoryTab } from './FanpageHistoryTab';

const flags = { canManageMetrics: true, canEdit: true, canDelete: true } as unknown as FanpageFlags;
const tick = () => new Promise((r) => setTimeout(r, 150));

describe('Fanpage: không phát cảnh báo antd / rc-field-form', () => {
    afterEach(() => vi.restoreAllMocks());

    it('Lịch sử, Bài đăng, Số liệu: render không có warning; Bài đăng + Số liệu CHỈ XEM (không nút thêm / sửa / xoá, kể cả Admin)', async () => {
        const logs: string[] = [];
        const grab = (...a: unknown[]) => void logs.push(a.map(String).join(' '));
        vi.spyOn(console, 'error').mockImplementation(grab);
        vi.spyOn(console, 'warn').mockImplementation(grab);

        render(
            <App>
                <FanpagePostsTab fanpageId={1} />
                <FanpageSnapshotsTab fanpageId={1} flags={flags} archived={false} />
                <FanpageHistoryTab fanpageId={1} />
            </App>,
        );

        await tick();
        // Số liệu minh bạch: không còn nút thêm / dán link / sửa / xoá bài hay số liệu.
        expect(screen.queryByRole('button', { name: /Thêm bài đăng|Dán nhiều link|Thêm số liệu/ })).toBeNull();
        expect(document.querySelectorAll('button .anticon-edit, button .anticon-delete')).toHaveLength(0);
        expect(screen.getByText('Bài đăng và số liệu chỉ xem')).toBeInTheDocument();
        expect(screen.getByText('Số liệu chỉ xem')).toBeInTheDocument();

        const bad = logs.filter((l) => /Warning:|deprecated|not connected to any Form/.test(l));
        expect(bad).toEqual([]);
    });

    it('Ghi chú của bài: có quyền -> bấm bút sửa nhanh, Lưu gửi đúng ghi chú; không quyền -> chỉ xem', async () => {
        const { unmount } = render(
            <App>
                <FanpagePostsTab fanpageId={1} canEditNote />
            </App>,
        );
        fireEvent.click(screen.getByRole('button', { name: 'Thêm ghi chú' }));
        const box = await screen.findByPlaceholderText('Ghi chú cho bài này (để trống = xoá)');
        fireEvent.change(box, { target: { value: '  Ghim 3 ngày  ' } });
        fireEvent.click(screen.getByRole('button', { name: 'Lưu' }));
        await waitFor(() => expect(noteMut.mutateAsync).toHaveBeenCalledWith({ postId: 1, note: 'Ghim 3 ngày' }));
        unmount();

        render(
            <App>
                <FanpagePostsTab fanpageId={1} />
            </App>,
        );
        expect(screen.queryByRole('button', { name: /ghi chú/i })).toBeNull();
    });
});
