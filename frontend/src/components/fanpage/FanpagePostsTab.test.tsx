import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { FanpagePostsTab } from './FanpagePostsTab';
import type { FanpagePost } from '@/lib/api/fanpages.api';

const base = { fanpageId: 5, note: null, createdBy: null, updatedBy: null, createdAt: '2026-11-11T05:00:00Z', updatedAt: '2026-11-11T05:00:00Z' };
const posts: FanpagePost[] = [
    { ...base, id: 11, title: 'Reel A', url: 'https://f/reel', postedDate: '2026-11-10', views: 10, likes: 1, comments: 0, shares: 0, source: 'bot' },
    // Bài viết bot quét: id ÂM, không có số liệu, chưa đọc được link
    { ...base, id: -7, kind: 'post', title: null, url: '', postedDate: '2026-11-11', views: null, likes: null, comments: null, shares: null, source: 'bot' },
    // Bài viết có số tương tác (cùng số bên Báo cáo KPI) + ngày KPI để mở đúng ngày
    { ...base, id: -8, kind: 'post', title: 'Bài có số', url: 'https://f/p8', postedDate: '2026-11-09', kpiDate: '2026-11-08', views: null, likes: 42, comments: 5, shares: 3, source: 'bot' },
];

vi.mock('@/lib/hooks/useFanpages', () => ({
    useFanpagePosts: () => ({ posts, isLoading: false }),
    useUpdateFanpagePostNote: () => ({ mutateAsync: vi.fn(), isPending: false, variables: undefined }),
}));

describe('FanpagePostsTab - gộp bài viết bot quét', () => {
    it('bài viết có nhãn "Bài viết", chỉ xem (không nút sửa ghi chú); reel vẫn sửa được ghi chú khi có quyền', () => {
        render(<FanpagePostsTab fanpageId={5} canEditNote />);
        expect(screen.getAllByText('Bài viết')).toHaveLength(2);
        expect(screen.getByText('Bot chưa đọc được link bài')).toBeInTheDocument();
        // Chỉ 1 nút sửa ghi chú (của reel); bài viết id âm không có
        expect(screen.getAllByRole('button', { name: /ghi chú/i })).toHaveLength(1);
    });

    it('bài viết hiện cảm xúc / bình luận / chia sẻ như trang KPI; có quyền KPI -> link mở Báo cáo KPI đúng ngày + Page', () => {
        const { rerender } = render(<FanpagePostsTab fanpageId={5} canViewKpi />);
        expect(screen.getByText('42')).toBeInTheDocument();
        expect(screen.getByRole('link', { name: /Xem trong Báo cáo KPI/ })).toHaveAttribute('href', '/bao-cao-kpi-fanpage?date=2026-11-08&page=5');
        rerender(<FanpagePostsTab fanpageId={5} />);
        expect(screen.queryByRole('link', { name: /Xem trong Báo cáo KPI/ })).toBeNull();
    });
});
