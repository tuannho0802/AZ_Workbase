// Phần THUẦN của đồng bộ bot -> Fanpage (không DB) - xem giải thích ở fanpage-kpi-sync.ts. Có test: fanpage-kpi-sync.spec.ts.
import type { FanpagePost } from '../../database/entities/fanpage-post.entity';
import { postUrlKey } from '../fanpages/helpers/fanpage-url.helper';

const VN_OFFSET_MS = 7 * 60 * 60 * 1000;

/** Ngày lịch giờ VN (YYYY-MM-DD) của 1 thời điểm. */
export const vnDateOf = (at: Date | string): string => new Date(new Date(at).getTime() + VN_OFFSET_MS).toISOString().slice(0, 10);

/** reel/video id trong link Facebook (/reel/<id>, /videos/<id>, /videos/<slug>/<id>, watch?v=<id>). */
export function videoIdOf(url: string | null | undefined): string | null {
  if (!url) return null;
  const m = url.match(/\/reel\/(\d{6,})/) || url.match(/\/videos\/(?:[^/?#]+\/)?(\d{6,})/) || url.match(/[?&]v=(\d{6,})/);
  return m ? m[1] : null;
}

export interface SyncClip {
  externalId: string;
  url?: string | null;
  title?: string | null;
  publishedAt: string;
  views: number;
  /** Cảm xúc / bình luận / chia sẻ. null/undefined = bot không đọc được -> không đụng số đang có. */
  likes?: number | null;
  comments?: number | null;
  shares?: number | null;
}

export interface ExistingPost {
  id: number;
  url: string;
  title: string | null;
  postedDate: string | null;
  views: number | null;
  likes?: number | null;
  comments?: number | null;
  shares?: number | null;
  source: 'manual' | 'bot';
  externalId: string | null;
}

export type PostMetricPatch = Partial<Pick<FanpagePost, 'views' | 'likes' | 'comments' | 'shares'>>;
type PostPatch = Partial<Pick<FanpagePost, 'title' | 'postedDate' | 'views' | 'likes' | 'comments' | 'shares'>>;
type PostBefore = Pick<ExistingPost, 'title' | 'postedDate' | 'views' | 'likes' | 'comments' | 'shares'>;

export interface PostSyncPlan {
  create: Array<{ externalId: string; url: string; title: string | null; postedDate: string; views: number; likes: number | null; comments: number | null; shares: number | null }>;
  update: Array<{ id: number; patch: PostPatch; before: PostBefore }>;
  /** Bài NHẬP TAY được bot bổ sung số tương tác (và lượt xem khi bài chưa có số) - không đụng tiêu đề / ngày / số người dùng nhập. */
  filled: Array<{ id: number; externalId: string; patch: PostMetricPatch; before: PostBefore }>;
  /** Bài nhập tay đã có đủ số -> không đụng. */
  skipped: Array<{ id: number; externalId: string }>;
  /** Bài bot đã có và không đổi gì. */
  unchanged: number;
}

const beforeOf = (p: ExistingPost): PostBefore => ({
  title: p.title,
  postedDate: p.postedDate,
  views: p.views,
  likes: p.likes ?? null,
  comments: p.comments ?? null,
  shares: p.shares ?? null,
});

/**
 * Số liệu bot đọc được của 1 reel -> phần cần ghi vào 1 bài đăng:
 *  - cảm xúc / bình luận / chia sẻ: luôn theo bot (người dùng không nhập các số này), chỉ khi bot đọc được và số khác;
 *  - lượt xem: bài của bot -> theo bot; bài nhập tay -> chỉ điền khi bài CHƯA có số (không ghi đè số người dùng nhập).
 */
export function planPostMetrics(
  post: Pick<ExistingPost, 'source' | 'views' | 'likes' | 'comments' | 'shares'>,
  m: { views?: number | null; likes?: number | null; comments?: number | null; shares?: number | null },
): PostMetricPatch {
  const patch: PostMetricPatch = {};
  if (m.views != null && (post.source === 'bot' ? (post.views ?? null) !== m.views : post.views == null && m.views > 0)) patch.views = m.views;
  for (const k of ['likes', 'comments', 'shares'] as const) {
    const v = m[k];
    if (v != null && (post[k] ?? null) !== v) patch[k] = v;
  }
  return patch;
}

const clipUrl = (c: SyncClip): string => c.url || `https://www.facebook.com/reel/${c.externalId}/`;
const clipTitle = (c: SyncClip): string | null => (c.title?.trim() ? c.title.trim().slice(0, 200) : null);

export function planPostSync(existing: ExistingPost[], clips: SyncClip[]): PostSyncPlan {
  const byVideo = new Map<string, ExistingPost>();
  const byUrl = new Map<string, ExistingPost>();
  for (const p of existing) {
    const vid = p.externalId || videoIdOf(p.url);
    if (vid && !byVideo.has(vid)) byVideo.set(vid, p);
    const key = postUrlKey(p.url);
    if (!byUrl.has(key)) byUrl.set(key, p);
  }
  const plan: PostSyncPlan = { create: [], update: [], filled: [], skipped: [], unchanged: 0 };
  const seen = new Set<string>();
  for (const c of clips) {
    if (seen.has(c.externalId)) continue;
    seen.add(c.externalId);
    const url = clipUrl(c);
    const found = byVideo.get(c.externalId) ?? byVideo.get(videoIdOf(url) ?? '') ?? byUrl.get(postUrlKey(url));
    const postedDate = vnDateOf(c.publishedAt);
    const title = clipTitle(c);
    if (!found) {
      plan.create.push({ externalId: c.externalId, url, title, postedDate, views: c.views, likes: c.likes ?? null, comments: c.comments ?? null, shares: c.shares ?? null });
      continue;
    }
    const metrics = planPostMetrics(found, c);
    if (found.source !== 'bot') {
      if (Object.keys(metrics).length) plan.filled.push({ id: found.id, externalId: c.externalId, patch: metrics, before: beforeOf(found) });
      else plan.skipped.push({ id: found.id, externalId: c.externalId });
      continue;
    }
    const patch: PostPatch = { ...metrics };
    if (title && found.title !== title) patch.title = title;
    if (found.postedDate !== postedDate) patch.postedDate = postedDate;
    if (Object.keys(patch).length) plan.update.push({ id: found.id, patch, before: beforeOf(found) });
    else plan.unchanged++;
  }
  return plan;
}

