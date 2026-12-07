import type { FanpageKpiDaily } from '../../database/entities/fanpage-kpi-daily.entity';
import type { KpiClipRow } from './fanpage-kpi-clips';

/**
 * SAO LƯU trước khi ghi đè (Báo cáo KPI Fanpage). Xem entity `FanpageKpiBackup`.
 * Giữ `FANPAGE_KPI_BACKUP_DAYS` ngày (mặc định 7; tối thiểu 1 = luôn còn bản trong 24 giờ; tối đa 90).
 */
export const DEFAULT_BACKUP_DAYS = 7;
export function backupRetentionDays(env: NodeJS.ProcessEnv = process.env): number {
  const n = Number(env.FANPAGE_KPI_BACKUP_DAYS);
  if (!Number.isFinite(n) || env.FANPAGE_KPI_BACKUP_DAYS === undefined || env.FANPAGE_KPI_BACKUP_DAYS === '') return DEFAULT_BACKUP_DAYS;
  return Math.min(90, Math.max(1, Math.floor(n)));
}

export interface BackupDaily {
  clipCount: number;
  totalViews: number;
  totalLikes: number;
  totalComments: number;
  totalShares: number;
  followers: number | null;
  newFollowers: number | null;
  isFinal: boolean;
  scannedAt: string | null;
}

export const dailyToBackup = (d: FanpageKpiDaily): BackupDaily => ({
  clipCount: d.clipCount,
  totalViews: d.totalViews,
  totalLikes: d.totalLikes,
  totalComments: d.totalComments,
  totalShares: d.totalShares,
  followers: d.followers ?? null,
  newFollowers: d.newFollowers ?? null,
  isFinal: !!d.isFinal,
  scannedAt: d.scannedAt ? new Date(d.scannedAt).toISOString() : null,
});

const clipKey = (c: KpiClipRow) =>
  [c.externalId, c.views, c.likes, c.comments, c.shares ?? '', c.viewsText ?? '', c.title ?? '', c.url ?? ''].join('|');

/** Có thay đổi số liệu không (tổng / danh sách clip / số liệu từng clip). Không đổi -> không cần sao lưu. */
export function kpiDataChanged(before: { daily: BackupDaily; clips: KpiClipRow[] }, after: { daily: BackupDaily; clips: KpiClipRow[] }): boolean {
  const t = (d: BackupDaily) => [d.clipCount, d.totalViews, d.totalLikes, d.totalComments, d.totalShares, d.followers].join('|');
  if (t(before.daily) !== t(after.daily)) return true;
  const a = before.clips.map(clipKey).sort().join('\n');
  const b = after.clips.map(clipKey).sort().join('\n');
  return a !== b;
}

/** Đọc lại clip từ bản sao lưu (publishedAt dạng chuỗi -> Date). */
export function parseBackupClips(raw: string): KpiClipRow[] {
  const arr = JSON.parse(raw) as (Omit<KpiClipRow, 'publishedAt'> & { publishedAt: string })[];
  return arr.map((c) => ({ ...c, publishedAt: new Date(c.publishedAt) }));
}
