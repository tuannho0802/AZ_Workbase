/**
 * Follower do bot đọc: kiểm tra BẤT THƯỜNG trước khi ghi (sự cố 08/12/2026: bot đọc nhầm Page khác, 0 -> 1.600).
 * Thay đổi quá lớn so với mốc gần nhất -> CHƯA ghi, lưu vào Nhật ký cập nhật của Page; lần quét sau (>= 6 giờ) vẫn đọc ra
 * số tương tự thì mới ghi. Nhờ vậy Page tăng thật, hoặc số sai cũ cần sửa về đúng, chỉ trễ 1 lượt quét.
 */
import { EntityManager, IsNull, Not } from 'typeorm';
import { FanpageActivityLog } from '../../database/entities/fanpage-activity-log.entity';
import { FanpageMetricSnapshot } from '../../database/entities/fanpage-metric-snapshot.entity';
import { vnDateOf } from './fanpage-kpi-sync.plan';

export const HELD_ACTION = 'BOT_FOLLOWERS_HELD';
const HOUR = 3600_000;
const CONFIRM_AFTER_MS = 6 * HOUR;
const HOLD_EXPIRES_MS = 7 * 24 * HOUR;

/** Lệch từ 500 follower VÀ gấp từ 2 lần (tăng hoặc giảm). */
export function isSuspiciousFollowers(prev: number, next: number): boolean {
  return Math.abs(next - prev) >= 500 && Math.max(prev, next) >= 2 * Math.min(prev, next);
}

/** 2 lần đọc coi là giống nhau: lệch <= 50 hoặc <= 20%. */
export const similarFollowers = (a: number, b: number) => Math.abs(a - b) <= Math.max(50, 0.2 * Math.max(a, b));

export interface HeldReading {
  followers: number;
  at: Date;
}
export interface FollowerReview {
  accept: boolean;
  prev: number | null;
  /** Đã có lần giữ lại trước đó với số tương tự (đang chờ đủ 6 giờ) -> không ghi nhật ký thêm. */
  alreadyHeld: boolean;
  /** Số vừa đọc quay về mức TRƯỚC cú nhảy đã ghi (cú nhảy là đọc nhầm) -> ghi ngay, không chờ 6 giờ. */
  reverted: boolean;
}

/** Phần thuần: có ghi số follower này không? */
export function decideFollowers(prev: number | null, next: number, held: HeldReading | null, now: Date, before: number | null = null, older: number | null = null): FollowerReview {
  if (prev == null || !isSuspiciousFollowers(prev, next)) return { accept: true, prev, alreadyHeld: false, reverted: false };
  // `before` từng là cú nhảy sai đã bị sửa (older ≈ prev, vd 0 -> 1.600 -> 0) thì đọc lại ra 1.600 KHÔNG phải quay về mức đúng.
  const beforeWasSpike = before != null && older != null && isSuspiciousFollowers(older, before) && similarFollowers(older, prev);
  if (before != null && !beforeWasSpike && isSuspiciousFollowers(before, prev) && similarFollowers(before, next)) return { accept: true, prev, alreadyHeld: false, reverted: true };
  const age = held ? now.getTime() - held.at.getTime() : Infinity;
  const matches = !!held && age <= HOLD_EXPIRES_MS && similarFollowers(held.followers, next);
  return { accept: matches && age >= CONFIRM_AFTER_MS, prev, alreadyHeld: matches, reverted: false };
}

export async function reviewFollowers(em: EntityManager, fanpageId: number, followers: number, now: Date): Promise<FollowerReview> {
  const recent = await em.getRepository(FanpageMetricSnapshot).find({
    where: { fanpageId, followers: Not(IsNull()) },
    order: { snapshotDate: 'DESC' },
    take: 3,
  });
  const prev = recent[0]?.followers ?? null;
  const before = recent[1]?.followers ?? null;
  const plain = decideFollowers(prev, followers, null, now, before, recent[2]?.followers ?? null);
  if (plain.accept) return plain;
  const log = await em.getRepository(FanpageActivityLog).findOne({ where: { fanpageId, action: HELD_ACTION }, order: { id: 'DESC' } });
  const d = log?.data as { followers?: number; at?: string } | null | undefined;
  return decideFollowers(prev, followers, d?.at && d.followers != null ? { followers: d.followers, at: new Date(d.at) } : null, now);
}

export async function recordHeldFollowers(em: EntityManager, fanpageId: number, followers: number, review: FollowerReview, now: Date): Promise<void> {
  if (review.alreadyHeld) return;
  const n = (v: number | null) => (v ?? 0).toLocaleString('vi-VN');
  await em.getRepository(FanpageActivityLog).save({
    fanpageId,
    source: 'bot',
    action: HELD_ACTION,
    userId: null,
    summary: `Bot đọc follower bất thường: ${n(review.prev)} → ${n(followers)}. Chưa ghi, chờ lần quét sau xác nhận.`,
    data: { followers, prev: review.prev, at: now.toISOString() },
  });
}

/** Ghi follower vào Số liệu Page ngày quét (giờ VN). Dòng ngày đó đã nhập tay -> giữ nguyên. */
export async function saveFollowers(
  em: EntityManager,
  fanpageId: number,
  followers: number,
  now: Date,
): Promise<{ result: 'saved' | 'skipped_manual'; before: number | null }> {
  const repo = em.getRepository(FanpageMetricSnapshot);
  const snapshotDate = vnDateOf(now);
  const row = await repo.findOne({ where: { fanpageId, snapshotDate } });
  if (row && row.source !== 'bot') return { result: 'skipped_manual', before: null };
  if (row) {
    if (row.followers !== followers) await repo.update(row.id, { followers });
    return { result: 'saved', before: row.followers };
  }
  await repo.insert({ fanpageId, snapshotDate, followers, source: 'bot', createdById: null, updatedById: null });
  return { result: 'saved', before: null };
}
