import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { App } from 'antd';

const updateMut = { isPending: false, variables: undefined, mutateAsync: vi.fn().mockResolvedValue({}) };
const createMut = { isPending: false, mutateAsync: vi.fn().mockResolvedValue({}) };
const deleteMut = { isPending: false, mutateAsync: vi.fn().mockResolvedValue({}) };

vi.mock('@/lib/hooks/useFanpages', () => ({
    useFanpageTeams: () => ({
        isLoading: false,
        teams: [
            { id: 1, name: 'Team A', color: '#1677ff', sortOrder: 1, pageCount: 2, members: [{ id: 10, name: 'An', employeeCode: 'NV1' }] },
            { id: 2, name: 'Team B', color: '#52c41a', sortOrder: 2, pageCount: 0, members: [] },
        ],
    }),
    useFanpageTeamUserOptions: () => ({
        isLoading: false,
        users: [
            { id: 10, name: 'An', employeeCode: 'NV1', teamId: 1, pageCount: 2, ownsPage: true },
            { id: 11, name: 'Bình', employeeCode: 'NV2', teamId: null, pageCount: 1, ownsPage: true },
            // Thành viên cũ của team khác, không còn phụ trách chính Page nào -> không được chọn mới.
            { id: 12, name: 'Cường', employeeCode: 'NV3', teamId: 2, pageCount: 0, ownsPage: false },
        ],
    }),
    useCreateFanpageTeam: () => createMut,
    useUpdateFanpageTeam: () => updateMut,
    useDeleteFanpageTeam: () => deleteMut,
    useFanpageStatsTeams: () => ({
        isLoading: false,
        isError: false,
        data: {
            from: '2026-11-03',
            to: '2026-12-02',
            prevFrom: '2026-10-04',
            prevTo: '2026-11-02',
            groupBy: 'week',
            buckets: ['2026-11-03', '2026-11-10'],
            teams: [
                { teamId: 1, name: 'Team A', color: '#1677ff', members: 2, pages: 3, followers: 9000, gain: 400, gainPct: 4.6, pagesWithGain: 3, posts: 20, postsPrev: 10, postsChangePct: 100, postsPerPage: 6.7, views: 100000, likes: 900, comments: 40, shares: 10, viewsPerPost: 5000, series: [8600, 9000], rank: 1 },
                { teamId: 2, name: 'Team B', color: '#52c41a', members: 1, pages: 1, followers: 383, gain: 0, gainPct: null, pagesWithGain: 0, posts: 0, postsPrev: 2, postsChangePct: -100, postsPerPage: 0, views: 0, likes: 0, comments: 0, shares: 0, viewsPerPost: null, series: [383, 383], rank: 2 },
            ],
        },
    }),
}));

import { FanpageTeamsModal } from './FanpageTeamsModal';
import { FanpageTeamCompareCard } from './FanpageTeamCompareCard';

describe('FanpageTeamsModal', () => {
    it('cảnh báo team chưa có nhân sự; Lưu team gửi đúng danh sách nhân sự', async () => {
        render(
            <App>
                <FanpageTeamsModal open onClose={() => {}} />
            </App>,
        );
        expect(await screen.findByText('Team B chưa có nhân sự nào')).toBeInTheDocument();
        // Đổi tên Team A -> nút Lưu bật -> gửi kèm nhân sự hiện tại.
        fireEvent.change(screen.getByLabelText('Tên Team A'), { target: { value: 'Team Alpha' } });
        const card = screen.getByLabelText('Tên Team A').closest('.ant-card') as HTMLElement;
        fireEvent.click(within(card).getByRole('button', { name: 'Lưu' }));
        await waitFor(() => expect(updateMut.mutateAsync).toHaveBeenCalledWith({ id: 1, data: { name: 'Team Alpha', color: '#1677ff', memberIds: [10] } }));
    });

    it('thêm team mới mà chưa chọn ai -> không gọi API (mỗi team cần ≥ 1 người)', async () => {
        render(
            <App>
                <FanpageTeamsModal open onClose={() => {}} />
            </App>,
        );
        fireEvent.click(screen.getByRole('button', { name: /Thêm team/ }));
        fireEvent.click(await screen.findByRole('button', { name: 'Thêm team' }));
        await new Promise((r) => setTimeout(r, 50));
        expect(createMut.mutateAsync).not.toHaveBeenCalled();
    });
});

describe('FanpageTeamsModal - chỉ người phụ trách chính Page', () => {
    it('gợi ý hiện OwnerTag + số Page; người không còn phụ trách Page không có trong gợi ý', async () => {
        render(
            <App>
                <FanpageTeamsModal open onClose={() => {}} />
            </App>,
        );
        const selects = await screen.findAllByRole('combobox');
        fireEvent.mouseDown(selects[1]); // ô chọn của Team B (đang trống)
        expect(await screen.findByText('NV2 · 1 Page')).toBeInTheDocument();
        expect(screen.getByText('NV1 · 2 Page')).toBeInTheDocument();
        expect(screen.getByText('(đang ở Team A)')).toBeInTheDocument();
        expect(screen.queryByText(/NV3/)).toBeNull();
    });
});

describe('FanpageTeamCompareCard', () => {
    it('bảng so sánh: team dẫn đầu, % tăng trưởng, số bài so kỳ trước', () => {
        render(
            <App>
                <FanpageTeamCompareCard params={{ from: '2026-11-03', to: '2026-12-02' }} enabled />
            </App>,
        );
        expect(screen.getByText(/tăng follower nhiều nhất kỳ này/)).toBeInTheDocument();
        expect(screen.getAllByText('+4,6%').length).toBeGreaterThan(0);
        expect(screen.getByText('+100%')).toBeInTheDocument();
        expect(screen.getByText('Chưa đủ dữ liệu')).toBeInTheDocument();
    });
});
