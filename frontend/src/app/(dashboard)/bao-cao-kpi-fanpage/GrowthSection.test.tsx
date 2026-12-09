import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import GrowthSection from './GrowthSection';
import RunDetailModal from './RunDetailModal';

const day = (date: string, over = {}) => ({ date, scanned: true, isFinal: true, clipCount: 2, totalViews: 3000, totalLikes: 5, totalComments: 1, followers: 100, newFollowers: null, passed: false, ...over });
const trend = {
    from: '2026-11-29',
    to: '2026-11-30',
    currentKpiDate: '2026-11-30',
    dates: ['2026-11-29', '2026-11-30'],
    pages: [
        {
            fanpageId: 1, pageName: 'Mạch Ngầm Vàng', url: 'https://facebook.com/x', ownerNames: ['Lê Hoàng Tuấn'], kpi: { minClips: 3, minViews: 1000, custom: false },
            days: [day('2026-11-29'), day('2026-11-30', { followers: 120, newFollowers: 20, passed: true })],
            summary: { scannedDays: 2, passedDays: 1, totalClips: 4, totalPosts: 7, totalViews: 6000, totalLikes: 10, totalComments: 2, avgViewsPerClip: 1500, avgClipsPerDay: 2, followersStart: 100, followersEnd: 120, followersGrowth: 20, followersGrowthPct: 20 },
        },
    ],
    totals: [],
};
const detail = {
    run: { id: 'r1', source: 'web', mode: 'date', date: '2026-11-30', startedAt: '2026-12-01T02:32:00.000Z', finishedAt: '2026-12-01T02:33:10.000Z', status: 'success', dates: ['2026-11-30'], pagesOk: 1 },
    details: {
        botPages: [{ fanpageId: 1, name: 'Mạch Ngầm Vàng', ok: true, clipsFound: 2, followers: 120, durationMs: 42000, perDate: [{ date: '2026-11-30', clips: 2, views: 3000 }], diag: 'thấy: Reels 8, Video 0 · đã mở 5 · 2 trong khung giờ · 3 cũ hơn' }],
        ingests: [{ date: '2026-11-30', isFinal: true, at: '2026-12-01T02:33:00.000Z', pages: [{ fanpageId: 1, pageName: 'Mạch Ngầm Vàng', before: { clipCount: 1, postCount: 1, totalViews: 900, totalLikes: 1, totalComments: 0, followers: 119 }, after: { clipCount: 2, postCount: 3, totalViews: 3000, totalLikes: 5, totalComments: 1, followers: 120 }, newFollowers: 1, clipsAdded: 1, clipsRemoved: 0, postsAdded: 2, postsRemoved: 0, skippedOutsideWindow: 0, sync: { postsCreated: 1, postsUpdated: 1, postsSkipped: 0, followers: 'saved' } }] }],
        logs: [{ at: '2026-12-01T02:32:05.000Z', msg: 'Lấy được 1 Page Facebook từ web.' }],
    },
};
vi.mock('@/lib/api/fanpage-kpi.api', () => ({ fanpageKpiApi: { getTrend: vi.fn(async () => trend), getBotRunDetail: vi.fn(async () => detail), getPageLinks: vi.fn(async () => ({ pages: [] })) } }));

const wrap = (ui: React.ReactNode) => render(<QueryClientProvider client={new QueryClient()}>{ui}</QueryClientProvider>);

describe('GrowthSection - bài viết (không tính reel)', () => {
    it('thẻ tổng + cột bảng hiện số bài viết, tách khỏi clip', async () => {
        wrap(<GrowthSection currentKpiDate="2026-11-30" />);
        expect(await screen.findByText('Tổng số bài viết')).toBeInTheDocument();
        expect(screen.getAllByText('Tổng bài viết').length).toBeGreaterThan(0);
        expect(screen.getAllByText('7').length).toBeGreaterThan(0);
    });
});

describe('GrowthSection', () => {
    it('bảng tăng trưởng từng Page: follower đầu → cuối, mức tăng, ngày đạt KPI', async () => {
        wrap(<GrowthSection currentKpiDate="2026-11-30" />);
        expect(await screen.findByText('100 → 120')).toBeInTheDocument();
        expect(screen.getAllByText('+20 (+20%)').length).toBeGreaterThan(0);
        expect(screen.getByText(/1\/2 ngày chấm KPI/)).toBeInTheDocument();
    });
});

describe('RunDetailModal', () => {
    it('hiện từng Page, số liệu trước → sau và nhật ký', async () => {
        wrap(<RunDetailModal run={detail.run as never} onClose={() => {}} />);
        expect(await screen.findByText('Quét OK')).toBeInTheDocument();
        expect(screen.getByText('30/11: 2 clip · 3.000 view')).toBeInTheDocument();
        expect(screen.getByText('1 phút 10 giây')).toBeInTheDocument();
        expect(screen.getByText(/Reels 8, Video 0/)).toBeInTheDocument();
        expect(screen.getByRole('tab', { name: /trước → sau \(1 ngày\)/ })).toBeInTheDocument();
        expect(screen.getByRole('tab', { name: /Nhật ký từng bước \(1\)/ })).toBeInTheDocument();
    });

    it('cột Bài viết: trước → sau và bài mới (lượt quét cũ không có thì hiện —)', async () => {
        wrap(<RunDetailModal run={detail.run as never} onClose={() => {}} />);
        await screen.findByText('Quét OK');
        const tab = screen.getByRole('tab', { name: /trước → sau/ });
        tab.click();
        expect(await screen.findByText('+2 bài mới')).toBeInTheDocument();
    });
});
