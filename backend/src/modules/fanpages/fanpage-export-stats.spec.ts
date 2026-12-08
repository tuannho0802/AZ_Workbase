import { writeFileSync } from 'fs';
import { loadJSZip } from '../../common/utils/xlsx-chart-injector';
import { buildFanpageExportBuffer } from './fanpage-export.excel';
import { buildStatsSheet } from './fanpage-export-stats.model';
import { buildFanpageExportModel } from './fanpage-export.model';
import { buildStatsSummary } from './helpers/fanpage-stats-summary.helper';

const FROM = '2026-11-09';
const TO = '2026-12-06';

function sample() {
    const fb = { id: 1, name: 'Facebook', color: '#1677ff' };
    const tt = { id: 2, name: 'TikTok', color: '#000000' };
    const pages = Array.from({ length: 12 }, (_, i) => ({
        id: i + 1,
        name: `=Page ${i + 1}`, // chống formula injection
        url: `https://fb.com/p${i + 1}`,
        platform: i % 3 === 0 ? tt : fb,
        owner: i % 2 ? { id: 7, name: 'Lan' } : { id: 8, name: 'Minh' },
        targetPerWeek: i < 6 ? 3 : null,
        tracked: i !== 11,
    }));
    const days = pages.flatMap((p) =>
        Array.from({ length: 28 }, (_, d) => {
            const date = new Date(Date.parse(`${FROM}T00:00:00Z`) + d * 86400000).toISOString().slice(0, 10);
            const posts = (p.id + d) % 3 === 0 ? 1 : 0;
            return { pageId: p.id, date, posts, views: posts * 100 * p.id, postsWithViews: posts, likes: posts * 5, comments: posts, shares: 0 };
        }).filter((x) => x.posts > 0),
    );
    const summary = buildStatsSummary({ from: FROM, to: TO, pages, days, prevPosts: new Map([[1, 4]]) });
    return buildStatsSheet({
        from: FROM,
        to: TO,
        prevFrom: '2026-10-12',
        prevTo: '2026-11-08',
        summary,
        growth: {
            groupBy: 'week',
            points: ['2026-11-09', '2026-11-16', '2026-11-23', '2026-11-30'].map((key, i) => ({ key, total: 1000 + i * 50, pagesWithData: 10 })),
            gain: { total: 150, pagesWithGain: 10 },
            pagesWithoutMetrics: 2,
        },
        topPosts: [{ fanpageName: 'Page 3', postedDate: '2026-11-20', title: '+ưu đãi', url: 'https://fb.com/x', views: 900 }],
        filterText: 'Nền tảng: Facebook',
    });
}

describe('Xuất Excel Fanpage - sheet "Thống kê" kèm biểu đồ', () => {
    it('model: bảng tổng quan / tuần / thứ / nền tảng / top Page / chi tiết; biểu đồ khớp số dòng bảng', () => {
        const sheet = sample();
        expect(sheet.name).toBe('Thống kê');
        expect(sheet.tables.map((t) => t.id)).toEqual(['overview', 'weeks', 'growth', 'weekday', 'platform', 'topPages', 'owner', 'perPage', 'topPosts']);
        expect(sheet.charts.map((c) => [c.id, c.type])).toEqual([
            ['weeks', 'line'],
            ['growth', 'line'],
            ['weekday', 'barStacked'],
            ['platform', 'doughnut'],
            ['topPages', 'barStacked'],
        ]);
        for (const c of sheet.charts) {
            expect(sheet.tables.find((t) => t.id === c.tableId)!.rows).toHaveLength(c.categories.length);
        }
        const perPage = sheet.tables.find((t) => t.id === 'perPage')!;
        expect(perPage.rows[0][0]).toMatch(/^'=Page/); // chống formula injection
        const topPosts = sheet.tables.find((t) => t.id === 'topPosts')!;
        expect(topPosts.rows[0][2]).toBe("'+ưu đãi");
    });

    it('file: "Thống kê" đứng đầu, có 5 biểu đồ gốc; xuất cả 2 giữ các sheet danh sách', async () => {
        const sheet = sample();
        const table = buildFanpageExportModel({
            pages: [],
            posts: [],
            snapshots: [],
            includeMetrics: false,
            outcomes: null,
            period: { from: FROM, to: TO },
            truncated: {},
        });
        const buf = await buildFanpageExportBuffer({ ...table, stats: { from: FROM, to: TO, sheet } }, { exportedByName: 'Tester', generatedAtText: '08/12/2026' });
        if (process.env.FANPAGE_STATS_XLSX_OUT) writeFileSync(process.env.FANPAGE_STATS_XLSX_OUT, buf);
        const zip = await loadJSZip().loadAsync(buf);
        const wbXml = await zip.file('xl/workbook.xml')!.async('string');
        const names = [...wbXml.matchAll(/<sheet [^>]*name="([^"]+)"/g)].map((m) => m[1]);
        expect(names).toEqual(['Thống kê', 'Page', 'Bài đăng']);
        expect(Object.keys(zip.files).filter((f) => /^xl\/charts\/chart\d+\.xml$/.test(f))).toHaveLength(5);
    });
});
