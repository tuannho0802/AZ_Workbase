import { FanpageKpiPostsService, countKpiPostsByPageDate, dedupeKpiPosts } from './fanpage-kpi-posts.service';
import { FanpageStatsService } from './fanpage-stats.service';
import { FanpagePostsService } from './fanpage-posts.service';
import { FanpageRankingsService } from './fanpage-rankings.service';
import { FanpageExportService } from './fanpage-export.service';
import { FanpageOutcomesService } from './fanpage-outcomes.service';

jest.mock('../../common/utils/date-vn.util', () => {
    const actual = jest.requireActual('../../common/utils/date-vn.util');
    return { ...actual, todayVnStr: () => '2026-11-12' };
});

const chainQb = (rows: unknown[], methods: string[]) => {
    const qb: Record<string, jest.Mock> = {};
    for (const m of methods) qb[m] = jest.fn(() => qb);
    qb.getRawMany = jest.fn().mockResolvedValue(rows);
    qb.getMany = jest.fn().mockResolvedValue(rows);
    return qb;
};

describe('FanpageKpiPostsService - đọc bài viết bot quét (kind=post)', () => {
    const KPI_METHODS = ['innerJoin', 'select', 'addSelect', 'where', 'andWhere', 'orderBy', 'limit'];

    it('ngày đăng quy về giờ VN; lọc đúng [from, to] theo ngày VN, không theo ngày UTC', async () => {
        const qb = chainQb(
            [
                { id: 1, fanpageId: 5, externalId: 'a', title: 'T', url: 'https://f/a', publishedAt: new Date('2026-11-10T18:30:00Z') }, // = 11/11 01:30 VN
                { id: 2, fanpageId: 5, externalId: 'b', title: null, url: null, publishedAt: new Date('2026-11-10T10:00:00Z') }, // = 10/11 17:00 VN
                { id: 3, fanpageId: 5, externalId: 'c', title: null, url: null, publishedAt: new Date('2026-11-14T10:00:00Z') }, // ngoài kỳ
            ],
            KPI_METHODS,
        );
        const svc = new FanpageKpiPostsService({ createQueryBuilder: jest.fn(() => qb) } as never);
        const rows = await svc.load([5], '2026-11-11', '2026-11-12');
        expect(rows.map((r) => [r.id, r.date])).toEqual([[1, '2026-11-11']]); // bài 2 là 10/11 VN, bài 3 ngoài kỳ
        // SQL nới 1 ngày mỗi đầu theo report_date (ngày KPI bắt đầu 9:00)
        expect(qb.andWhere).toHaveBeenCalledWith('d.report_date >= :kFrom', { kFrom: '2026-11-10' });
        expect(qb.andWhere).toHaveBeenCalledWith('d.report_date <= :kTo', { kTo: '2026-11-13' });
        expect(qb.where).toHaveBeenCalledWith("c.kind = 'post'"); // chỉ bài viết, không lấy clip
    });

    it('không có Page -> không query; limit giữ N bài MỚI NHẤT', async () => {
        const repo = { createQueryBuilder: jest.fn() };
        const svc = new FanpageKpiPostsService(repo as never);
        await expect(svc.load([])).resolves.toEqual([]);
        expect(repo.createQueryBuilder).not.toHaveBeenCalled();

        const qb = chainQb(
            [
                { id: 1, fanpageId: 5, externalId: 'a', title: null, url: null, publishedAt: new Date('2026-11-01T05:00:00Z') },
                { id: 2, fanpageId: 5, externalId: 'b', title: null, url: null, publishedAt: new Date('2026-11-03T05:00:00Z') },
            ],
            KPI_METHODS,
        );
        const rows = await new FanpageKpiPostsService({ createQueryBuilder: jest.fn(() => qb) } as never).load([5], undefined, undefined, { limit: 1 });
        expect(rows.map((r) => r.id)).toEqual([2]);
    });

    it('bỏ trùng bài nằm ở 2 ngày KPI (giờ đăng đọc lệch): giữ bản ngày KPI muộn hơn, ngày đăng theo bản đó; kèm tương tác + ngày KPI', async () => {
        const qb = chainQb(
            [
                { id: 1, fanpageId: 5, externalId: 'a', title: 'cũ', url: null, publishedAt: new Date('2026-11-10T03:00:00Z'), reportDate: '2026-11-09', likes: 1, comments: 0, shares: null },
                { id: 9, fanpageId: 5, externalId: 'a', title: 'mới', url: null, publishedAt: new Date('2026-11-10T04:00:00Z'), reportDate: '2026-11-10', likes: '7', comments: '2', shares: '1' },
                { id: 3, fanpageId: 6, externalId: 'a', title: 'Page khác', url: null, publishedAt: new Date('2026-11-10T04:00:00Z'), reportDate: new Date(2026, 10, 10), likes: 0, comments: 0, shares: 0 },
            ],
            KPI_METHODS,
        );
        const rows = await new FanpageKpiPostsService({ createQueryBuilder: jest.fn(() => qb) } as never).load([5, 6]);
        expect(rows.map((r) => [r.id, r.fanpageId, r.kpiDate, r.likes, r.comments, r.shares])).toEqual([
            [9, 5, '2026-11-10', 7, 2, 1],
            [3, 6, '2026-11-10', 0, 0, 0],
        ]);
        expect(dedupeKpiPosts([{ id: 2, fanpageId: 1, externalId: 'x', kpiDate: '2026-11-10' }, { id: 5, fanpageId: 1, externalId: 'x', kpiDate: '2026-11-10' }]).map((r) => r.id)).toEqual([5]);
    });

    it('countKpiPostsByPageDate đếm theo (Page, ngày)', () => {
        const m = countKpiPostsByPageDate([
            { fanpageId: 1, date: '2026-11-10' },
            { fanpageId: 1, date: '2026-11-10' },
            { fanpageId: 2, date: '2026-11-11' },
        ]);
        expect(m.get(1)?.get('2026-11-10')).toBe(2);
        expect(m.get(2)?.get('2026-11-11')).toBe(1);
    });
});

describe('Màn Fanpage gộp bài viết bot quét', () => {
    const user = { id: 1, role: 'admin', departmentId: null } as never;
    const page = (id: number, over: Record<string, unknown> = {}) => ({ id, name: `P${id}`, archivedAt: null, healthStatus: null, targetPostsPerWeek: null, ...over });
    const kpiStub = (map: Record<number, Record<string, number>>) => ({
        countByPageDate: jest.fn().mockResolvedValue(new Map(Object.entries(map).map(([id, d]) => [Number(id), new Map(Object.entries(d))]))),
        load: jest.fn(),
    });
    const stats = (pages: unknown[], postRepo: unknown, kpi: unknown) => {
        const access = { scopesForKey: jest.fn().mockResolvedValue({ view: 'all', flagScopes: {}, managed: [] }), assertPageAccess: jest.fn() };
        const scoped = { load: jest.fn().mockResolvedValue(pages) };
        return new FanpageStatsService(postRepo as never, access as never, scoped as never, { followerSeries: jest.fn().mockResolvedValue(new Map()) } as never, undefined, kpi as never);
    };
    const STATS_METHODS = ['select', 'addSelect', 'where', 'andWhere', 'groupBy', 'addGroupBy'];

    it('heatmap: ô có cả reel lẫn bài viết cộng dồn; ngày chỉ có bài viết vẫn sáng', async () => {
        const reel = chainQb([{ d: '2026-11-10', c: '1' }], STATS_METHODS);
        const kpi = kpiStub({ 5: { '2026-11-10': 2, '2026-11-09': 1 } });
        const hm = await stats([], { createQueryBuilder: jest.fn(() => reel) }, kpi).heatmap(5, 12, user);
        const count = (d: string) => hm.cells.find((c) => c.date === d)?.count;
        expect(count('2026-11-10')).toBe(3);
        expect(count('2026-11-09')).toBe(1);
        expect(kpi.countByPageDate).toHaveBeenCalledWith([5], hm.from, hm.to);
    });

    it('summary: bài viết cộng vào số bài theo Page/ngày và kỳ trước; Page chỉ có bài viết vẫn có bài', async () => {
        const daily = chainQb([{ id: 1, d: '2026-11-10', posts: '1', views: '100', withViews: '1', likes: 0, comments: 0, shares: 0 }], STATS_METHODS);
        const prev = chainQb([], STATS_METHODS);
        const postRepo = { createQueryBuilder: jest.fn().mockReturnValueOnce(daily).mockReturnValueOnce(prev) };
        // lần gọi 1 (dailyAgg, kỳ này): P1 +2 cùng ngày, P2 chỉ có bài viết; lần 2 (postAgg, kỳ trước): P1 có 3 bài viết
        const kpi = {
            countByPageDate: jest
                .fn()
                .mockResolvedValueOnce(new Map([[1, new Map([['2026-11-10', 2]])], [2, new Map([['2026-11-11', 1]])]]))
                .mockResolvedValueOnce(new Map([[1, new Map([['2026-11-01', 3]])]])),
        };
        const r = await stats([page(1), page(2)], postRepo, kpi).summary(user, { from: '2026-11-06', to: '2026-11-12' });
        expect(r.totals).toMatchObject({ posts: 4, postsPrev: 3, views: 100 }); // reel 1 + bài viết 3 ; kỳ trước 3 bài viết
        expect(r.perPage?.find((p) => p.id === 2)).toMatchObject({ posts: 1 });
    });

    it('posts: tổng theo tuần + theo Page tính cả bài viết; activeDays = hợp ngày reel ∪ bài viết', async () => {
        const perPage = chainQb([{ id: 1, c: '1', days: '1', last: '2026-11-10' }], STATS_METHODS);
        const perDate = chainQb([{ d: '2026-11-10', c: '1' }], STATS_METHODS);
        const reelDays = chainQb([{ id: 1, d: '2026-11-10' }], STATS_METHODS);
        const postRepo = { createQueryBuilder: jest.fn().mockReturnValueOnce(perPage).mockReturnValueOnce(perDate).mockReturnValueOnce(reelDays) };
        const kpi = kpiStub({ 1: { '2026-11-10': 1, '2026-11-11': 2 } });
        const r = await stats([page(1)], postRepo, kpi).posts(user, { from: '2026-11-06', to: '2026-11-12' });
        expect(r.totalPosts).toBe(4);
        expect(r.perPage?.[0]).toMatchObject({ id: 1, posts: 4, activeDays: 2, lastPostDate: '2026-11-11' }); // 10/11 trùng ngày nên chỉ 2 ngày
    });

    it('tab Bài đăng: bài viết có id ÂM, kind=post, source=bot, chỉ xem; xen đúng theo ngày mới -> cũ', async () => {
        const qb: Record<string, jest.Mock> = {};
        for (const m of ['leftJoin', 'addSelect', 'where', 'orderBy', 'addOrderBy']) qb[m] = jest.fn(() => qb);
        qb.getMany = jest.fn().mockResolvedValue([
            { id: 11, postedDate: '2026-11-10', url: 'reel' },
            { id: 12, postedDate: '2026-11-01', url: 'reel2' },
        ]);
        const kpi = {
            load: jest.fn().mockResolvedValue([
                { id: 7, fanpageId: 5, externalId: 'x1', title: 'Bài viết', url: null, publishedAt: new Date('2026-11-11T05:00:00Z'), date: '2026-11-11', kpiDate: '2026-11-10', likes: 12, comments: 3, shares: null },
                { id: 8, fanpageId: 5, externalId: 'x2', title: null, url: 'https://f/x2', publishedAt: new Date('2026-11-10T05:00:00Z'), date: '2026-11-10' },
            ]),
        };
        const access = { assertPageAccess: jest.fn().mockResolvedValue({}) };
        const svc = new FanpagePostsService({ createQueryBuilder: jest.fn(() => qb) } as never, access as never, undefined, kpi as never);
        const items = await svc.list(5, user);
        expect(items.map((i) => i.id)).toEqual([-7, 11, -8, 12]); // 11/11 bài viết, 10/11 reel rồi bài viết, 01/11 reel
        expect(items[0]).toMatchObject({ kind: 'post', source: 'bot', url: '', views: null, note: null, postedDate: '2026-11-11', externalId: 'x1' });
        // Liên kết với trang KPI: cùng số tương tác bên KPI + ngày KPI để mở đúng ngày.
        expect(items[0]).toMatchObject({ likes: 12, comments: 3, shares: null, kpiDate: '2026-11-10' });
        expect(kpi.load).toHaveBeenCalledWith([5], undefined, undefined, { limit: expect.any(Number) });
    });

    it('xếp hạng: bài viết bot tính vào tổng bài của Page để tuần đạt mục tiêu, nhưng KHÔNG ghi công cho nhân viên', async () => {
        const build = (kpiRows: unknown[]) => {
            const postQb = chainQb([], ['select', 'where', 'andWhere']);
            const snapQb = chainQb([{ fanpageId: 1, snapshotDate: '2026-10-07', createdById: 10 }], ['select', 'where', 'andWhere']);
            const access = { scopesForKey: jest.fn().mockResolvedValue({ view: 'all', managed: [] }) };
            const scoped = { loadTrackable: jest.fn().mockResolvedValue([{ id: 1, targetPostsPerWeek: 1, archivedAt: null, owners: [{ id: 10 }] }]) };
            const userRepo = { find: jest.fn().mockResolvedValue([{ id: 10, name: 'A', employeeCode: null, departmentId: null }]) };
            const kpi = { load: jest.fn().mockResolvedValue(kpiRows) };
            return new FanpageRankingsService(
                { createQueryBuilder: jest.fn(() => postQb) } as never,
                { createQueryBuilder: jest.fn(() => snapQb) } as never,
                userRepo as never,
                access as never,
                scoped as never,
                kpi as never,
            );
        };
        const q = { from: '2026-10-05', to: '2026-10-11' };
        const without = await build([]).rankings(user, q);
        const withKpi = await build([{ id: 1, fanpageId: 1, externalId: 'k', url: null, date: '2026-10-08' }]).rankings(user, q);
        expect(withKpi.rows[0].posts).toBe(0); // bài viết bot không ghi công cho ai
        expect(withKpi.rows[0].weeksOnTarget).toBe(1);
        expect(without.rows[0].weeksOnTarget).toBe(0);
    });

    it('export sheet Bài đăng: thêm bài viết bot (không người ghi / lượt xem / ghi chú), giữ thứ tự Page tăng dần - ngày mới -> cũ', async () => {
        const qb = chainQb([{ fanpageId: 2, postedDate: '2026-11-10', title: 'Reel', url: 'u', createdBy: { name: 'A' }, views: 9, note: 'n' }], ['leftJoin', 'addSelect', 'where', 'andWhere', 'orderBy', 'addOrderBy']);
        qb.limit = jest.fn(() => qb);
        const kpi = { load: jest.fn().mockResolvedValue([{ id: 1, fanpageId: 1, externalId: 'k', title: null, url: null, date: '2026-11-11' }, { id: 2, fanpageId: 2, externalId: 'k2', title: 'Viết', url: 'https://f/2', date: '2026-11-11' }]) };
        const svc = Object.assign(Object.create(FanpageExportService.prototype), { postRepo: { createQueryBuilder: jest.fn(() => qb) }, kpiPosts: kpi });
        const res = await svc.loadPosts([1, 2], '2026-11-01', '2026-11-12');
        expect(res.truncated).toBe(false);
        expect(res.rows.map((r: { fanpageId: number; postedDate: string }) => [r.fanpageId, r.postedDate])).toEqual([[1, '2026-11-11'], [2, '2026-11-11'], [2, '2026-11-10']]);
        expect(res.rows[0]).toMatchObject({ url: '', createdBy: null, views: null, note: null }); // url trống thay vì null (cột Link bài)
        expect(kpi.load).toHaveBeenCalledWith([1, 2], '2026-11-01', '2026-11-12', { limit: expect.any(Number) });
    });

    it('outcomes: số bài của Page trong kỳ gồm cả bài viết bot (cho "khách / bài")', async () => {
        const qb = chainQb([{ fanpageId: 1, cnt: '2' }], ['select', 'addSelect', 'where', 'andWhere', 'groupBy']);
        const kpi = { countByPageDate: jest.fn().mockResolvedValue(new Map([[1, new Map([['2026-11-10', 1], ['2026-11-11', 2]])], [3, new Map([['2026-11-11', 1]])]])) };
        const svc = Object.assign(Object.create(FanpageOutcomesService.prototype), { postRepo: { createQueryBuilder: jest.fn(() => qb) }, kpiPosts: kpi });
        const m: Map<number, number> = await svc.countPosts([1, 3], '2026-11-01', '2026-11-12');
        expect([...m]).toEqual([[1, 5], [3, 1]]); // P1: 2 reel + 3 bài viết ; P3 chỉ có bài viết
    });
});
