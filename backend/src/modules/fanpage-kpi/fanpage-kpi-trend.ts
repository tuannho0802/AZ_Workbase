/**
 * Thống kê TĂNG TRƯỞNG Fanpage theo khoảng ngày KPI (hàm thuần - service chỉ đọc DB rồi gọi vào đây).
 * Mỗi Page: chuỗi số liệu từng ngày (clip, view, like, bình luận, follower, follower mới, Đạt/Chưa đạt) + tóm tắt
 * tăng trưởng (follower đầu kỳ -> cuối kỳ, tổng clip/view, view trung bình mỗi clip, số ngày đạt KPI).
 * Cộng thêm chuỗi TỔNG mọi Page theo ngày để vẽ biểu đồ chung.
 */
import { AppliedKpi, evaluateKpi } from './fanpage-kpi-evaluate';

export const TREND_MAX_DAYS = 92;
const DAY_MS = 86_400_000;

export function dateRange(from: string, to: string): string[] {
  const out: string[] = [];
  const [y, m, d] = from.split('-').map(Number);
  for (let t = Date.UTC(y, m - 1, d); ; t += DAY_MS) {
    const s = new Date(t).toISOString().slice(0, 10);
    if (s > to || out.length >= TREND_MAX_DAYS) break;
    out.push(s);
  }
  return out;
}

export function addDaysStr(date: string, n: number): string {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d) + n * DAY_MS)
    .toISOString()
    .slice(0, 10);
}

export interface TrendDailyInput {
  fanpageId: number;
  reportDate: string;
  isFinal: boolean;
  clipCount: number;
  /** Số bài viết (không tính reel / KPI). */
  postCount?: number;
  totalViews: number;
  totalLikes: number;
  totalComments: number;
  followers: number | null;
  newFollowers: number | null;
  clipViews: number[];
}

export interface TrendPageInput {
  fanpageId: number;
  pageName: string;
  url: string;
  ownerNames: string[];
  kpi: AppliedKpi;
}

export interface TrendDay {
  date: string;
  scanned: boolean;
  isFinal: boolean;
  clipCount: number;
  postCount: number;
  totalViews: number;
  totalLikes: number;
  totalComments: number;
  followers: number | null;
  newFollowers: number | null;
  passed: boolean | null;
  /** Ngày nghỉ (ngoài "Ngày áp KPI"): không chấm Đạt / Chưa đạt (`passed` = null). */
  dayOff?: boolean;
}

export interface TrendPageSummary {
  scannedDays: number;
  /** Số ngày đã quét CÓ chấm KPI (bỏ ngày nghỉ) - mẫu số của "ngày đạt KPI". */
  kpiDays: number;
  passedDays: number;
  totalClips: number;
  totalPosts: number;
  totalViews: number;
  totalLikes: number;
  totalComments: number;
  avgViewsPerClip: number | null;
  avgClipsPerDay: number | null;
  followersStart: number | null;
  followersEnd: number | null;
  followersGrowth: number | null;
  followersGrowthPct: number | null;
}

export interface TrendTotalDay {
  date: string;
  scannedPages: number;
  passedPages: number;
  clipCount: number;
  postCount: number;
  totalViews: number;
  totalLikes: number;
  totalComments: number;
  /** Tổng follower của các Page đọc được follower ngày đó. */
  followers: number | null;
  newFollowers: number | null;
}

export function buildTrend(
  dates: string[],
  pages: TrendPageInput[],
  dailies: TrendDailyInput[],
  /** Ngày nghỉ (không chấm KPI). Mặc định: không có ngày nghỉ. */
  isDayOff: (date: string) => boolean = () => false,
) {
  const byKey = new Map(
    dailies.map((d) => [`${d.fanpageId}|${d.reportDate}`, d]),
  );

  const rows = pages.map((p) => {
    const days: TrendDay[] = dates.map((date) => {
      const d = byKey.get(`${p.fanpageId}|${date}`);
      const off = isDayOff(date);
      if (!d)
        return {
          ...(off ? { dayOff: true } : {}),
          date,
          scanned: false,
          isFinal: false,
          clipCount: 0,
          postCount: 0,
          totalViews: 0,
          totalLikes: 0,
          totalComments: 0,
          followers: null,
          newFollowers: null,
          passed: null,
        };
      return {
        date,
        scanned: true,
        isFinal: d.isFinal,
        clipCount: d.clipCount,
        postCount: d.postCount ?? 0,
        totalViews: d.totalViews,
        totalLikes: d.totalLikes,
        totalComments: d.totalComments,
        followers: d.followers,
        newFollowers: d.newFollowers,
        passed: off ? null : evaluateKpi(d.clipViews, p.kpi).passed,
        ...(off ? { dayOff: true } : {}),
      };
    });
    const scanned = days.filter((x) => x.scanned);
    const withFollowers = days.filter((x) => x.followers != null);
    const followersStart = withFollowers[0]?.followers ?? null;
    const followersEnd =
      withFollowers[withFollowers.length - 1]?.followers ?? null;
    const followersGrowth =
      followersStart != null && followersEnd != null && withFollowers.length > 1
        ? followersEnd - followersStart
        : null;
    const sum = (
      k: 'clipCount' | 'postCount' | 'totalViews' | 'totalLikes' | 'totalComments',
    ) => scanned.reduce((a, x) => a + x[k], 0);
    const totalClips = sum('clipCount');
    const totalViews = sum('totalViews');
    const summary: TrendPageSummary = {
      scannedDays: scanned.length,
      kpiDays: scanned.filter((x) => !x.dayOff).length,
      passedDays: scanned.filter((x) => x.passed).length,
      totalClips,
      totalPosts: sum('postCount'),
      totalViews,
      totalLikes: sum('totalLikes'),
      totalComments: sum('totalComments'),
      avgViewsPerClip: totalClips ? Math.round(totalViews / totalClips) : null,
      avgClipsPerDay: scanned.length
        ? Math.round((totalClips / scanned.length) * 10) / 10
        : null,
      followersStart,
      followersEnd,
      followersGrowth,
      followersGrowthPct:
        followersGrowth != null && followersStart
          ? Math.round((followersGrowth / followersStart) * 1000) / 10
          : null,
    };
    return { ...p, days, summary };
  });

  const totals: TrendTotalDay[] = dates.map((date, i) => {
    const ds = rows.map((r) => r.days[i]).filter((x) => x.scanned);
    const fol = ds.filter((x) => x.followers != null);
    const nf = ds.filter((x) => x.newFollowers != null);
    return {
      date,
      scannedPages: ds.length,
      passedPages: ds.filter((x) => x.passed).length,
      clipCount: ds.reduce((a, x) => a + x.clipCount, 0),
      postCount: ds.reduce((a, x) => a + x.postCount, 0),
      totalViews: ds.reduce((a, x) => a + x.totalViews, 0),
      totalLikes: ds.reduce((a, x) => a + x.totalLikes, 0),
      totalComments: ds.reduce((a, x) => a + x.totalComments, 0),
      followers: fol.length
        ? fol.reduce((a, x) => a + (x.followers as number), 0)
        : null,
      newFollowers: nf.length
        ? nf.reduce((a, x) => a + (x.newFollowers as number), 0)
        : null,
    };
  });

  return { dates, pages: rows, totals };
}
