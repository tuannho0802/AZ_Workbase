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
}

export interface ExistingPost {
  id: number;
  url: string;
  title: string | null;
  postedDate: string | null;
  views: number | null;
  source: 'manual' | 'bot';
  externalId: string | null;
}

export interface PostSyncPlan {
  create: Array<{ externalId: string; url: string; title: string | null; postedDate: string; views: number }>;
  update: Array<{ id: number; patch: Partial<Pick<FanpagePost, 'title' | 'postedDate' | 'views'>>; before: Pick<ExistingPost, 'title' | 'postedDate' | 'views'> }>;
  /** Bài đã có nhưng nhập tay -> không đụng. */
  skipped: Array<{ id: number; externalId: string }>;
  /** Bài bot đã có và không đổi gì. */
  unchanged: number;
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
  const plan: PostSyncPlan = { create: [], update: [], skipped: [], unchanged: 0 };
  const seen = new Set<string>();
  for (const c of clips) {
    if (seen.has(c.externalId)) continue;
    seen.add(c.externalId);
    const url = clipUrl(c);
    const found = byVideo.get(c.externalId) ?? byVideo.get(videoIdOf(url) ?? '') ?? byUrl.get(postUrlKey(url));
    const postedDate = vnDateOf(c.publishedAt);
    const title = clipTitle(c);
    if (!found) {
      plan.create.push({ externalId: c.externalId, url, title, postedDate, views: c.views });
      continue;
    }
    if (found.source !== 'bot') {
      plan.skipped.push({ id: found.id, externalId: c.externalId });
      continue;
    }
    const patch: PostSyncPlan['update'][number]['patch'] = {};
    if ((found.views ?? null) !== c.views) patch.views = c.views;
    if (title && found.title !== title) patch.title = title;
    if (found.postedDate !== postedDate) patch.postedDate = postedDate;
    if (Object.keys(patch).length) plan.update.push({ id: found.id, patch, before: { title: found.title, postedDate: found.postedDate, views: found.views } });
    else plan.unchanged++;
  }
  return plan;
}

