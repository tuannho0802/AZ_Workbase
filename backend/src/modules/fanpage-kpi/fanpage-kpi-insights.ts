/**
 * Thống kê nâng cao cho "Thống kê tăng trưởng" (Báo cáo KPI Fanpage) - HÀM THUẦN:
 *  - chất lượng clip từng Page: lượt xem TRUNG VỊ / clip, tỷ lệ tương tác, lượt xem giảm mạnh, follower giảm;
 *  - tổng hợp theo NGƯỜI PHỤ TRÁCH và theo TEAM, so với KỲ TRƯỚC cùng độ dài;
 *  - top clip của kỳ.
 */

export interface InsightClip {
  fanpageId: number;
  date: string;
  externalId: string;
  url: string;
  title: string | null;
  publishedAt: string;
  views: number;
  likes: number;
  comments: number;
  shares: number | null;
}

export interface InsightPageInput {
  fanpageId: number;
  pageName: string;
  owners: Array<{ id: number; name: string }>;
  summary: { kpiDays?: number; scannedDays: number; passedDays: number; totalClips: number; totalViews: number; followersGrowthPct: number | null };
}

export interface PageQuality {
  /** Lượt xem trung vị mỗi clip (ít bị 1 clip "viral" kéo lệch như trung bình). */
  medianViews: number | null;
  /** (cảm xúc + bình luận + chia sẻ) / lượt xem, %. */
  engagementRate: number | null;
  /** Lượt xem TB / clip 7 ngày cuối kỳ so với các ngày trước đó trong kỳ, % (âm = giảm). Kỳ < 14 ngày -> null. */
  viewChangePct: number | null;
  /** Cảnh báo: lượt xem giảm >= 50%. */
  viewDrop: boolean;
  /** Cảnh báo: follower giảm >= 1% trong kỳ (thường do Facebook hạn chế Page). */
  followerDrop: boolean;
}

export interface GroupRow {
  id: number;
  name: string;
  pages: number;
  kpiDays: number;
  passedDays: number;
  /** % ngày đạt KPI / ngày chấm KPI. */
  passRate: number | null;
  /** Chênh lệch điểm % so với kỳ trước (null = kỳ trước không có dữ liệu). */
  passRateDiff: number | null;
  clips: number;
  views: number;
  /** % thay đổi lượt xem so với kỳ trước. */
  viewsDiffPct: number | null;
  medianViews: number | null;
}

export function median(nums: number[]): number | null {
  if (!nums.length) return null;
  const s = [...nums].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2);
}

const pct = (a: number, b: number) => (b ? Math.round((a / b) * 1000) / 10 : null);

/** Chất lượng clip từng Page trong kỳ [dates]. */
export function pageQuality(dates: string[], clips: InsightClip[], followersGrowthPct: number | null): PageQuality {
  const views = clips.map((c) => c.views);
  const totalViews = views.reduce((a, v) => a + v, 0);
  const engagement = clips.reduce((a, c) => a + c.likes + c.comments + (c.shares ?? 0), 0);
  let viewChangePct: number | null = null;
  if (dates.length >= 14) {
    const cut = dates[dates.length - 7];
    const recent = clips.filter((c) => c.date >= cut);
    const before = clips.filter((c) => c.date < cut);
    const avg = (l: InsightClip[]) => (l.length ? l.reduce((a, c) => a + c.views, 0) / l.length : null);
    const r = avg(recent);
    const b = avg(before);
    if (r != null && b) viewChangePct = Math.round(((r - b) / b) * 1000) / 10;
  }
  return {
    medianViews: median(views),
    engagementRate: totalViews ? pct(engagement, totalViews) : null,
    viewChangePct,
    viewDrop: viewChangePct != null && viewChangePct <= -50,
    followerDrop: followersGrowthPct != null && followersGrowthPct <= -1,
  };
}

/** Top `n` clip theo lượt xem. */
export const topClips = (clips: InsightClip[], n = 5) => [...clips].sort((a, b) => b.views - a.views).slice(0, n);

interface Acc {
  id: number;
  name: string;
  pageIds: Set<number>;
  kpiDays: number;
  passedDays: number;
  clips: number;
  views: number;
  clipViews: number[];
}

function aggregate(
  pages: InsightPageInput[],
  clipsByPage: Map<number, InsightClip[]>,
  keysOf: (p: InsightPageInput) => Array<{ id: number; name: string }>,
): Map<number, Acc> {
  const out = new Map<number, Acc>();
  for (const p of pages) {
    for (const k of keysOf(p)) {
      const a = out.get(k.id) ?? { id: k.id, name: k.name, pageIds: new Set<number>(), kpiDays: 0, passedDays: 0, clips: 0, views: 0, clipViews: [] };
      if (a.pageIds.has(p.fanpageId)) continue;
      a.pageIds.add(p.fanpageId);
      a.kpiDays += p.summary.kpiDays ?? p.summary.scannedDays;
      a.passedDays += p.summary.passedDays;
      a.clips += p.summary.totalClips;
      a.views += p.summary.totalViews;
      a.clipViews.push(...(clipsByPage.get(p.fanpageId) ?? []).map((c) => c.views));
      out.set(k.id, a);
    }
  }
  return out;
}

/**
 * Tổng hợp theo nhóm (người phụ trách / team): 1 Page nhiều người phụ trách -> tính cho MỖI người. So với kỳ trước
 * (`prevPages`): chênh lệch điểm % tỷ lệ đạt và % thay đổi lượt xem. Sắp xếp theo tỷ lệ đạt giảm dần.
 */
export function groupRows(
  pages: InsightPageInput[],
  clipsByPage: Map<number, InsightClip[]>,
  prevPages: InsightPageInput[],
  keysOf: (p: InsightPageInput) => Array<{ id: number; name: string }>,
): GroupRow[] {
  const cur = aggregate(pages, clipsByPage, keysOf);
  const prev = aggregate(prevPages, new Map(), keysOf);
  return [...cur.values()]
    .map((a) => {
      const p = prev.get(a.id);
      const passRate = pct(a.passedDays, a.kpiDays);
      const prevRate = p ? pct(p.passedDays, p.kpiDays) : null;
      return {
        id: a.id,
        name: a.name,
        pages: a.pageIds.size,
        kpiDays: a.kpiDays,
        passedDays: a.passedDays,
        passRate,
        passRateDiff: passRate != null && prevRate != null ? Math.round((passRate - prevRate) * 10) / 10 : null,
        clips: a.clips,
        views: a.views,
        viewsDiffPct: p && p.views ? Math.round(((a.views - p.views) / p.views) * 1000) / 10 : null,
        medianViews: median(a.clipViews),
      };
    })
    .sort((x, y) => (y.passRate ?? -1) - (x.passRate ?? -1) || y.views - x.views);
}
