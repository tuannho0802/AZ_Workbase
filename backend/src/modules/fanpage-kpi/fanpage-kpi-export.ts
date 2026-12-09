/**
 * Xuất Excel Báo cáo KPI Fanpage theo khoảng ngày - HÀM THUẦN dựng model (cột / dòng / chống formula injection). Phần ghi
 * .xlsx dùng chung `buildFanpageExportBuffer` của module Fanpage. 2 sheet: "Theo ngày" (mỗi Page x mỗi ngày KPI) và
 * "Theo Page" (gộp cả kỳ).
 */
import { guardFormula, safeSheetName } from '../leave-requests/leave-export.model';
import type { ExportCell, ExportColumn, ExportTable } from '../leave-requests/leave-export.model';
import type { FanpageExportModel } from '../fanpages/fanpage-export.model';

/** Tối đa 31 ngày KPI / lần xuất (mỗi ngày = 1 lần dựng báo cáo). */
export const KPI_EXPORT_MAX_DAYS = 31;

export interface KpiExportRow {
  fanpageId: number;
  pageName: string;
  url: string;
  ownerNames: string[];
  scanned: boolean;
  isFinal: boolean;
  scannedAt: Date | string | null;
  clipCount: number;
  /** Số bài viết (không tính reel / KPI). */
  postCount?: number;
  qualifiedClips: number;
  totalViews: number;
  totalLikes: number;
  totalComments: number;
  totalShares: number;
  followers: number | null;
  newFollowers: number | null;
  kpi: { minClips: number; minViews: number; custom?: boolean };
  passed: boolean;
  reason: string;
  notStarted?: string | null;
  /** Lý do không chấm KPI ngày này (ngày nghỉ, chưa có reel, đang khởi động, nghi bị ẩn...). */
  exempt?: string | null;
}
export interface KpiExportDay {
  date: string;
  rows: KpiExportRow[];
}

const col = (key: string, header: string, type: ExportColumn['type'], width: number): ExportColumn => ({ key, header, type, width });
const text = (v: string | null | undefined) => guardFormula(v ?? '');
const fmtInt = (n: number) => n.toLocaleString('vi-VN');

/** "18:12 08/12/2026" giờ VN. */
export function vnDateTime(v: Date | string | null): string {
  if (!v) return '';
  const d = new Date(new Date(v).getTime() + 7 * 3600 * 1000);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(d.getUTCHours())}:${p(d.getUTCMinutes())} ${p(d.getUTCDate())}/${p(d.getUTCMonth() + 1)}/${d.getUTCFullYear()}`;
}

/** Các ngày KPI trong [from, to], tối đa KPI_EXPORT_MAX_DAYS ngày (giữ các ngày đầu). */
export function exportDays(from: string, to: string): string[] {
  const out: string[] = [];
  for (let t = Date.parse(`${from}T00:00:00Z`); t <= Date.parse(`${to}T00:00:00Z`) && out.length < KPI_EXPORT_MAX_DAYS; t += 86400000) {
    out.push(new Date(t).toISOString().slice(0, 10));
  }
  return out;
}

const EXEMPT_TEXT: Record<string, string> = {
  day_off: 'Ngày nghỉ',
  no_reels: 'Chưa có reel',
  before_first_reel: 'Trước reel đầu tiên',
  starting: 'Đang khởi động',
  suspect_hidden: 'Nghi bị ẩn',
};
const kpiText = (r: KpiExportRow) => {
  const ex = r.exempt ?? r.notStarted;
  if (ex) return EXEMPT_TEXT[ex] ?? 'Không chấm KPI';
  return r.scanned ? (r.passed ? 'Đạt' : 'Chưa đạt') : 'Chưa tính';
};

function table(id: string, title: string, columns: ExportColumn[], rows: ExportCell[][], extra: Partial<ExportTable> = {}): ExportTable {
  return { id, title, columns, rows, totalRows: rows.length, truncated: false, ...extra };
}

function dailyTable(days: KpiExportDay[]): ExportTable {
  const columns = [
    col('date', 'Ngày KPI', 'date', 12),
    col('page', 'Page', 'text', 28),
    col('owners', 'Người phụ trách', 'text', 24),
    col('kpi', 'KPI', 'text', 14),
    col('state', 'Số liệu', 'text', 10),
    col('clips', 'Số clip', 'number', 9),
    col('posts', 'Số bài viết', 'number', 10),
    col('qualified', 'Clip đủ view', 'number', 10),
    col('views', 'Lượt xem (≈)', 'number', 13),
    col('likes', 'Cảm xúc', 'number', 10),
    col('comments', 'Bình luận', 'number', 10),
    col('shares', 'Chia sẻ', 'number', 10),
    col('followers', 'Follower', 'number', 11),
    col('newFollowers', 'Follower mới', 'number', 11),
    col('rule', 'Mức KPI', 'text', 20),
    col('reason', 'Ghi chú', 'text', 44),
    col('scannedAt', 'Bot quét lúc (giờ VN)', 'text', 18),
    col('url', 'Link Page', 'text', 36),
  ];
  const rows: ExportCell[][] = [];
  for (const d of days) {
    for (const r of d.rows) {
      const n = (v: number) => (r.scanned ? v : null);
      rows.push([
        d.date,
        text(r.pageName),
        text(r.ownerNames.join(', ')),
        kpiText(r),
        !r.scanned ? '' : r.isFinal ? 'Đã chốt' : 'Tạm tính',
        n(r.clipCount),
        n(r.postCount ?? 0),
        n(r.qualifiedClips),
        n(r.totalViews),
        n(r.totalLikes),
        n(r.totalComments),
        n(r.totalShares),
        r.followers,
        r.newFollowers,
        `${r.kpi.minClips} clip ≥ ${fmtInt(r.kpi.minViews)} view${r.kpi.custom ? ' (riêng)' : ''}`,
        text(r.reason),
        vnDateTime(r.scannedAt),
        text(r.url),
      ]);
    }
  }
  return table('daily', 'Báo cáo KPI theo ngày', columns, rows, {
    note: 'Ngày KPI: 9:00 ngày đó -> 9:00 hôm sau (giờ VN). "Tạm tính" = ngày chưa kết thúc / chưa có lượt quét chốt. Lượt xem Facebook là số làm tròn. "Số bài viết" (ảnh / chữ / link, không tính reel) không tính vào KPI clip và không có lượt xem; cảm xúc / bình luận / chia sẻ đã gồm bài viết.',
  });
}

interface PageAgg {
  name: string;
  owners: string;
  scanned: number;
  passed: number;
  clips: number;
  posts: number;
  views: number;
  likes: number;
  comments: number;
  shares: number;
  f0: number | null;
  f1: number | null;
}

function pageTable(days: KpiExportDay[]): ExportTable {
  const columns = [
    col('page', 'Page', 'text', 28),
    col('owners', 'Người phụ trách', 'text', 24),
    col('scannedDays', 'Ngày chấm KPI', 'number', 11),
    col('passedDays', 'Ngày đạt KPI', 'number', 11),
    col('rate', 'Tỷ lệ đạt (%)', 'number', 11),
    col('clips', 'Tổng clip', 'number', 10),
    col('posts', 'Tổng bài viết', 'number', 12),
    col('views', 'Tổng lượt xem (≈)', 'number', 15),
    col('avgViews', 'View TB / clip', 'number', 12),
    col('likes', 'Cảm xúc', 'number', 10),
    col('comments', 'Bình luận', 'number', 10),
    col('shares', 'Chia sẻ', 'number', 10),
    col('f0', 'Follower đầu kỳ', 'number', 13),
    col('f1', 'Follower cuối kỳ', 'number', 13),
    col('fDiff', 'Follower tăng', 'number', 12),
  ];
  const byPage = new Map<number, PageAgg>();
  for (const d of days) {
    for (const r of d.rows) {
      let a = byPage.get(r.fanpageId);
      if (!a) {
        a = { name: r.pageName, owners: r.ownerNames.join(', '), scanned: 0, passed: 0, clips: 0, posts: 0, views: 0, likes: 0, comments: 0, shares: 0, f0: null, f1: null };
        byPage.set(r.fanpageId, a);
      }
      if (!r.scanned) continue;
      // Ngày nghỉ / không chấm KPI: vẫn cộng clip, lượt xem... nhưng không tính vào số ngày chấm KPI.
      if (!(r.exempt ?? r.notStarted)) a.scanned++;
      if (r.passed) a.passed++;
      a.clips += r.clipCount;
      a.posts += r.postCount ?? 0;
      a.views += r.totalViews;
      a.likes += r.totalLikes;
      a.comments += r.totalComments;
      a.shares += r.totalShares;
      if (r.followers != null) {
        if (a.f0 == null) a.f0 = r.followers;
        a.f1 = r.followers;
      }
    }
  }
  const aggs = [...byPage.values()];
  const rate = (passed: number, scanned: number) => (scanned ? Math.round((passed / scanned) * 1000) / 10 : null);
  const rows: ExportCell[][] = aggs.map((a) => [
    text(a.name),
    text(a.owners),
    a.scanned,
    a.passed,
    rate(a.passed, a.scanned),
    a.clips,
    a.posts,
    a.views,
    a.clips ? Math.round(a.views / a.clips) : null,
    a.likes,
    a.comments,
    a.shares,
    a.f0,
    a.f1,
    a.f0 != null && a.f1 != null ? a.f1 - a.f0 : null,
  ]);
  const sum = (k: keyof Omit<PageAgg, 'name' | 'owners'>) => aggs.reduce((s, a) => s + Number(a[k] ?? 0), 0);
  const totalsRow: ExportCell[] = [
    `Tổng ${aggs.length} Page`,
    '',
    sum('scanned'),
    sum('passed'),
    rate(sum('passed'), sum('scanned')),
    sum('clips'),
    sum('posts'),
    sum('views'),
    sum('clips') ? Math.round(sum('views') / sum('clips')) : null,
    sum('likes'),
    sum('comments'),
    sum('shares'),
    null,
    null,
    null,
  ];
  return table('pages', 'Tổng hợp theo Page', columns, rows, aggs.length ? { totalsRow } : {});
}

/** Sheet "Theo người": gộp theo người phụ trách (Page nhiều người -> tính cho mỗi người). */
function ownerTable(days: KpiExportDay[]): ExportTable {
  const columns = [
    col('owner', 'Người phụ trách', 'text', 24),
    col('pages', 'Số Page', 'number', 9),
    col('kpiDays', 'Ngày chấm KPI', 'number', 12),
    col('passed', 'Ngày đạt KPI', 'number', 12),
    col('rate', 'Tỷ lệ đạt (%)', 'number', 11),
    col('clips', 'Tổng clip', 'number', 10),
    col('posts', 'Tổng bài viết', 'number', 12),
    col('views', 'Tổng lượt xem (≈)', 'number', 15),
  ];
  const by = new Map<string, { pages: Set<number>; kpiDays: number; passed: number; clips: number; posts: number; views: number }>();
  for (const d of days)
    for (const r of d.rows)
      for (const o of r.ownerNames.length ? r.ownerNames : ['(chưa có người phụ trách)']) {
        const a = by.get(o) ?? { pages: new Set<number>(), kpiDays: 0, passed: 0, clips: 0, posts: 0, views: 0 };
        a.pages.add(r.fanpageId);
        if (r.scanned && !(r.exempt ?? r.notStarted)) a.kpiDays++;
        if (r.passed) a.passed++;
        if (r.scanned) {
          a.clips += r.clipCount;
          a.posts += r.postCount ?? 0;
          a.views += r.totalViews;
        }
        by.set(o, a);
      }
  const rows: ExportCell[][] = [...by.entries()]
    .map(([name, a]) => [text(name), a.pages.size, a.kpiDays, a.passed, a.kpiDays ? Math.round((a.passed / a.kpiDays) * 1000) / 10 : null, a.clips, a.posts, a.views] as ExportCell[])
    .sort((x, y) => Number(y[4] ?? -1) - Number(x[4] ?? -1));
  return table('owners', 'Tổng hợp theo người phụ trách', columns, rows);
}

export function buildKpiExportModel(from: string, to: string, days: KpiExportDay[]): FanpageExportModel {
  const used = new Set<string>();
  return {
    title: 'Báo cáo KPI Fanpage',
    period: { from, to },
    isEmpty: days.every((d) => d.rows.every((r) => !r.scanned)),
    sheets: [
      { name: safeSheetName('Theo ngày', used), table: dailyTable(days) },
      { name: safeSheetName('Theo Page', used), table: pageTable(days) },
      { name: safeSheetName('Theo người', used), table: ownerTable(days) },
    ],
  };
}

/** Tên file: BaoCaoKpiFanpage_<from>_<to>.xlsx */
export const kpiExportFilename = (from: string, to: string) => `BaoCaoKpiFanpage_${from}_${to}.xlsx`;
