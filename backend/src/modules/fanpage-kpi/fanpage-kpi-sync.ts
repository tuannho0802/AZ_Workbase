/**
 * Đồng bộ số liệu bot (Báo cáo KPI Fanpage) sang module Fanpage, chạy TRONG transaction của lần bot gửi 1 ngày KPI:
 *   1. Bài đăng: mỗi clip -> 1 bài đăng của Page.
 *      - Chưa có bài (so theo reel/video id, rồi theo link đã chuẩn hoá) -> TẠO bài mới (source = 'bot').
 *      - Đã có bài DO BOT tạo -> cập nhật lượt xem / tiêu đề / ngày đăng nếu khác.
 *      - Đã có bài NHẬP TAY (hoặc bài bot đã bị người dùng sửa tay) -> BỎ QUA, không đụng.
 *   2. Follower: ghi vào Số liệu Page ngày quét (giờ VN). Dòng ngày đó đã nhập tay -> bỏ qua.
 *   3. Ghi 1 dòng "Nhật ký cập nhật" (source = 'bot') tóm tắt những gì đã đồng bộ.
 * Hàm `planPostSync` thuần (có test); `applyKpiSync` ghi DB.
 */
import { EntityManager } from 'typeorm';
import { FanpagePost } from '../../database/entities/fanpage-post.entity';
import { FanpageMetricSnapshot } from '../../database/entities/fanpage-metric-snapshot.entity';
import { FanpageActivityLog } from '../../database/entities/fanpage-activity-log.entity';
import { normalizeFanpageUrl } from '../fanpages/fanpages.service';
import { planPostSync, SyncClip, ExistingPost, vnDateOf } from './fanpage-kpi-sync.plan';

export { planPostSync, planPostMetrics, videoIdOf, vnDateOf } from './fanpage-kpi-sync.plan';
export type { SyncClip, ExistingPost, PostSyncPlan, PostMetricPatch } from './fanpage-kpi-sync.plan';

export interface KpiSyncResult {
  postsCreated: number;
  postsUpdated: number;
  postsSkipped: number;
  /** Bài nhập tay được bot bổ sung cảm xúc / bình luận / chia sẻ (lượt quét cũ không có). */
  postsFilled?: number;
  followers: 'saved' | 'skipped_manual' | 'none';
}

const n = (v: number) => v.toLocaleString('vi-VN');
const dmy = (d: string) => d.split('-').reverse().join('/');

/** Ghi đồng bộ cho 1 Page trong 1 lần bot gửi (dùng `em` của transaction ingest). */
export async function applyKpiSync(
  em: EntityManager,
  args: { fanpageId: number; reportDate: string; isFinal: boolean; clips: SyncClip[]; followers: number | null; scannedAt: Date },
): Promise<KpiSyncResult> {
  const postRepo = em.getRepository(FanpagePost);
  const existing = (await postRepo.find({
    where: { fanpageId: args.fanpageId },
    select: ['id', 'url', 'title', 'postedDate', 'views', 'likes', 'comments', 'shares', 'source', 'externalId'],
  })) as ExistingPost[];
  const plan = planPostSync(existing, args.clips);
  const now = args.scannedAt;

  let createdIds: number[] = [];
  if (plan.create.length) {
    const saved = await postRepo.save(
      plan.create.map((c) =>
        postRepo.create({
          fanpageId: args.fanpageId,
          url: normalizeFanpageUrl(c.url),
          title: c.title,
          postedDate: c.postedDate,
          views: c.views,
          likes: c.likes,
          comments: c.comments,
          shares: c.shares,
          metricsUpdatedAt: now,
          source: 'bot',
          externalId: c.externalId,
          note: null,
          postTypeId: null,
          createdById: null,
        }),
      ),
    );
    createdIds = saved.map((p) => p.id);
  }
  const touchesMetrics = (p: object) => ['views', 'likes', 'comments', 'shares'].some((k) => k in p);
  for (const u of plan.update) await postRepo.update(u.id, { ...u.patch, ...(touchesMetrics(u.patch) ? { metricsUpdatedAt: now } : {}) });
  // Bài nhập tay: chỉ ghi số liệu (source giữ 'manual', không đổi tiêu đề / ngày).
  for (const f of plan.filled) await postRepo.update(f.id, { ...f.patch, metricsUpdatedAt: now });

  // Follower: mốc tại ngày quét (giờ VN). Dòng đã nhập tay -> giữ nguyên số của người dùng.
  let followers: KpiSyncResult['followers'] = 'none';
  let followerBefore: number | null = null;
  const snapshotDate = vnDateOf(now);
  if (args.followers != null) {
    const snapRepo = em.getRepository(FanpageMetricSnapshot);
    const row = await snapRepo.findOne({ where: { fanpageId: args.fanpageId, snapshotDate } });
    if (row && row.source !== 'bot') followers = 'skipped_manual';
    else if (row) {
      followerBefore = row.followers;
      if (row.followers !== args.followers) await snapRepo.update(row.id, { followers: args.followers });
      followers = 'saved';
    } else {
      await snapRepo.insert({ fanpageId: args.fanpageId, snapshotDate, followers: args.followers, source: 'bot', createdById: null, updatedById: null });
      followers = 'saved';
    }
  }

  const parts: string[] = [`${args.clips.length} clip`];
  if (plan.create.length) parts.push(`thêm ${plan.create.length} bài đăng`);
  if (plan.update.length) parts.push(`cập nhật ${plan.update.length} bài của bot`);
  if (plan.filled.length) parts.push(`bổ sung số tương tác cho ${plan.filled.length} bài nhập tay`);
  if (plan.skipped.length) parts.push(`bỏ qua ${plan.skipped.length} bài đã nhập tay`);
  if (followers === 'saved') parts.push(`follower ${followerBefore != null && followerBefore !== args.followers ? `${n(followerBefore)} → ` : ''}${n(args.followers!)}`);
  if (followers === 'skipped_manual') parts.push('follower ngày này đã nhập tay nên giữ nguyên');
  await em.getRepository(FanpageActivityLog).save({
    fanpageId: args.fanpageId,
    source: 'bot',
    action: 'BOT_SYNC',
    userId: null,
    summary: `Bot quét ngày KPI ${dmy(args.reportDate)}${args.isFinal ? '' : ' (tạm tính)'}: ${parts.join(', ')}`.slice(0, 500),
    data: {
      reportDate: args.reportDate,
      isFinal: args.isFinal,
      clips: args.clips.length,
      createdPostIds: createdIds,
      updated: plan.update.map((u) => ({ id: u.id, before: u.before, after: u.patch })),
      filled: plan.filled.map((f) => ({ id: f.id, before: f.before, after: f.patch })),
      skippedPostIds: plan.skipped.map((s) => s.id),
      followers: args.followers,
      followersBefore: followerBefore,
      followersResult: followers,
      snapshotDate,
    },
  });

  return { postsCreated: plan.create.length, postsUpdated: plan.update.length, postsSkipped: plan.skipped.length, postsFilled: plan.filled.length, followers };
}
