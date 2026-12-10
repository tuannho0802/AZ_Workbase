/**
 * TỔNG KẾT TUẦN (bot v1.2.0) - hàm THUẦN (không DB), có test: fanpage-kpi-weekly.spec.ts.
 *
 * Mặc định 23:59 Chủ nhật bot quét lại T2 -> T7 của tuần (từng Page lần lượt), gửi ở chế độ CẬP NHẬT (merge: chỉ cập nhật /
 * thêm reel, bài viết đọc được, KHÔNG xoá mục khác, không đụng follower). Web gộp số liệu cả tuần, TÁCH RIÊNG reel/video và
 * bài viết, và cho biết lượt tổng kết đã cập nhật bao nhiêu reel / bài viết (mới, số liệu đổi, không đổi) cho từng Page.
 */
import { KindTotals, KindUpdateCounts, kindTotals } from './fanpage-kpi-clips';
import type { RunDetails } from './fanpage-kpi-run-details';

export interface WeeklyItem {
  kind?: string | null;
  externalId: string;
  url?: string | null;
  views: number;
  likes: number;
  comments: number;
  shares: number | null;
}

export interface WeeklyDailyInput {
  fanpageId: number;
  date: string;
  isFinal: boolean;
  scannedAt: Date | string | null;
  items: WeeklyItem[];
}

export interface WeeklyDayCell {
  date: string;
  scanned: boolean;
  isFinal: boolean;
  clips: number;
  posts: number;
  views: number;
}

export interface WeeklyUpdates {
  clips: KindUpdateCounts;
  posts: KindUpdateCounts;
}

export interface WeeklyPageRow {
  fanpageId: number;
  days: WeeklyDayCell[];
  /** Số ngày (trong tuần) đã có số liệu. */
  scannedDays: number;
  reels: KindTotals;
  posts: KindTotals;
  /** Lượt tổng kết tuần gần nhất đã cập nhật gì cho Page này (null = Page chưa được lượt tổng kết nào gửi số liệu). */
  updates: WeeklyUpdates | null;
  /** Lượt tổng kết báo Page này lỗi / bỏ qua. */
  scanError?: string;
  /** Bot sửa link chia sẻ của Page trong lượt tổng kết. */
  urlFixed?: { from: string; to: string; saved: boolean };
}

const zeroUpdates = (): WeeklyUpdates => ({ clips: { added: 0, updated: 0, unchanged: 0 }, posts: { added: 0, updated: 0, unchanged: 0 } });
const addCounts = (a: KindUpdateCounts, b: KindUpdateCounts | undefined) => {
  if (!b) return;
  a.added += b.added ?? 0;
  a.updated += b.updated ?? 0;
  a.unchanged += b.unchanged ?? 0;
};

/**
 * Mục của cả tuần, BỎ TRÙNG theo (Page, externalId): 1 reel / bài viết có thể nằm ở 2 ngày nếu giờ đăng đọc lệch giữa 2 lần
 * quét (vd "2 giờ trước" -> giờ gần đúng) - giữ bản ở ngày MUỘN hơn (lần đọc mới hơn), không cộng 2 lần.
 */
export function dedupeWeekItems(dailies: WeeklyDailyInput[]): Map<number, WeeklyItem[]> {
  const byPage = new Map<number, Map<string, { date: string; item: WeeklyItem }>>();
  for (const d of dailies) {
    const m = byPage.get(d.fanpageId) ?? new Map<string, { date: string; item: WeeklyItem }>();
    for (const it of d.items) {
      const prev = m.get(it.externalId);
      if (!prev || d.date >= prev.date) m.set(it.externalId, { date: d.date, item: it });
    }
    byPage.set(d.fanpageId, m);
  }
  return new Map([...byPage].map(([id, m]) => [id, [...m.values()].map((x) => x.item)]));
}

/** Gộp "Chi tiết" lượt tổng kết: reel / bài viết mới - cập nhật - không đổi theo Page (chỉ các ngày trong tuần). */
export function weeklyRunUpdates(details: RunDetails | null, days: string[]): { byPage: Map<number, WeeklyUpdates>; errors: Map<number, string>; urlFixed: Map<number, { from: string; to: string; saved: boolean }> } {
  const byPage = new Map<number, WeeklyUpdates>();
  const errors = new Map<number, string>();
  const urlFixed = new Map<number, { from: string; to: string; saved: boolean }>();
  if (!details) return { byPage, errors, urlFixed };
  const inWeek = new Set(days);
  for (const ing of details.ingests) {
    if (!inWeek.has(ing.date)) continue;
    for (const p of ing.pages) {
      const u = byPage.get(p.fanpageId) ?? zeroUpdates();
      if (p.updates) {
        addCounts(u.clips, p.updates.clips);
        addCounts(u.posts, p.updates.posts);
      }
      byPage.set(p.fanpageId, u);
    }
  }
  for (const bp of details.botPages ?? []) {
    if (!bp.ok && bp.error) errors.set(bp.fanpageId, bp.error);
    if (bp.urlFixed) urlFixed.set(bp.fanpageId, bp.urlFixed);
  }
  return { byPage, errors, urlFixed };
}

/** Bảng tổng kết tuần theo Page + tổng toàn bộ. */
export function buildWeekly(input: { pageIds: number[]; days: string[]; dailies: WeeklyDailyInput[]; run: RunDetails | null }) {
  const { pageIds, days, dailies, run } = input;
  const items = dedupeWeekItems(dailies);
  const byKey = new Map(dailies.map((d) => [`${d.fanpageId}|${d.date}`, d]));
  const runInfo = weeklyRunUpdates(run, days);
  const rows: WeeklyPageRow[] = pageIds.map((id) => {
    const cells: WeeklyDayCell[] = days.map((date) => {
      const d = byKey.get(`${id}|${date}`);
      if (!d) return { date, scanned: false, isFinal: false, clips: 0, posts: 0, views: 0 };
      const t = kindTotals(d.items);
      return { date, scanned: true, isFinal: d.isFinal, clips: t.reels.count, posts: t.posts.count, views: t.reels.views };
    });
    const totals = kindTotals(items.get(id) ?? []);
    return {
      fanpageId: id,
      days: cells,
      scannedDays: cells.filter((c) => c.scanned).length,
      reels: totals.reels,
      posts: totals.posts,
      updates: runInfo.byPage.get(id) ?? null,
      ...(runInfo.errors.has(id) ? { scanError: runInfo.errors.get(id) } : {}),
      ...(runInfo.urlFixed.has(id) ? { urlFixed: runInfo.urlFixed.get(id) } : {}),
    };
  });
  const sum = (pick: (r: WeeklyPageRow) => KindTotals): KindTotals =>
    rows.reduce((a, r) => {
      const t = pick(r);
      return { count: a.count + t.count, views: a.views + t.views, likes: a.likes + t.likes, comments: a.comments + t.comments, shares: a.shares + t.shares };
    }, { count: 0, views: 0, likes: 0, comments: 0, shares: 0 });
  const withUpdates = rows.filter((r) => r.updates);
  const updates = withUpdates.length
    ? withUpdates.reduce((a, r) => {
        addCounts(a.clips, r.updates!.clips);
        addCounts(a.posts, r.updates!.posts);
        return a;
      }, zeroUpdates())
    : null;
  return {
    rows,
    summary: {
      pages: rows.length,
      /** Page có số liệu đủ mọi ngày trong tuần. */
      fullPages: rows.filter((r) => r.scannedDays === days.length).length,
      reels: sum((r) => r.reels),
      posts: sum((r) => r.posts),
      updates,
      /** Page lượt tổng kết đã gửi số liệu / Page lỗi. */
      updatedPages: withUpdates.length,
      errorPages: rows.filter((r) => r.scanError).length,
    },
  };
}
