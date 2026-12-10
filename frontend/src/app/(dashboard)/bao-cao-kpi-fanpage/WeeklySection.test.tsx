import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { App } from 'antd';
import WeeklySection from './WeeklySection';

const zero = { count: 0, views: 0, likes: 0, comments: 0, shares: 0 };
const days = ['2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05'];
const weekly = {
    weekStart: days[0],
    weekEnd: days[5],
    days,
    currentKpiDate: '2026-12-06',
    run: { id: 'w1', source: 'schedule', status: 'success', startedAt: '2026-12-06T16:59:00.000Z', finishedAt: '2026-12-06T17:30:00.000Z', message: 'Tổng kết tuần 30/11 - 05/12: 2/2 Page OK', pagesOk: 2 },
    summary: {
        pages: 2,
        fullPages: 1,
        reels: { count: 9, views: 12000, likes: 30, comments: 4, shares: 2 },
        posts: { count: 3, views: 0, likes: 15, comments: 6, shares: 1 },
        updates: { clips: { added: 1, updated: 5, unchanged: 3 }, posts: { added: 2, updated: 1, unchanged: 0 } },
        updatedPages: 1,
        errorPages: 1,
    },
    rows: [
        {
            fanpageId: 1,
            pageName: 'Giá Vàng',
            url: 'https://www.facebook.com/giavang',
            ownerNames: ['An'],
            days: days.map((date, i) => ({ date, scanned: true, isFinal: true, clips: i === 0 ? 2 : 1, posts: i === 1 ? 3 : 0, views: 1000 })),
            scannedDays: 6,
            reels: { count: 9, views: 12000, likes: 30, comments: 4, shares: 2 },
            posts: { count: 3, views: 0, likes: 15, comments: 6, shares: 1 },
            updates: { clips: { added: 1, updated: 5, unchanged: 3 }, posts: { added: 2, updated: 1, unchanged: 0 } },
            urlFixed: { from: 'https://www.facebook.com/share/abc/', to: 'https://www.facebook.com/giavang', saved: true },
        },
        { fanpageId: 2, pageName: 'Lỗi', url: 'https://www.facebook.com/b', ownerNames: [], days: days.map((date) => ({ date, scanned: false, isFinal: false, clips: 0, posts: 0, views: 0 })), scannedDays: 0, reels: zero, posts: zero, updates: null, scanError: 'Link Page lỗi' },
    ],
};
vi.mock('@/lib/api/fanpage-kpi.api', () => ({
    fanpageKpiApi: { getWeekly: vi.fn(async () => weekly), requestBotScan: vi.fn() },
}));

const wrap = (ui: React.ReactNode) =>
    render(
        <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
            <App>{ui}</App>
        </QueryClientProvider>,
    );

describe('WeeklySection - Tổng kết tuần', () => {
    it('hiện tuần T2-T7, tách reel / bài viết, reel / bài viết được cập nhật, Page lỗi + link đã sửa', async () => {
        wrap(<WeeklySection canManage currentKpiDate="2026-12-06" />);
        expect(await screen.findByText('Tuần 30/11 – 05/12/2026 (T2 – T7)')).toBeInTheDocument();
        expect(screen.getByText('Reels / Video cả tuần')).toBeInTheDocument();
        expect(screen.getByText('Bài viết cả tuần')).toBeInTheDocument();
        expect(screen.getAllByText('+1 mới · 5 cập nhật · 3 không đổi').length).toBeGreaterThan(0);
        expect(screen.getAllByText('+2 mới · 1 cập nhật · 0 không đổi').length).toBeGreaterThan(0);
        expect(screen.getByText('Lỗi khi tổng kết')).toBeInTheDocument();
        expect(screen.getByText('Bot đã sửa link')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: /Quét tổng kết tuần \(bổ sung\)/ })).toBeEnabled();
    });
});
