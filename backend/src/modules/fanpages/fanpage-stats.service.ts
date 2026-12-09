import { BadRequestException, Injectable, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { FanpagePost } from '../../database/entities/fanpage-post.entity';
import { Fanpage } from '../../database/entities/fanpage.entity';
import { todayVnStr } from '../../common/utils/date-vn.util';
import { GrowthQueryDto, StatsRangeQueryDto, TopPostsQueryDto } from './dto/fanpage-metrics.dto';
import { FanpageAccessService, FanpageCaller } from './fanpage-access.service';
import { FANPAGE_BATCH_SIZE } from './fanpage-insights.service';
import { FanpageMetricsService } from './fanpage-metrics.service';
import { FanpageScopedQuery, FanpageSqlFilters, requireViewScope } from './fanpage-scoped-query';
import { StatsSummary, SummaryDayInput, buildStatsSummary } from './helpers/fanpage-stats-summary.helper';
import { isTrackedPage } from './helpers/fanpage-cadence.helper';
import {
    FANPAGE_STATS_MAX_COMPARE,
    GrowthGroupBy,
    Heatmap,
    WeeklyPostBucket,
    bucketPostsByWeek,
    buildGrowthBuckets,
    buildGrowthSeries,
    buildHeatmap,
    pickGrowthGroupBy,
    resolveStatsRange,
    windowGain,
} from './helpers/fanpage-metrics.helper';
import { addDays } from '../utms/helpers/utm-stats.helper';
import { TeamStatsQueryDto } from './dto/fanpage-team.dto';
import { FanpageTeamsService } from './fanpage-teams.service';
import { FanpageKpiPostsService } from './fanpage-kpi-posts.service';
import { daysBetween } from './helpers/fanpage-cadence.helper';
import { TeamCompareRow, compareTeams } from './helpers/fanpage-teams.helper';

const chunk = <T>(arr: T[], size: number): T[][] => {
    const out: T[][] = [];
    for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
    return out;
};

/** Bộ lọc Page dùng chung cho các khối thống kê (cùng nghĩa với danh sách Page). */
export type StatsPageFilters = Pick<StatsRangeQueryDto, 'platformId' | 'ownerId' | 'healthStatusId' | 'teamId' | 'utmId' | 'search'>;

export interface StatsSummaryResponse extends StatsSummary {
    from: string;
    to: string;
    /** Kỳ trước cùng độ dài (so sánh số bài). */
    prevFrom: string;
    prevTo: string;
}

export interface GrowthResponse {
    from: string;
    to: string;
    groupBy: GrowthGroupBy;
    points: Array<{ key: string; total: number; pagesWithData: number }>;
    perPage: Array<{ id: number; name: string; values: Array<number | null> }>;
    /** Page trong phạm vi nhưng chưa có số liệu nào -> bỏ khỏi tổng (PLAN 3.6). */
    pagesWithoutMetrics: number;
    totalPages: number;
    /** Tổng follower tăng/giảm trong kỳ, chỉ cộng Page ĐỦ dữ liệu để so (≥ 2 mốc). */
    gain: { total: number; pagesWithGain: number };
    /** Bảng theo Page (đủ dữ liệu), tăng nhiều nhất trước - kèm mốc so sánh để không hiểu nhầm. */
    pageRows: Array<{ id: number; name: string; followers: number; latestDate: string; gain: number; baselineDate: string }>;
    /** Danh sách Page để chọn so sánh trên chart. */
    pages: Array<{ id: number; name: string }>;
}

export interface TeamsStatsResponse {
    from: string;
    to: string;
    /** Kỳ trước cùng độ dài (để so sánh số bài). */
    prevFrom: string;
    prevTo: string;
    groupBy: GrowthGroupBy;
    buckets: string[];
    teams: TeamCompareRow[];
}

export interface PostsStatsResponse {
    from: string;
    to: string;
    weeks: WeeklyPostBucket[];
    totalPosts: number;
    /** Tổng mục tiêu bài/tuần của các Page đang theo dõi trong phạm vi (đường ngang trên chart); 0 = chưa Page nào đặt mục tiêu. */
    weeklyTarget: number;
    /** Chi tiết từng Page trong kỳ (số bài, số ngày có bài, bài gần nhất, mục tiêu/tuần) - sắp nhiều bài trước. */
    perPage?: Array<{ id: number; name: string; posts: number; activeDays: number; lastPostDate: string | null; targetPerWeek: number | null; tracked: boolean }>;
}

export interface TopPostRow {
    id: number;
    fanpageId: number;
    fanpageName: string;
    title: string | null;
    url: string;
    postedDate: string | null;
    views: number | null;
}

export interface TopPostsResponse {
    from: string;
    to: string;
    posts: TopPostRow[];
    /** Bài có ngày đăng trong kỳ nhưng chưa nhập số liệu nào - FE ghi chú "N bài chưa nhập số liệu". */
    postsWithoutMetrics: number;
}

type RawTopPost = {
    id: number | string;
    fanpageId: number | string;
    title: string | null;
    url: string;
    postedDate: string | null;
    views: number | string | null;
};

const nOrNull = (v: number | string | null): number | null => (v == null ? null : Number(v));

/**
 * Thống kê Fanpage (tab "Thống kê" - A3, C1, C4). Phạm vi Page do `fanpage_stats.view` quyết định, dựng bằng CÙNG
 * `FanpageScopedQuery` với danh sách (X3). Chỉ Page chưa lưu trữ. Mọi số liệu = nhập tay hoặc dữ liệu nội bộ sẵn có.
 */
@Injectable()
export class FanpageStatsService {
    constructor(
        @InjectRepository(FanpagePost)
        private readonly postRepo: Repository<FanpagePost>,
        private readonly access: FanpageAccessService,
        private readonly scoped: FanpageScopedQuery,
        private readonly metrics: FanpageMetricsService,
        // @Optional để test cũ không phải dựng.
        @Optional() private readonly teamsService?: FanpageTeamsService,
        // Bài viết bot quét (fanpage_kpi_clips, kind='post') - cộng vào số bài / heatmap. @Optional để test cũ không phải dựng.
        @Optional() private readonly kpiPosts?: FanpageKpiPostsService,
    ) { }

    private range(q: StatsRangeQueryDto): { from: string; to: string } {
        const r = resolveStatsRange(q.from, q.to, todayVnStr());
        if (!r.ok) throw new BadRequestException(r.message);
        return { from: r.from, to: r.to };
    }

    /**
     * Page trong phạm vi `fanpage_stats.view`, chưa lưu trữ, đã áp bộ lọc (nền tảng / người phụ trách / tình trạng / UTM / tìm kiếm ở SQL;
     * Team = team của người phụ trách CHÍNH, lọc sau - giống danh sách Page; teamId = 0 -> Page chưa có team).
     */
    async scopedPages(user: FanpageCaller, f: StatsPageFilters = {}): Promise<Fanpage[]> {
        const scopes = await this.access.scopesForKey(user, 'fanpage_stats.view');
        requireViewScope(scopes);
        const sql: FanpageSqlFilters = { archived: 'false' };
        if (f.platformId != null) sql.platformId = f.platformId;
        if (f.ownerId != null) sql.ownerId = f.ownerId;
        if (f.healthStatusId != null) sql.healthStatusId = f.healthStatusId;
        if (f.utmId != null) sql.utmId = f.utmId;
        if (f.search?.trim()) sql.search = f.search.trim();
        const pages = await this.scoped.load(user, scopes, sql);
        if (f.teamId == null) return pages;
        const teamOf = this.teamsService ? await this.teamsService.teamByUser() : new Map<number, { id: number }>();
        return pages.filter((p) => (p.ownerId != null ? (teamOf.get(p.ownerId)?.id ?? 0) : 0) === f.teamId);
    }

    /** `GET /fanpages/stats/growth` - chuỗi follower tổng (+ vài Page để so sánh) theo tuần/tháng, carry-forward (PLAN 3.6). */
    async growth(user: FanpageCaller, q: GrowthQueryDto): Promise<GrowthResponse> {
        const { from, to } = this.range(q);
        const groupBy = q.groupBy ?? pickGrowthGroupBy(from, to);
        const pages = await this.scopedPages(user, q);
        const ids = pages.map((p) => p.id);
        const nameOf = new Map(pages.map((p) => [p.id, p.name]));

        const compare = [...new Set(q.pageIds ?? [])].filter((id) => nameOf.has(id)); // Page ngoài phạm vi bị bỏ qua, không báo lỗi lộ thông tin
        if (compare.length > FANPAGE_STATS_MAX_COMPARE) throw new BadRequestException(`Chỉ so sánh tối đa ${FANPAGE_STATS_MAX_COMPARE} Page`);

        const seriesByPage = await this.metrics.followerSeries(ids, from, to);
        const input = ids.map((id) => ({ id, rows: seriesByPage.get(id) ?? [] }));
        const series = buildGrowthSeries(input, buildGrowthBuckets(from, to, groupBy), new Set(compare));

        let total = 0;
        const pageRows: GrowthResponse['pageRows'] = [];
        for (const p of input) {
            const g = windowGain(p.rows, from, to);
            if (!g) continue;
            total += g.gain;
            const latest = p.rows.filter((r) => r.date <= to).pop();
            pageRows.push({ id: p.id, name: nameOf.get(p.id) ?? '', followers: latest?.value ?? 0, latestDate: g.latestDate, gain: g.gain, baselineDate: g.baselineDate });
        }
        pageRows.sort((a, b) => b.gain - a.gain || a.name.localeCompare(b.name, 'vi'));

        return {
            from,
            to,
            groupBy,
            points: series.points,
            perPage: series.perPage.map((p) => ({ id: p.id, name: nameOf.get(p.id) ?? '', values: p.values })),
            pagesWithoutMetrics: series.pagesWithoutMetrics,
            totalPages: ids.length,
            gain: { total, pagesWithGain: pageRows.length },
            pageRows,
            pages: pages.map((p) => ({ id: p.id, name: p.name })).sort((a, b) => a.name.localeCompare(b.name, 'vi')),
        };
    }

    /**
     * `GET /fanpages/stats/teams` - SO SÁNH CÁC TEAM trong kỳ: follower cuối kỳ / tăng / % tăng, số bài kỳ này vs kỳ trước
     * cùng độ dài, lượt xem / cảm xúc / bình luận / chia sẻ của bài, chuỗi follower theo tuần / tháng để vẽ biểu đồ.
     * Phạm vi Page = `fanpage_stats.view` (giống các khối thống kê khác). Page thuộc team của người phụ trách CHÍNH.
     */
    async teams(user: FanpageCaller, q: TeamStatsQueryDto): Promise<TeamsStatsResponse> {
        const { from, to } = this.range(q);
        const groupBy = q.groupBy ?? pickGrowthGroupBy(from, to);
        const span = daysBetween(from, to) + 1;
        const prevTo = addDays(from, -1);
        const prevFrom = addDays(from, -span);
        const pages = await this.scopedPages(user, q);
        const ids = pages.map((p) => p.id);

        const [series, cur, prev, teams] = await Promise.all([
            this.metrics.followerSeries(ids, from, to),
            this.postAgg(ids, from, to),
            this.postAgg(ids, prevFrom, prevTo),
            this.teamsService ? this.teamsService.list() : Promise.resolve([]),
        ]);
        const userTeam = new Map<number, number>();
        for (const t of teams) for (const m of t.members) userTeam.set(m.id, t.id);
        const buckets = buildGrowthBuckets(from, to, groupBy);
        const rows = compareTeams(
            teams.map((t) => ({ id: t.id, name: t.name, color: t.color, sortOrder: t.sortOrder, memberCount: t.members.length })),
            userTeam,
            pages.map((p) => {
                const c = cur.get(p.id);
                return {
                    id: p.id,
                    ownerId: p.ownerId ?? null,
                    followers: series.get(p.id) ?? [],
                    posts: c?.posts ?? 0,
                    postsPrev: prev.get(p.id)?.posts ?? 0,
                    views: c?.views ?? 0,
                    likes: c?.likes ?? 0,
                    comments: c?.comments ?? 0,
                    shares: c?.shares ?? 0,
                };
            }),
            from,
            to,
            buckets,
        );
        return { from, to, prevFrom, prevTo, groupBy, buckets: buckets.map((b) => b.key), teams: rows };
    }

    /** Số bài + tổng lượt xem / tương tác theo Page, ngày đăng trong [from, to]. */
    private async postAgg(ids: number[], from: string, to: string) {
        const out = new Map<number, { posts: number; views: number; likes: number; comments: number; shares: number }>();
        for (const batch of chunk(ids, FANPAGE_BATCH_SIZE)) {
            const rows = await this.postRepo
                .createQueryBuilder('p')
                .select('p.fanpage_id', 'id')
                .addSelect('COUNT(*)', 'posts')
                .addSelect('COALESCE(SUM(p.views), 0)', 'views')
                .addSelect('COALESCE(SUM(p.likes), 0)', 'likes')
                .addSelect('COALESCE(SUM(p.comments), 0)', 'comments')
                .addSelect('COALESCE(SUM(p.shares), 0)', 'shares')
                .where('p.fanpage_id IN (:...ids)', { ids: batch })
                .andWhere('p.posted_date BETWEEN :from AND :to', { from, to })
                .groupBy('p.fanpage_id')
                .getRawMany<Record<'id' | 'posts' | 'views' | 'likes' | 'comments' | 'shares', string | number>>();
            for (const r of rows) {
                out.set(Number(r.id), { posts: Number(r.posts), views: Number(r.views), likes: Number(r.likes), comments: Number(r.comments), shares: Number(r.shares) });
            }
        }
        // Bài viết bot quét: chỉ cộng SỐ BÀI (bài viết không có lượt xem; không đưa vào lượt xem / tương tác).
        const kpi = (await this.kpiPosts?.countByPageDate(ids, from, to)) ?? new Map<number, Map<string, number>>();
        for (const [id, byDate] of kpi) {
            const n = [...byDate.values()].reduce((s, v) => s + v, 0);
            const cur = out.get(id) ?? { posts: 0, views: 0, likes: 0, comments: 0, shares: 0 };
            out.set(id, { ...cur, posts: cur.posts + n });
        }
        return out;
    }

    /**
     * `GET /fanpages/stats/summary` - tổng hợp kỳ: số bài (so kỳ trước), ngày có bài, tuần đạt mục tiêu, lượt xem / tương tác,
     * phân bổ theo thứ trong tuần / nền tảng / người phụ trách và bảng chi tiết từng Page. Cùng phạm vi + bộ lọc với các khối khác.
     */
    async summary(user: FanpageCaller, q: StatsRangeQueryDto): Promise<StatsSummaryResponse> {
        const { from, to } = this.range(q);
        const span = daysBetween(from, to) + 1;
        const prevTo = addDays(from, -1);
        const prevFrom = addDays(from, -span);
        const pages = await this.scopedPages(user, q);
        const ids = pages.map((p) => p.id);
        const [days, prev] = await Promise.all([this.dailyAgg(ids, from, to), this.postAgg(ids, prevFrom, prevTo)]);
        const prevPosts = new Map([...prev].map(([id, v]) => [id, v.posts]));
        const summary = buildStatsSummary({
            from,
            to,
            days,
            prevPosts,
            pages: pages.map((p) => {
                const primary = p.owner ?? (p.owners ?? [])[0] ?? null;
                return {
                    id: p.id,
                    name: p.name,
                    url: p.url,
                    platform: p.platform ? { id: p.platform.id, name: p.platform.name, color: p.platform.color ?? null } : null,
                    owner: primary ? { id: primary.id, name: primary.name } : null,
                    targetPerWeek: p.targetPostsPerWeek ?? null,
                    tracked: isTrackedPage({ archivedAt: p.archivedAt, healthIsBlocking: p.healthStatus?.isBlocking ?? null }),
                };
            }),
        });
        return { from, to, prevFrom, prevTo, ...summary };
    }

    /** Số bài / lượt xem / tương tác theo (Page, ngày đăng) trong [from, to]. */
    private async dailyAgg(ids: number[], from: string, to: string): Promise<SummaryDayInput[]> {
        const out: SummaryDayInput[] = [];
        for (const batch of chunk(ids, FANPAGE_BATCH_SIZE)) {
            const rows = await this.postRepo
                .createQueryBuilder('p')
                .select('p.fanpage_id', 'id')
                .addSelect("DATE_FORMAT(p.posted_date, '%Y-%m-%d')", 'd')
                .addSelect('COUNT(*)', 'posts')
                .addSelect('COALESCE(SUM(p.views), 0)', 'views')
                .addSelect('COUNT(p.views)', 'withViews')
                .addSelect('COALESCE(SUM(p.likes), 0)', 'likes')
                .addSelect('COALESCE(SUM(p.comments), 0)', 'comments')
                .addSelect('COALESCE(SUM(p.shares), 0)', 'shares')
                .where('p.fanpage_id IN (:...ids)', { ids: batch })
                .andWhere('p.posted_date BETWEEN :from AND :to', { from, to })
                .groupBy('p.fanpage_id')
                .addGroupBy('p.posted_date')
                .getRawMany<Record<'id' | 'd' | 'posts' | 'views' | 'withViews' | 'likes' | 'comments' | 'shares', string | number>>();
            for (const r of rows) {
                out.push({
                    pageId: Number(r.id),
                    date: String(r.d),
                    posts: Number(r.posts),
                    views: Number(r.views),
                    postsWithViews: Number(r.withViews),
                    likes: Number(r.likes),
                    comments: Number(r.comments),
                    shares: Number(r.shares),
                });
            }
        }
        // Bài viết bot quét: cộng số bài vào đúng (Page, ngày); không có lượt xem / tương tác nên chỉ tăng `posts`.
        const kpi = (await this.kpiPosts?.countByPageDate(ids, from, to)) ?? new Map<number, Map<string, number>>();
        const index = new Map(out.map((d) => [`${d.pageId}|${d.date}`, d]));
        for (const [pageId, byDate] of kpi) {
            for (const [date, n] of byDate) {
                const cur = index.get(`${pageId}|${date}`);
                if (cur) cur.posts += n;
                else {
                    const added: SummaryDayInput = { pageId, date, posts: n, views: 0, postsWithViews: 0, likes: 0, comments: 0, shares: 0 };
                    out.push(added);
                    index.set(`${pageId}|${date}`, added);
                }
            }
        }
        return out;
    }

    /** `GET /fanpages/stats/posts` - số bài theo tuần Thứ Hai-CN (bài không có ngày đăng KHÔNG tính - PLAN 3.3). */
    async posts(user: FanpageCaller, q: StatsRangeQueryDto): Promise<PostsStatsResponse> {
        const { from, to } = this.range(q);
        const pages = await this.scopedPages(user, q);
        const counts = new Map<string, number>();
        const byPage = new Map<number, { posts: number; activeDays: number; last: string | null }>();
        for (const batch of chunk(pages.map((p) => p.id), FANPAGE_BATCH_SIZE)) {
            const perPageRows = await this.postRepo
                .createQueryBuilder('p')
                .select('p.fanpage_id', 'id')
                .addSelect('COUNT(*)', 'c')
                .addSelect('COUNT(DISTINCT p.posted_date)', 'days')
                .addSelect("DATE_FORMAT(MAX(p.posted_date), '%Y-%m-%d')", 'last')
                .where('p.fanpage_id IN (:...ids)', { ids: batch })
                .andWhere('p.posted_date BETWEEN :from AND :to', { from, to })
                .groupBy('p.fanpage_id')
                .getRawMany<{ id: number | string; c: string | number; days: string | number; last: string | null }>();
            for (const r of perPageRows) byPage.set(Number(r.id), { posts: Number(r.c), activeDays: Number(r.days), last: r.last ?? null });
            const rows = await this.postRepo
                .createQueryBuilder('p')
                .select("DATE_FORMAT(p.posted_date, '%Y-%m-%d')", 'd')
                .addSelect('COUNT(*)', 'c')
                .where('p.fanpage_id IN (:...ids)', { ids: batch })
                .andWhere('p.posted_date BETWEEN :from AND :to', { from, to })
                .groupBy('p.posted_date')
                .getRawMany<{ d: string; c: string | number }>();
            for (const r of rows) counts.set(r.d, (counts.get(r.d) ?? 0) + Number(r.c));
        }
        // Bài viết bot quét: cộng vào số bài theo ngày / theo Page. `activeDays` = số ngày KHÁC NHAU có bài (reel ∪ bài viết).
        const kpi = (await this.kpiPosts?.countByPageDate(pages.map((p) => p.id), from, to)) ?? new Map<number, Map<string, number>>();
        if (kpi.size > 0) {
            const reelDays = new Map<number, Set<string>>();
            for (const batch of chunk([...kpi.keys()], FANPAGE_BATCH_SIZE)) {
                const dayRows = await this.postRepo
                    .createQueryBuilder('p')
                    .select('p.fanpage_id', 'id')
                    .addSelect("DATE_FORMAT(p.posted_date, '%Y-%m-%d')", 'd')
                    .where('p.fanpage_id IN (:...ids)', { ids: batch })
                    .andWhere('p.posted_date BETWEEN :from AND :to', { from, to })
                    .groupBy('p.fanpage_id')
                    .addGroupBy('p.posted_date')
                    .getRawMany<{ id: number | string; d: string }>();
                for (const r of dayRows) reelDays.set(Number(r.id), (reelDays.get(Number(r.id)) ?? new Set()).add(r.d));
            }
            for (const [pageId, byDate] of kpi) {
                const days = new Set(reelDays.get(pageId) ?? []);
                let n = 0;
                let last: string | null = null;
                for (const [date, c] of byDate) {
                    counts.set(date, (counts.get(date) ?? 0) + c);
                    days.add(date);
                    n += c;
                    if (!last || date > last) last = date;
                }
                const cur = byPage.get(pageId);
                byPage.set(pageId, {
                    posts: (cur?.posts ?? 0) + n,
                    activeDays: days.size,
                    last: cur?.last && last ? (cur.last > last ? cur.last : last) : (cur?.last ?? last),
                });
            }
        }
        const weeks = bucketPostsByWeek([...counts].map(([date, count]) => ({ date, count })), from, to);
        const weeklyTarget = pages
            .filter((p) => isTrackedPage({ archivedAt: p.archivedAt, healthIsBlocking: p.healthStatus?.isBlocking ?? null }))
            .reduce((sum, p) => sum + (p.targetPostsPerWeek ?? 0), 0);
        const perPage = pages
            .map((p) => {
                const b = byPage.get(p.id);
                return {
                    id: p.id,
                    name: p.name,
                    posts: b?.posts ?? 0,
                    activeDays: b?.activeDays ?? 0,
                    lastPostDate: b?.last ?? null,
                    targetPerWeek: p.targetPostsPerWeek ?? null,
                    tracked: isTrackedPage({ archivedAt: p.archivedAt, healthIsBlocking: p.healthStatus?.isBlocking ?? null }),
                };
            })
            .sort((a, b) => b.posts - a.posts || a.name.localeCompare(b.name, 'vi'));
        return { from, to, weeks, totalPosts: weeks.reduce((s, w) => s + w.count, 0), weeklyTarget, perPage };
    }

    /** `GET /fanpages/stats/top-posts` - xếp theo Lượt xem; chỉ bài ĐÃ nhập lượt xem (bỏ NULL). */
    async topPosts(user: FanpageCaller, q: TopPostsQueryDto): Promise<TopPostsResponse> {
        const { from, to } = this.range(q);
        const limit = q.limit ?? 10;
        const pages = await this.scopedPages(user, q);
        const nameOf = new Map(pages.map((p) => [p.id, p.name]));

        const merged: RawTopPost[] = [];
        let postsWithoutMetrics = 0;
        for (const batch of chunk(pages.map((p) => p.id), FANPAGE_BATCH_SIZE)) {
            const base = () =>
                this.postRepo
                    .createQueryBuilder('p')
                    .where('p.fanpage_id IN (:...ids)', { ids: batch })
                    .andWhere('p.posted_date BETWEEN :from AND :to', { from, to });
            const [top, without] = await Promise.all([
                base()
                    .andWhere('p.views IS NOT NULL')
                    .select('p.id', 'id')
                    .addSelect('p.fanpage_id', 'fanpageId')
                    .addSelect('p.title', 'title')
                    .addSelect('p.url', 'url')
                    .addSelect("DATE_FORMAT(p.posted_date, '%Y-%m-%d')", 'postedDate')
                    .addSelect('p.views', 'views')
                    .orderBy('p.views', 'DESC')
                    .addOrderBy('p.id', 'DESC')
                    .limit(limit)
                    .getRawMany<RawTopPost>(),
                base().andWhere('p.views IS NULL').getCount(),
            ]);
            merged.push(...top);
            postsWithoutMetrics += without;
        }
        merged.sort((a, b) => Number(b.views) - Number(a.views) || Number(b.id) - Number(a.id));
        return {
            from,
            to,
            postsWithoutMetrics,
            posts: merged.slice(0, limit).map((r) => ({
                id: Number(r.id),
                fanpageId: Number(r.fanpageId),
                fanpageName: nameOf.get(Number(r.fanpageId)) ?? '',
                title: r.title,
                url: r.url,
                postedDate: r.postedDate,
                views: nOrNull(r.views),
            })),
        };
    }

    /** `GET /fanpages/:id/heatmap?weeks=12` - chỉ `{date,count}` (quyền `fanpages.view` trên Page đó). */
    async heatmap(fanpageId: number, weeks: number | undefined, user: FanpageCaller): Promise<Heatmap> {
        await this.access.assertPageAccess(user, 'fanpages.view', fanpageId, 'Bạn không có quyền xem Page này');
        const today = todayVnStr();
        const empty = buildHeatmap([], today, weeks ?? 12);
        const rows = await this.postRepo
            .createQueryBuilder('p')
            .select("DATE_FORMAT(p.posted_date, '%Y-%m-%d')", 'd')
            .addSelect('COUNT(*)', 'c')
            .where('p.fanpage_id = :id', { id: fanpageId })
            .andWhere('p.posted_date BETWEEN :from AND :to', { from: empty.from, to: addDays(empty.to, 0) })
            .groupBy('p.posted_date')
            .getRawMany<{ d: string; c: string | number }>();
        // Bài viết bot quét cũng làm sáng ô heatmap (cùng ngày VN với nhịp đăng).
        const merged = new Map(rows.map((r) => [r.d, Number(r.c)]));
        const kpi = (await this.kpiPosts?.countByPageDate([fanpageId], empty.from, empty.to))?.get(fanpageId);
        for (const [date, n] of kpi ?? []) merged.set(date, (merged.get(date) ?? 0) + n);
        return buildHeatmap([...merged].map(([date, count]) => ({ date, count })), today, weeks ?? 12);
    }
}