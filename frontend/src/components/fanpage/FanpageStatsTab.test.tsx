import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';

// recharts cần kích thước thật -> thay ResponsiveContainer bằng khung cố định.
vi.mock('recharts', async (orig) => {
    const m = await orig<typeof import('recharts')>();
    return { ...m, ResponsiveContainer: ({ children }: { children: React.ReactNode }) => <div style={{ width: 400, height: 200 }}>{children}</div> };
});
vi.mock('./FanpageTeamCompareCard', () => ({ FanpageTeamCompareCard: () => null }));
vi.mock('./FanpageOutcomesCard', () => ({ FanpageOutcomesCard: () => null }));
vi.mock('./FanpageRankingsCard', () => ({ FanpageRankingsCard: () => null }));
vi.mock('@/lib/hooks/useMyPermissions', () => ({ useMyPermissions: () => ({ can: () => false }) }));

const page = (id: number, over: Record<string, unknown> = {}) => ({
    id,
    name: `Page ${id}`,
    url: null,
    platform: 'Facebook',
    owner: 'Lan',
    posts: 0,
    postsPrev: 0,
    activeDays: 0,
    views: 0,
    postsWithViews: 0,
    avgViews: null,
    likes: 0,
    comments: 0,
    shares: 0,
    lastPostDate: null,
    targetPerWeek: null,
    weeksHit: null,
    tracked: true,
    ...over,
});
const summaryHook = vi.hoisted(() => vi.fn());
vi.mock('@/lib/hooks/useFanpages', () => ({
    useFanpageStatsSummary: summaryHook,
    useFanpageStatsGrowth: () => ({ isLoading: false, data: { groupBy: 'week', points: [], perPage: [], pages: [], pageRows: [], gain: { total: 0, pagesWithGain: 0 }, pagesWithoutMetrics: 0, totalPages: 3 } }),
    useFanpageStatsTopPosts: () => ({ isLoading: false, data: { posts: [], postsWithoutMetrics: 0 } }),
}));

import { FanpageStatsTab } from './FanpageStatsTab';

describe('Tab Thống kê', () => {
    it('ô tổng quan so kỳ trước; lọc nhanh "Không có bài"; truyền bộ lọc Page xuống API', () => {
        summaryHook.mockReturnValue({
            isLoading: false,
            data: {
                from: '2026-11-09',
                to: '2026-12-06',
                prevFrom: '2026-10-12',
                prevTo: '2026-11-08',
                totals: {
                    pages: 3, trackedPages: 3, activeTrackedPages: 2, idleTrackedPages: 1, posts: 12, postsPrev: 8, postsChangePct: 50, activeDays: 9,
                    days: 28, weeks: 4, avgPostsPerWeek: 3, weeklyTarget: 4, weeksHit: 1, pagesWithTarget: 1, pagesOnTarget: 1,
                    views: 1200, postsWithViews: 6, avgViewsPerPost: 200, likes: 10, comments: 2, shares: 1,
                },
                weeks: [{ weekStart: '2026-11-09', weekEnd: '2026-11-15', count: 3 }],
                byWeekday: [],
                byPlatform: [],
                byOwner: [],
                perPage: [page(1, { posts: 8, targetPerWeek: 1 }), page(2, { posts: 4 }), page(3)],
            },
        });
        const onRangeChange = vi.fn();
        render(
            <FanpageStatsTab enabled onOpenDetail={() => {}} range={{ from: '2026-11-09', to: '2026-12-06' }} preset="custom" onRangeChange={onRangeChange} filters={{ platformId: 2 }} />,
        );
        expect(summaryHook).toHaveBeenCalledWith({ from: '2026-11-09', to: '2026-12-06', platformId: 2 }, true);
        expect(screen.getByText('▲ 50% so kỳ trước')).toBeInTheDocument();
        expect(screen.getByText('2/3')).toBeInTheDocument();
        expect(screen.getByText(/Bộ lọc áp dụng cho mọi khối/)).toBeInTheDocument();
        expect(screen.getByText('Page 1')).toBeInTheDocument();
        fireEvent.click(screen.getByText('1 Page không có bài'));
        expect(screen.queryByText('Page 1')).toBeNull();
        expect(screen.getByText('Page 3')).toBeInTheDocument();
        fireEvent.click(screen.getByText('90 ngày'));
        expect(onRangeChange).toHaveBeenCalledWith('90');
    });
});
