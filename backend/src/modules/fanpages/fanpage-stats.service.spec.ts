import { BadRequestException } from '@nestjs/common';
import { FanpageStatsService } from './fanpage-stats.service';

jest.mock('../../common/utils/date-vn.util', () => ({ todayVnStr: () => '2026-11-12' }));

const user = { id: 1, role: 'admin', departmentId: null } as never;
const page = (id: number, over: Record<string, unknown> = {}) => ({ id, name: `P${id}`, archivedAt: null, healthStatus: null, targetPostsPerWeek: null, ...over });

function build(pages: Array<Record<string, unknown>>, series: Map<number, Array<{ date: string; value: number }>>) {
    const access = { scopesForKey: jest.fn().mockResolvedValue({ view: 'all', flagScopes: {}, managed: [] }), assertPageAccess: jest.fn() };
    const scoped = { load: jest.fn().mockResolvedValue(pages) };
    const metrics = { followerSeries: jest.fn().mockResolvedValue(series) };
    const postRepo = { createQueryBuilder: jest.fn() };
    return { svc: new FanpageStatsService(postRepo as never, access as never, scoped as never, metrics as never), access, scoped, postRepo };
}

describe('FanpageStatsService.growth', () => {
    it('dùng scope fanpage_stats.view; Page chưa có số liệu bị bỏ khỏi tổng và được đếm (không coi là 0)', async () => {
        const series = new Map([
            [1, [{ date: '2026-10-01', value: 100 }, { date: '2026-11-10', value: 150 }]],
            [2, [{ date: '2026-11-10', value: 40 }]], // chỉ 1 mốc -> có follower nhưng KHÔNG đủ để tính tăng trưởng
        ]);
        const { svc, access } = build([page(1), page(2), page(3)], series);
        const r = await svc.growth(user, { from: '2026-10-14', to: '2026-11-12' });
        expect(access.scopesForKey).toHaveBeenCalledWith(user, 'fanpage_stats.view');
        expect(r.pagesWithoutMetrics).toBe(1); // P3
        expect(r.totalPages).toBe(3);
        expect(r.gain).toEqual({ total: 50, pagesWithGain: 1 }); // chỉ P1 đủ 2 mốc
        expect(r.pageRows.map((x) => x.id)).toEqual([1]);
        expect(r.points[r.points.length - 1].total).toBe(190); // 150 + 40, P3 không góp
    });
    it('Page so sánh ngoài phạm vi bị bỏ qua im lặng; quá 5 Page -> 400', async () => {
        const { svc } = build([page(1)], new Map());
        const ok = await svc.growth(user, { from: '2026-11-01', to: '2026-11-12', pageIds: [1, 999] });
        expect(ok.perPage.map((p) => p.id)).toEqual([1]);
        const many = Array.from({ length: 6 }, (_, i) => i + 1);
        const { svc: s2 } = build(many.map((i) => page(i)), new Map());
        await expect(s2.growth(user, { from: '2026-11-01', to: '2026-11-12', pageIds: many })).rejects.toBeInstanceOf(BadRequestException);
    });
    it('kỳ tương lai / đảo ngược -> 400, chưa chạm DB', async () => {
        const { svc, scoped } = build([], new Map());
        await expect(svc.growth(user, { from: '2026-11-01', to: '2026-12-01' })).rejects.toBeInstanceOf(BadRequestException);
        await expect(svc.growth(user, { from: '2026-11-10', to: '2026-11-01' })).rejects.toBeInstanceOf(BadRequestException);
        expect(scoped.load).not.toHaveBeenCalled();
    });
    it('không có quyền stats -> 403 trước khi nạp Page', async () => {
        const { svc, access, scoped } = build([], new Map());
        access.scopesForKey.mockResolvedValue({ view: null, flagScopes: {}, managed: [] });
        await expect(svc.growth(user, {})).rejects.toThrow();
        expect(scoped.load).not.toHaveBeenCalled();
    });
});
describe('FanpageStatsService - bộ lọc Page + tổng hợp kỳ', () => {
    /** QueryBuilder giả: trả lần lượt các kết quả getRawMany đã xếp. */
    const qbReturning = (...results: unknown[][]) => {
        const queue = [...results];
        const qb: Record<string, jest.Mock> = {};
        for (const m of ['select', 'addSelect', 'where', 'andWhere', 'groupBy', 'addGroupBy']) qb[m] = jest.fn(() => qb);
        qb.getRawMany = jest.fn(() => Promise.resolve(queue.shift() ?? []));
        return qb;
    };

    it('bộ lọc SQL truyền xuống scoped.load; Team lọc theo người phụ trách chính (0 = chưa có team)', async () => {
        const pages = [page(1, { ownerId: 10 }), page(2, { ownerId: 11 }), page(3, { ownerId: null })];
        const access = { scopesForKey: jest.fn().mockResolvedValue({ view: 'all', flagScopes: {}, managed: [] }) };
        const scoped = { load: jest.fn().mockResolvedValue(pages) };
        const teams = { teamByUser: jest.fn().mockResolvedValue(new Map([[10, { id: 5 }]])) };
        const svc = new FanpageStatsService({} as never, access as never, scoped as never, {} as never, teams as never);
        const inTeam = await svc.scopedPages(user, { platformId: 2, search: ' abc ', teamId: 5 });
        expect(scoped.load).toHaveBeenCalledWith(user, expect.anything(), { archived: 'false', platformId: 2, search: 'abc' });
        expect(inTeam.map((p) => p.id)).toEqual([1]);
        const noTeam = await svc.scopedPages(user, { teamId: 0 });
        expect(noTeam.map((p) => p.id)).toEqual([2, 3]);
    });

    it('summary: kỳ trước cùng độ dài, số bài + lượt xem theo Page/ngày', async () => {
        const pages = [page(1, { targetPostsPerWeek: 1, platform: { id: 1, name: 'Facebook', color: '#1677ff' } }), page(2)];
        const { svc, postRepo } = build(pages, new Map());
        const daily = qbReturning([
            { id: 1, d: '2026-11-10', posts: '2', views: '300', withViews: '2', likes: '1', comments: '0', shares: '0' },
            { id: 2, d: '2026-11-11', posts: 1, views: 0, withViews: 0, likes: 0, comments: 0, shares: 0 },
        ]);
        const prev = qbReturning([{ id: 1, posts: '4', views: 0, likes: 0, comments: 0, shares: 0 }]);
        postRepo.createQueryBuilder.mockReturnValueOnce(daily).mockReturnValueOnce(prev);
        const r = await svc.summary(user, { from: '2026-11-06', to: '2026-11-12' });
        expect(r).toMatchObject({ from: '2026-11-06', to: '2026-11-12', prevFrom: '2026-10-30', prevTo: '2026-11-05' });
        expect(r.totals).toMatchObject({ posts: 3, postsPrev: 4, views: 300, avgViewsPerPost: 150 });
        expect(r.perPage[0]).toMatchObject({ id: 1, posts: 2, platform: 'Facebook', weeksHit: 1 });
        expect(prev.andWhere).toHaveBeenCalledWith('p.posted_date BETWEEN :from AND :to', { from: '2026-10-30', to: '2026-11-05' });
    });
});
