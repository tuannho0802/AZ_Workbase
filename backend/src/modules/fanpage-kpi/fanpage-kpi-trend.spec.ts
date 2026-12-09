import {
  addDaysStr,
  buildTrend,
  dateRange,
  TREND_MAX_DAYS,
} from './fanpage-kpi-trend';

const kpi = { minClips: 2, minViews: 1000, custom: false };
const page = (id: number) => ({
  fanpageId: id,
  pageName: `P${id}`,
  url: '',
  ownerNames: [],
  kpi,
});
const daily = (
  id: number,
  date: string,
  views: number[],
  followers: number | null,
  newFollowers: number | null = null,
) => ({
  fanpageId: id,
  reportDate: date,
  isFinal: true,
  clipCount: views.length,
  totalViews: views.reduce((a, b) => a + b, 0),
  postCount: 0,
  totalLikes: 1,
  totalComments: 1,
  followers,
  newFollowers,
  clipViews: views,
});

describe('fanpage-kpi-trend', () => {
  it('dateRange qua tháng, cắt tối đa', () => {
    expect(dateRange('2026-11-29', '2026-12-02')).toEqual([
      '2026-11-29',
      '2026-11-30',
      '2026-12-01',
      '2026-12-02',
    ]);
    expect(dateRange('2026-01-01', '2026-12-31')).toHaveLength(TREND_MAX_DAYS);
    expect(addDaysStr('2026-12-01', -13)).toBe('2026-11-18');
  });

  it('tăng trưởng từng Page + tổng theo ngày; ngày chưa quét không tính', () => {
    const dates = ['2026-11-28', '2026-11-29', '2026-11-30'];
    const t = buildTrend(
      dates,
      [page(1), page(2)],
      [
        daily(1, '2026-11-28', [1200, 1500], 100),
        daily(1, '2026-11-30', [500], 130, 10),
        daily(2, '2026-11-30', [2000, 3000, 900], null),
      ],
    );
    const p1 = t.pages[0];
    expect(p1.days.map((d) => d.passed)).toEqual([true, null, false]);
    expect(p1.summary).toMatchObject({
      scannedDays: 2,
      passedDays: 1,
      totalClips: 3,
      totalViews: 3200,
      avgViewsPerClip: 1067,
      avgClipsPerDay: 1.5,
      followersStart: 100,
      followersEnd: 130,
      followersGrowth: 30,
      followersGrowthPct: 30,
    });
    expect(t.pages[1].summary.followersGrowth).toBeNull();
    expect(t.totals[2]).toMatchObject({
      scannedPages: 2,
      passedPages: 1,
      clipCount: 4,
      totalViews: 6400,
      followers: 130,
      newFollowers: 10,
    });
    expect(t.totals[1]).toMatchObject({ scannedPages: 0, followers: null });
  });

  it('đếm bài viết riêng (không cộng vào clip / KPI)', () => {
    const dates = ['2026-12-01', '2026-12-02'];
    const withPosts = (date: string, views: number[], postCount: number) => ({ ...daily(1, date, views, null), postCount });
    const r = buildTrend(dates, [page(1)], [withPosts('2026-12-01', [1500, 1200], 3), withPosts('2026-12-02', [], 4)]);
    expect(r.pages[0].days.map((d) => [d.clipCount, d.postCount])).toEqual([[2, 3], [0, 4]]);
    expect(r.pages[0].summary.totalClips).toBe(2);
    expect(r.pages[0].summary.totalPosts).toBe(7);
    expect(r.pages[0].days[0].passed).toBe(true);
    expect(r.totals.map((x) => x.postCount)).toEqual([3, 4]);
  });
});
