import { buildFanpageExportBuffer } from '../fanpages/fanpage-export.excel';
import { loadExcelJS } from '../../common/utils/exceljs-loader';
import { buildKpiExportModel, exportDays, KPI_EXPORT_MAX_DAYS, vnDateTime } from './fanpage-kpi-export';

const row = (over: Record<string, unknown> = {}) =>
  ({
    fanpageId: 1,
    pageName: 'A',
    url: 'https://fb.com/a',
    ownerNames: ['Lan'],
    scanned: true,
    isFinal: true,
    scannedAt: '2026-12-02T02:05:00.000Z',
    clipCount: 3,
    qualifiedClips: 2,
    totalViews: 3000,
    totalLikes: 10,
    totalComments: 2,
    totalShares: 1,
    followers: 100,
    newFollowers: 5,
    kpi: { minClips: 2, minViews: 1000 },
    passed: true,
    reason: 'Đủ 2/2 clip',
    ...over,
  }) as never;

describe('Xuất Excel Báo cáo KPI', () => {
  it('khoảng ngày tối đa 31 ngày', () => {
    expect(exportDays('2026-12-01', '2026-12-03')).toEqual(['2026-12-01', '2026-12-02', '2026-12-03']);
    expect(exportDays('2026-10-01', '2026-12-31')).toHaveLength(KPI_EXPORT_MAX_DAYS);
  });

  it('sheet Theo ngày + Theo Page (gộp kỳ, tỷ lệ đạt, follower đầu / cuối kỳ), chặn formula injection', () => {
    const m = buildKpiExportModel('2026-12-01', '2026-12-02', [
      { date: '2026-12-01', rows: [row({ followers: 90 }), row({ fanpageId: 2, pageName: '=HYPERLINK("x")', scanned: false, passed: false, notStarted: 'no_reels' })] },
      { date: '2026-12-02', rows: [row({ passed: false, isFinal: false }), row({ fanpageId: 2, pageName: '=HYPERLINK("x")', scanned: false, passed: false })] },
    ]);
    const [daily, pages, owners] = m.sheets;
    expect(owners.table.rows[0]).toEqual(['Lan', 2, 2, 1, 50, 6, 0, 6000]);
    expect(daily.name).toBe('Theo ngày');
    expect(daily.table.rows).toHaveLength(4);
    expect(daily.table.rows[0].slice(0, 6)).toEqual(['2026-12-01', 'A', 'Lan', 'Đạt', 'Đã chốt', 3]);
    expect(daily.table.rows[1].slice(1, 6)).toEqual([`'=HYPERLINK("x")`, 'Lan', 'Chưa có reel', '', null]);
    expect(daily.table.rows[2].slice(3, 5)).toEqual(['Chưa đạt', 'Tạm tính']);
    expect(pages.table.rows[0]).toEqual(['A', 'Lan', 2, 1, 50, 6, 0, 6000, 1000, 20, 4, 2, 90, 100, 10]);
    expect(pages.table.totalsRow?.slice(0, 5)).toEqual(['Tổng 2 Page', '', 2, 1, 50]);
    expect(m.isEmpty).toBe(false);
  });

  it('có cột Số bài viết (không tính reel): Theo ngày / Theo Page / Theo người', () => {
    const m = buildKpiExportModel('2026-12-01', '2026-12-02', [
      { date: '2026-12-01', rows: [row({ postCount: 2 }), row({ fanpageId: 2, pageName: 'B', ownerNames: ['Minh'], scanned: false, postCount: 9 })] },
      { date: '2026-12-02', rows: [row({ postCount: 3 })] },
    ]);
    const [daily, pages, owners] = m.sheets;
    const idx = (cols: { key: string }[], k: string) => cols.findIndex((c) => c.key === k);
    // Ngày: số clip KHÔNG gồm bài viết; Page chưa quét -> để trống như các số khác.
    expect(daily.table.rows[0][idx(daily.table.columns, 'clips')]).toBe(3);
    expect(daily.table.rows[0][idx(daily.table.columns, 'posts')]).toBe(2);
    expect(daily.table.rows[1][idx(daily.table.columns, 'posts')]).toBeNull();
    expect(pages.table.rows[0][idx(pages.table.columns, 'posts')]).toBe(5);
    expect(pages.table.totalsRow?.[idx(pages.table.columns, 'posts')]).toBe(5);
    expect(owners.table.rows.find((r) => r[0] === 'Lan')?.[idx(owners.table.columns, 'posts')]).toBe(5);
  });

  it('giờ VN', () => {
    expect(vnDateTime('2026-12-02T02:05:00.000Z')).toBe('09:05 02/12/2026');
  });

  it('ghi ra .xlsx đọc lại được (2 sheet)', async () => {
    const buf = await buildFanpageExportBuffer(buildKpiExportModel('2026-12-01', '2026-12-01', [{ date: '2026-12-01', rows: [row()] }]));
    const wb = new (loadExcelJS().Workbook)();
    await wb.xlsx.load(buf as never);
    expect(wb.worksheets.map((w) => w.name)).toEqual(['Theo ngày', 'Theo Page', 'Theo người']);
    expect(wb.getWorksheet('Theo ngày')!.getRow(5).getCell(2).value).toBe('A');
  });
});
