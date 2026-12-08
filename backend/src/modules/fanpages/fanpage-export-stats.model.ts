import { guardFormula } from '../leave-requests/leave-export.model';
import type { ExportCell, ExportChartModel, ExportColumn, ExportSheet, ExportTable } from '../leave-requests/leave-export.model';
import type { StatsSummary } from './helpers/fanpage-stats-summary.helper';

/**
 * Sheet "Thống kê" khi xuất Excel Fanpage - HÀM THUẦN (mirror form E của xuất nghỉ phép): các bảng số liệu xếp dọc ở cột A-E,
 * biểu đồ GỐC của Excel (sửa số trong bảng thì biểu đồ đổi theo) đặt bên phải; bảng rộng (chi tiết từng Page, top bài) nằm dưới.
 * Số liệu lấy từ CÙNG các API của tab "Thống kê" (phạm vi `fanpage_stats.view` + bộ lọc Page) nên khớp với màn hình.
 */

export interface StatsSheetInput {
    from: string;
    to: string;
    prevFrom: string;
    prevTo: string;
    summary: StatsSummary;
    growth: {
        groupBy: 'week' | 'month';
        points: Array<{ key: string; total: number; pagesWithData: number }>;
        gain: { total: number; pagesWithGain: number };
        pagesWithoutMetrics: number;
    } | null;
    topPosts: Array<{ fanpageName: string; postedDate: string | null; title: string | null; url: string; views: number | null }>;
    /** Mô tả bộ lọc đang áp dụng (vd "Nền tảng: Facebook · Team: Sale 1"); rỗng = toàn bộ Page trong phạm vi. */
    filterText: string;
}

export const STATS_SHEET_NAME = 'Thống kê';
const TOP_PAGES_CHART = 10;
const PALETTE = ['1677FF', '52C41A', 'FA8C16', 'EB2F96', '722ED1', '13C2C2', 'FAAD14', 'F5222D', '2F54EB', 'A0D911'];

const text = (v: string | null | undefined): string => guardFormula(v ?? '');
const col = (key: string, header: string, type: ExportColumn['type'], width: number): ExportColumn => ({ key, header, type, width });
const dm = (ymd: string): string => `${ymd.slice(8, 10)}/${ymd.slice(5, 7)}`;
const dmy = (ymd: string): string => `${ymd.slice(8, 10)}/${ymd.slice(5, 7)}/${ymd.slice(0, 4)}`;

function table(id: string, title: string, columns: ExportColumn[], rows: ExportCell[][], note?: string, totalsRow?: ExportCell[]): ExportTable {
    return {
        id,
        title,
        columns,
        rows,
        totalRows: rows.length,
        truncated: false,
        ...(totalsRow && rows.length ? { totalsRow } : {}),
        ...(note ? { note } : {}),
    };
}

const hex = (c: string | null | undefined, i: number): string => {
    const h = (c ?? '').replace('#', '');
    return /^[0-9A-Fa-f]{6}$/.test(h) ? h.toUpperCase() : PALETTE[i % PALETTE.length];
};

export function buildStatsSheet(input: StatsSheetInput): ExportSheet {
    const { summary: s, growth: g } = input;
    const t = s.totals;
    const tables: ExportTable[] = [];
    const charts: ExportChartModel[] = [];

    // 1) Tổng quan kỳ
    const overview: ExportCell[][] = [
        ['Kỳ thống kê', `${dmy(input.from)} - ${dmy(input.to)}`, `${t.days} ngày · ${t.weeks} tuần (Thứ 2 - CN)`],
        ['Bộ lọc', input.filterText || 'Tất cả Page trong phạm vi', null],
        ['Số Page', t.pages, `${t.trackedPages} Page đang theo dõi`],
        ['Page có bài / đang theo dõi', `${t.activeTrackedPages}/${t.trackedPages}`, t.idleTrackedPages > 0 ? `${t.idleTrackedPages} Page không có bài trong kỳ` : null],
        ['Tổng bài', t.posts, `Kỳ trước (${dmy(input.prevFrom)} - ${dmy(input.prevTo)}): ${t.postsPrev}`],
        ['Thay đổi so với kỳ trước (%)', t.postsChangePct, t.postsChangePct == null ? 'Kỳ trước không có bài' : null],
        ['Bài trung bình mỗi tuần', t.avgPostsPerWeek, t.weeklyTarget > 0 ? `Tổng mục tiêu: ${t.weeklyTarget} bài/tuần` : 'Chưa đặt mục tiêu bài/tuần'],
        ['Tuần đạt mục tiêu', t.weeksHit == null ? null : `${t.weeksHit}/${t.weeks}`, t.weeksHit == null ? 'Chưa đặt mục tiêu' : null],
        ['Page đạt mục tiêu (bình quân)', t.pagesWithTarget ? `${t.pagesOnTarget}/${t.pagesWithTarget}` : null, 'Bài/tuần trung bình ≥ mục tiêu của Page'],
        ['Số ngày có bài', t.activeDays, `/${t.days} ngày`],
        ['Lượt xem', t.views, `${t.postsWithViews}/${t.posts} bài đã có lượt xem (bot quét)`],
        ['Lượt xem trung bình / bài', t.avgViewsPerPost, null],
        ['Cảm xúc', t.likes, null],
        ['Bình luận', t.comments, null],
        ['Chia sẻ', t.shares, null],
        ...(g
            ? ([
                ['Follower tăng/giảm trong kỳ', g.gain.pagesWithGain > 0 ? g.gain.total : null, `${g.gain.pagesWithGain} Page đủ số liệu để so`],
                ['Page chưa có số liệu follower', g.pagesWithoutMetrics, null],
            ] as ExportCell[][])
            : []),
    ];
    tables.push(table('overview', 'Tổng quan kỳ', [col('k', 'Chỉ số', 'text', 30), col('v', 'Giá trị', 'number', 22), col('n', 'Ghi chú', 'text', 30)], overview));

    // 2) Số bài theo tuần (+ mục tiêu)
    const hasTarget = t.weeklyTarget > 0;
    const weekRows: ExportCell[][] = s.weeks.map((w) => [`${dm(w.weekStart)} - ${dm(w.weekEnd)}`, w.count, ...(hasTarget ? [t.weeklyTarget] : [])]);
    tables.push(
        table(
            'weeks',
            'Số bài theo tuần',
            [col('week', 'Tuần', 'text', 30), col('posts', 'Số bài', 'number', 16), ...(hasTarget ? [col('target', 'Mục tiêu', 'number', 30)] : [])],
            weekRows,
            undefined,
            ['Tổng', t.posts, ...(hasTarget ? [null] : [])],
        ),
    );
    if (weekRows.length) {
        charts.push({
            id: 'weeks',
            type: 'line',
            title: hasTarget ? 'Số bài theo tuần so với mục tiêu' : 'Số bài theo tuần',
            tableId: 'weeks',
            categoryKey: 'week',
            categories: weekRows.map((r) => String(r[0])),
            series: [
                { key: 'posts', name: 'Số bài', color: '1677FF', values: s.weeks.map((w) => w.count) },
                ...(hasTarget ? [{ key: 'target', name: 'Mục tiêu', color: 'FA8C16', values: s.weeks.map(() => t.weeklyTarget) }] : []),
            ],
        });
    }

    // 3) Follower theo tuần / tháng
    if (g && g.points.length) {
        const label = (k: string) => (g.groupBy === 'month' ? `${k.slice(5, 7)}/${k.slice(0, 4)}` : `Tuần ${dm(k)}`);
        const rows: ExportCell[][] = g.points.map((p) => [label(p.key), p.total, p.pagesWithData]);
        tables.push(
            table('growth', g.groupBy === 'month' ? 'Tổng follower theo tháng' : 'Tổng follower theo tuần', [col('k', 'Mốc', 'text', 30), col('total', 'Tổng follower', 'number', 16), col('pages', 'Page có số liệu', 'number', 30)], rows),
        );
        charts.push({
            id: 'growth',
            type: 'line',
            title: 'Tổng follower',
            tableId: 'growth',
            categoryKey: 'k',
            categories: rows.map((r) => String(r[0])),
            series: [{ key: 'total', name: 'Tổng follower', color: '52C41A', values: g.points.map((p) => p.total) }],
        });
    }

    // 4) Theo thứ trong tuần
    tables.push(table('weekday', 'Số bài theo thứ trong tuần', [col('d', 'Thứ', 'text', 30), col('posts', 'Số bài', 'number', 16)], s.byWeekday.map((d) => [d.label, d.posts])));
    charts.push({
        id: 'weekday',
        type: 'barStacked',
        title: 'Số bài theo thứ trong tuần',
        tableId: 'weekday',
        categoryKey: 'd',
        categories: s.byWeekday.map((d) => d.label),
        series: [{ key: 'posts', name: 'Số bài', color: '722ED1', values: s.byWeekday.map((d) => d.posts) }],
    });

    // 5) Theo nền tảng
    const groupCols = (first: string) => [col('name', first, 'text', 30), col('pages', 'Số Page', 'number', 16), col('posts', 'Số bài', 'number', 30), col('views', 'Lượt xem', 'number', 14)];
    tables.push(table('platform', 'Theo nền tảng', groupCols('Nền tảng'), s.byPlatform.map((r) => [text(r.name), r.pages, r.posts, r.views])));
    if (s.byPlatform.length && t.posts > 0) {
        charts.push({
            id: 'platform',
            type: 'doughnut',
            title: 'Tỉ lệ số bài theo nền tảng',
            tableId: 'platform',
            categoryKey: 'name',
            categories: s.byPlatform.map((r) => r.name),
            series: [{ key: 'posts', name: 'Số bài', color: '1677FF', values: s.byPlatform.map((r) => r.posts) }],
            pointColors: s.byPlatform.map((r, i) => hex(r.color, i)),
        });
    }

    // 6) Top Page theo số bài (biểu đồ cột)
    const top = s.perPage.filter((r) => r.posts > 0).slice(0, TOP_PAGES_CHART);
    if (top.length) {
        tables.push(table('topPages', `Top ${top.length} Page theo số bài`, [col('name', 'Page', 'text', 30), col('posts', 'Số bài', 'number', 16)], top.map((r) => [text(r.name), r.posts])));
        charts.push({
            id: 'topPages',
            type: 'barStacked',
            title: `Top ${top.length} Page theo số bài`,
            tableId: 'topPages',
            categoryKey: 'name',
            categories: top.map((r) => r.name),
            series: [{ key: 'posts', name: 'Số bài', color: '13C2C2', values: top.map((r) => r.posts) }],
        });
    }

    // 7) Theo người phụ trách (bảng)
    tables.push(table('owner', 'Theo người phụ trách chính', groupCols('Người phụ trách'), s.byOwner.map((r) => [text(r.name), r.pages, r.posts, r.views])));

    // 8) Chi tiết từng Page (bảng rộng - nằm dưới vùng biểu đồ)
    const perPageRows: ExportCell[][] = s.perPage.map((r) => [
        text(r.name),
        text(r.platform),
        text(r.owner),
        r.posts,
        r.postsPrev,
        r.posts - r.postsPrev,
        r.activeDays,
        t.days > 0 ? Math.round(((r.posts * 7) / t.days) * 10) / 10 : 0,
        r.targetPerWeek,
        r.weeksHit == null ? null : `${r.weeksHit}/${t.weeks}`,
        r.views,
        r.avgViews,
        r.likes,
        r.comments,
        r.shares,
        r.lastPostDate,
        r.tracked ? 'Có' : 'Không',
        text(r.url),
    ]);
    tables.push(
        table(
            'perPage',
            'Chi tiết từng Page',
            [
                col('name', 'Page', 'text', 30),
                col('platform', 'Nền tảng', 'text', 16),
                col('owner', 'Người phụ trách', 'text', 30),
                col('posts', 'Số bài', 'number', 14),
                col('prev', 'Kỳ trước', 'number', 14),
                col('diff', 'Chênh lệch', 'number', 12),
                col('days', 'Ngày có bài', 'number', 12),
                col('perWeek', 'Bài / tuần', 'number', 12),
                col('target', 'Mục tiêu / tuần', 'number', 14),
                col('hit', 'Tuần đạt', 'text', 12),
                col('views', 'Lượt xem', 'number', 12),
                col('avg', 'TB xem / bài', 'number', 12),
                col('likes', 'Cảm xúc', 'number', 12),
                col('comments', 'Bình luận', 'number', 12),
                col('shares', 'Chia sẻ', 'number', 12),
                col('last', 'Bài gần nhất', 'date', 13),
                col('tracked', 'Đang theo dõi', 'text', 13),
                col('url', 'Link Page', 'text', 36),
            ],
            perPageRows,
            'Chênh lệch = số bài kỳ này - kỳ trước cùng độ dài. Tuần đạt = số tuần (Thứ 2 - CN) có số bài ≥ mục tiêu / tuần của Page.',
            ['Tổng', null, null, t.posts, t.postsPrev, t.posts - t.postsPrev, null, t.avgPostsPerWeek, t.weeklyTarget || null, null, t.views, t.avgViewsPerPost, t.likes, t.comments, t.shares, null, null, null],
        ),
    );

    // 9) Top bài theo lượt xem (đứng sau bảng rộng nên cũng nằm dưới vùng biểu đồ)
    tables.push(
        table(
            'topPosts',
            'Top bài theo lượt xem',
            [col('page', 'Page', 'text', 30), col('date', 'Ngày đăng', 'date', 16), col('title', 'Tiêu đề', 'text', 30), col('views', 'Lượt xem', 'number', 14), col('url', 'Link bài', 'text', 14)],
            input.topPosts.map((p) => [text(p.fanpageName), p.postedDate, text(p.title), p.views, text(p.url)]),
            input.topPosts.length ? undefined : 'Chưa có bài nào có lượt xem trong kỳ (bot quét).',
        ),
    );

    return { name: STATS_SHEET_NAME, tables, charts };
}
