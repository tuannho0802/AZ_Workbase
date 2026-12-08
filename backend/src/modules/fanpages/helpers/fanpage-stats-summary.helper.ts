import { bucketPostsByWeek } from './fanpage-metrics.helper';

/**
 * Tổng hợp thống kê kỳ (tab "Thống kê" + sheet "Thống kê" khi xuất Excel) - HÀM THUẦN, không đụng DB.
 * Service nạp (Page đã áp scope + bộ lọc) + (số bài / lượt xem / tương tác theo Page × ngày đăng) rồi đưa vào đây.
 * Bài không có ngày đăng KHÔNG tính (giống số bài theo tuần - PLAN 3.3). Lượt xem chỉ cộng bài đã có số (bot quét).
 */

export interface SummaryPageInput {
    id: number;
    name: string;
    url?: string | null;
    platform: { id: number; name: string; color: string | null } | null;
    /** Người phụ trách CHÍNH. */
    owner: { id: number; name: string } | null;
    targetPerWeek: number | null;
    tracked: boolean;
}

/** 1 dòng (Page, ngày đăng). */
export interface SummaryDayInput {
    pageId: number;
    date: string;
    posts: number;
    /** Tổng lượt xem của các bài ĐÃ có số. */
    views: number;
    /** Số bài đã có lượt xem. */
    postsWithViews: number;
    likes: number;
    comments: number;
    shares: number;
}

export interface SummaryPerPage {
    id: number;
    name: string;
    url: string | null;
    platform: string | null;
    owner: string | null;
    posts: number;
    postsPrev: number;
    activeDays: number;
    views: number;
    postsWithViews: number;
    avgViews: number | null;
    likes: number;
    comments: number;
    shares: number;
    lastPostDate: string | null;
    targetPerWeek: number | null;
    /** Số tuần (Thứ Hai-CN) trong kỳ đạt mục tiêu; null = Page chưa đặt mục tiêu. */
    weeksHit: number | null;
    tracked: boolean;
}

export interface SummaryGroupRow {
    id: number | null;
    name: string;
    color?: string | null;
    pages: number;
    posts: number;
    views: number;
}

export interface StatsSummary {
    totals: {
        pages: number;
        trackedPages: number;
        /** Page đang theo dõi có ≥ 1 bài trong kỳ. */
        activeTrackedPages: number;
        /** Page đang theo dõi KHÔNG có bài nào trong kỳ. */
        idleTrackedPages: number;
        posts: number;
        postsPrev: number;
        /** % thay đổi số bài so với kỳ trước; null khi kỳ trước = 0. */
        postsChangePct: number | null;
        /** Số ngày (lịch) có ít nhất 1 bài. */
        activeDays: number;
        days: number;
        weeks: number;
        avgPostsPerWeek: number;
        /** Tổng mục tiêu bài/tuần của Page đang theo dõi; 0 = chưa đặt. */
        weeklyTarget: number;
        /** Số tuần tổng số bài ≥ tổng mục tiêu; null khi chưa đặt mục tiêu. */
        weeksHit: number | null;
        /** Page có mục tiêu: đạt mục tiêu bình quân (bài/tuần trung bình ≥ mục tiêu). */
        pagesWithTarget: number;
        pagesOnTarget: number;
        views: number;
        postsWithViews: number;
        avgViewsPerPost: number | null;
        likes: number;
        comments: number;
        shares: number;
    };
    weeks: Array<{ weekStart: string; weekEnd: string; count: number }>;
    /** Thứ Hai (index 0) ... Chủ Nhật (index 6). */
    byWeekday: Array<{ label: string; posts: number }>;
    byPlatform: SummaryGroupRow[];
    byOwner: SummaryGroupRow[];
    perPage: SummaryPerPage[];
}

export const WEEKDAY_LABELS = ['Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7', 'Chủ nhật'];

const round1 = (n: number): number => Math.round(n * 10) / 10;

/** 'YYYY-MM-DD' -> 0 = Thứ Hai ... 6 = Chủ Nhật. */
export function weekdayIndex(date: string): number {
    const d = new Date(`${date}T00:00:00.000Z`).getUTCDay(); // 0 = CN
    return (d + 6) % 7;
}

const spanDays = (from: string, to: string): number => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000) + 1;

export function buildStatsSummary(input: {
    from: string;
    to: string;
    pages: SummaryPageInput[];
    days: SummaryDayInput[];
    prevPosts: Map<number, number>;
}): StatsSummary {
    const { from, to, pages } = input;
    const pageIds = new Set(pages.map((p) => p.id));
    const days = input.days.filter((d) => pageIds.has(d.pageId) && d.date >= from && d.date <= to);

    const byDate = new Map<string, number>();
    const byWeekday = WEEKDAY_LABELS.map((label) => ({ label, posts: 0 }));
    const perPageDays = new Map<number, SummaryDayInput[]>();
    for (const d of days) {
        byDate.set(d.date, (byDate.get(d.date) ?? 0) + d.posts);
        byWeekday[weekdayIndex(d.date)].posts += d.posts;
        const arr = perPageDays.get(d.pageId) ?? [];
        arr.push(d);
        perPageDays.set(d.pageId, arr);
    }
    const weeks = bucketPostsByWeek([...byDate].map(([date, count]) => ({ date, count })), from, to);
    const weekCount = weeks.length;

    const perPage: SummaryPerPage[] = pages.map((p) => {
        const rows = perPageDays.get(p.id) ?? [];
        const sum = (k: 'posts' | 'views' | 'postsWithViews' | 'likes' | 'comments' | 'shares') => rows.reduce((s, r) => s + r[k], 0);
        const posts = sum('posts');
        const views = sum('views');
        const postsWithViews = sum('postsWithViews');
        let weeksHit: number | null = null;
        if (p.targetPerWeek && p.targetPerWeek > 0) {
            const pw = bucketPostsByWeek(rows.map((r) => ({ date: r.date, count: r.posts })), from, to);
            weeksHit = pw.filter((w) => w.count >= (p.targetPerWeek as number)).length;
        }
        return {
            id: p.id,
            name: p.name,
            url: p.url ?? null,
            platform: p.platform?.name ?? null,
            owner: p.owner?.name ?? null,
            posts,
            postsPrev: input.prevPosts.get(p.id) ?? 0,
            activeDays: new Set(rows.filter((r) => r.posts > 0).map((r) => r.date)).size,
            views,
            postsWithViews,
            avgViews: postsWithViews > 0 ? Math.round(views / postsWithViews) : null,
            likes: sum('likes'),
            comments: sum('comments'),
            shares: sum('shares'),
            lastPostDate: rows.length ? rows.reduce((m, r) => (r.date > m ? r.date : m), rows[0].date) : null,
            targetPerWeek: p.targetPerWeek ?? null,
            weeksHit,
            tracked: p.tracked,
        };
    });
    perPage.sort((a, b) => b.posts - a.posts || a.name.localeCompare(b.name, 'vi'));

    const group = (keyOf: (p: SummaryPageInput) => { id: number | null; name: string; color?: string | null }): SummaryGroupRow[] => {
        const out = new Map<string, SummaryGroupRow>();
        const byId = new Map(perPage.map((r) => [r.id, r]));
        for (const p of pages) {
            const k = keyOf(p);
            const key = String(k.id ?? 'none');
            const g = out.get(key) ?? { id: k.id, name: k.name, ...(k.color !== undefined ? { color: k.color } : {}), pages: 0, posts: 0, views: 0 };
            const r = byId.get(p.id);
            g.pages += 1;
            g.posts += r?.posts ?? 0;
            g.views += r?.views ?? 0;
            out.set(key, g);
        }
        return [...out.values()].sort((a, b) => b.posts - a.posts || b.pages - a.pages || a.name.localeCompare(b.name, 'vi'));
    };

    const tracked = perPage.filter((r) => r.tracked);
    const total = (k: 'posts' | 'postsPrev' | 'views' | 'postsWithViews' | 'likes' | 'comments' | 'shares') => perPage.reduce((s, r) => s + r[k], 0);
    const posts = total('posts');
    const postsPrev = total('postsPrev');
    const views = total('views');
    const postsWithViews = total('postsWithViews');
    const weeklyTarget = pages.filter((p) => p.tracked).reduce((s, p) => s + (p.targetPerWeek ?? 0), 0);
    const withTarget = tracked.filter((r) => r.targetPerWeek && r.targetPerWeek > 0);
    const daysInRange = spanDays(from, to);
    const perWeekOf = (n: number) => (daysInRange > 0 ? (n * 7) / daysInRange : 0);

    return {
        totals: {
            pages: pages.length,
            trackedPages: tracked.length,
            activeTrackedPages: tracked.filter((r) => r.posts > 0).length,
            idleTrackedPages: tracked.filter((r) => r.posts === 0).length,
            posts,
            postsPrev,
            postsChangePct: postsPrev > 0 ? round1(((posts - postsPrev) / postsPrev) * 100) : null,
            activeDays: [...byDate.values()].filter((c) => c > 0).length,
            days: daysInRange,
            weeks: weekCount,
            avgPostsPerWeek: round1(perWeekOf(posts)),
            weeklyTarget,
            weeksHit: weeklyTarget > 0 ? weeks.filter((w) => w.count >= weeklyTarget).length : null,
            pagesWithTarget: withTarget.length,
            pagesOnTarget: withTarget.filter((r) => perWeekOf(r.posts) >= (r.targetPerWeek as number)).length,
            views,
            postsWithViews,
            avgViewsPerPost: postsWithViews > 0 ? Math.round(views / postsWithViews) : null,
            likes: total('likes'),
            comments: total('comments'),
            shares: total('shares'),
        },
        weeks,
        byWeekday,
        byPlatform: group((p) => (p.platform ? { id: p.platform.id, name: p.platform.name, color: p.platform.color } : { id: null, name: 'Chưa có nền tảng', color: null })),
        byOwner: group((p) => (p.owner ? { id: p.owner.id, name: p.owner.name } : { id: null, name: 'Chưa có người phụ trách' })),
        perPage,
    };
}
