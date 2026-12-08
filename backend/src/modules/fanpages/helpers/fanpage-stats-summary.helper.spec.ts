import { buildStatsSummary, weekdayIndex } from './fanpage-stats-summary.helper';

// 2026-11-30 = Thứ Hai ... 2026-12-13 = Chủ Nhật (2 tuần trọn).
const FROM = '2026-11-30';
const TO = '2026-12-13';
const day = (pageId: number, date: string, posts: number, extra: Partial<{ views: number; postsWithViews: number; likes: number }> = {}) => ({
    pageId,
    date,
    posts,
    views: extra.views ?? 0,
    postsWithViews: extra.postsWithViews ?? 0,
    likes: extra.likes ?? 0,
    comments: 0,
    shares: 0,
});
const fb = { id: 1, name: 'Facebook', color: '#1677ff' };

describe('buildStatsSummary', () => {
    const pages = [
        { id: 1, name: 'A', platform: fb, owner: { id: 7, name: 'Lan' }, targetPerWeek: 3, tracked: true },
        { id: 2, name: 'B', platform: fb, owner: { id: 7, name: 'Lan' }, targetPerWeek: 2, tracked: true },
        { id: 3, name: 'C', platform: null, owner: null, targetPerWeek: null, tracked: true },
        { id: 4, name: 'D (tạm ngừng)', platform: fb, owner: null, targetPerWeek: 5, tracked: false },
    ];
    const days = [
        day(1, '2026-11-30', 2, { views: 100, postsWithViews: 2, likes: 4 }),
        day(1, '2026-12-01', 1),
        day(1, '2026-12-08', 1, { views: 50, postsWithViews: 1 }),
        day(2, '2026-12-01', 2),
        day(2, '2026-12-13', 2),
        day(9, '2026-12-01', 99), // Page ngoài phạm vi -> bỏ
        day(1, '2026-12-20', 9), // ngoài kỳ -> bỏ
    ];
    const s = buildStatsSummary({ from: FROM, to: TO, pages, days, prevPosts: new Map([[1, 2], [2, 2]]) });

    it('tổng, so kỳ trước, ngày có bài, tuần đạt mục tiêu', () => {
        expect(s.totals).toMatchObject({
            pages: 4,
            trackedPages: 3,
            activeTrackedPages: 2,
            idleTrackedPages: 1,
            posts: 8,
            postsPrev: 4,
            postsChangePct: 100,
            activeDays: 4,
            days: 14,
            weeks: 2,
            avgPostsPerWeek: 4,
            weeklyTarget: 5,
            weeksHit: 1, // tuần 1: 5 bài ≥ 5; tuần 2: 3 bài
            pagesWithTarget: 2,
            pagesOnTarget: 1, // B: 2 bài/tuần ≥ 2; A: 2/tuần < 3
            views: 150,
            postsWithViews: 3,
            avgViewsPerPost: 50,
            likes: 4,
        });
        expect(s.weeks.map((w) => w.count)).toEqual([5, 3]);
    });

    it('chi tiết từng Page: tuần đạt, bài gần nhất, TB lượt xem; nhiều bài trước', () => {
        expect(s.perPage.map((r) => r.id)).toEqual([1, 2, 3, 4]);
        expect(s.perPage[0]).toMatchObject({ posts: 4, postsPrev: 2, activeDays: 3, weeksHit: 1, lastPostDate: '2026-12-08', avgViews: 50 });
        expect(s.perPage[1]).toMatchObject({ posts: 4, weeksHit: 2 });
        expect(s.perPage[2]).toMatchObject({ posts: 0, weeksHit: null, lastPostDate: null, avgViews: null });
    });

    it('phân bổ theo thứ / nền tảng / người phụ trách', () => {
        expect(s.byWeekday.map((d) => d.posts)).toEqual([2, 4, 0, 0, 0, 0, 2]);
        expect(s.byPlatform).toEqual([
            { id: 1, name: 'Facebook', color: '#1677ff', pages: 3, posts: 8, views: 150 },
            { id: null, name: 'Chưa có nền tảng', color: null, pages: 1, posts: 0, views: 0 },
        ]);
        expect(s.byOwner[0]).toEqual({ id: 7, name: 'Lan', pages: 2, posts: 8, views: 150 });
        expect(s.byOwner[1]).toMatchObject({ id: null, pages: 2, posts: 0 });
    });

    it('kỳ trước = 0 -> không có %; weekdayIndex Thứ Hai = 0, CN = 6', () => {
        const e = buildStatsSummary({ from: FROM, to: TO, pages: [], days: [], prevPosts: new Map() });
        expect(e.totals.postsChangePct).toBeNull();
        expect(e.totals.weeksHit).toBeNull();
        expect(weekdayIndex('2026-11-30')).toBe(0);
        expect(weekdayIndex('2026-12-06')).toBe(6);
    });
});
