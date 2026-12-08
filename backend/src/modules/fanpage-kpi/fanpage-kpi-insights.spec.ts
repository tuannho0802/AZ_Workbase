import { groupRows, median, pageQuality, topClips, type InsightClip, type InsightPageInput } from './fanpage-kpi-insights';

const clip = (fanpageId: number, date: string, views: number, over: Partial<InsightClip> = {}): InsightClip => ({
  fanpageId,
  date,
  externalId: `${fanpageId}-${date}-${views}`,
  url: 'u',
  title: null,
  publishedAt: `${date}T03:00:00Z`,
  views,
  likes: 0,
  comments: 0,
  shares: null,
  ...over,
});

describe('Thống kê nâng cao', () => {
  it('trung vị', () => {
    expect(median([1, 100, 3])).toBe(3);
    expect(median([1, 3])).toBe(2);
    expect(median([])).toBeNull();
  });

  it('chất lượng: tương tác %, lượt xem giảm >= 50% (7 ngày cuối so với trước), follower giảm', () => {
    const dates = Array.from({ length: 14 }, (_, i) => `2026-12-${String(i + 1).padStart(2, '0')}`);
    const clips = [clip(1, '2026-12-01', 1000, { likes: 50, comments: 30, shares: 20 }), clip(1, '2026-12-10', 400)];
    const q = pageQuality(dates, clips, -2);
    expect(q).toMatchObject({ medianViews: 700, engagementRate: 7.1, viewChangePct: -60, viewDrop: true, followerDrop: true });
    expect(pageQuality(dates.slice(0, 7), clips, 1)).toMatchObject({ viewChangePct: null, viewDrop: false, followerDrop: false });
  });

  it('theo người phụ trách: Page nhiều người tính cho mỗi người; so với kỳ trước', () => {
    const page = (id: number, owners: number[], passedDays: number, kpiDays: number, views: number): InsightPageInput => ({
      fanpageId: id,
      pageName: `P${id}`,
      owners: owners.map((o) => ({ id: o, name: `U${o}` })),
      summary: { kpiDays, scannedDays: kpiDays, passedDays, totalClips: 10, totalViews: views, followersGrowthPct: null },
    });
    const rows = groupRows(
      [page(1, [7], 4, 5, 1000), page(2, [7, 8], 1, 5, 500)],
      new Map([[1, [clip(1, '2026-12-01', 100), clip(1, '2026-12-02', 300)]]]),
      [page(1, [7], 2, 5, 500), page(2, [7], 1, 5, 500)],
      (p) => p.owners,
    );
    expect(rows[0]).toMatchObject({ id: 7, pages: 2, kpiDays: 10, passedDays: 5, passRate: 50, passRateDiff: 20, views: 1500, viewsDiffPct: 50, medianViews: 200 });
    expect(rows[1]).toMatchObject({ id: 8, pages: 1, passRate: 20, passRateDiff: null });
    expect(topClips([clip(1, 'd', 5), clip(1, 'd', 50), clip(1, 'd', 9)], 2).map((c) => c.views)).toEqual([50, 9]);
  });
});
