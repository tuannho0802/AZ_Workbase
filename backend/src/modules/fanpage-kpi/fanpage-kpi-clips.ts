/**
 * Gộp danh sách clip của 1 (Page, ngày KPI) khi bot gửi số liệu - THUẦN (không DB), có test: fanpage-kpi-clips.spec.ts.
 *  - `replace` (quét thường): danh sách gửi lên là TOÀN BỘ clip của ngày -> clip không có trong lần gửi bị bỏ.
 *  - `merge` (quét bù): chỉ cập nhật / thêm các clip gửi lên, GIỮ nguyên clip khác (quét bù mở thẳng từng reel, không
 *    cuộn lại cả tab, nên không được coi là danh sách đầy đủ).
 * Ở cả 2 chế độ: số bot KHÔNG đọc được lần này (chia sẻ, tiêu đề, link, chữ lượt xem) thì giữ giá trị lần trước.
 */
export type KpiItemKind = 'clip' | 'post';

/**
 * Loại mục bot gửi: `kind` bot gửi (v1.1.2+) nếu có; bot v1.1.1 chưa gửi `kind` nhưng bài viết có link
 * /posts/<id> hoặc permalink.php -> suy ra 'post'. Còn lại là 'clip' (reel / video).
 */
export function kindOf(c: { kind?: string | null; url?: string | null }): KpiItemKind {
  if (c.kind === 'post' || c.kind === 'clip') return c.kind;
  return c.url && POST_URL_RE.test(c.url) ? 'post' : 'clip';
}

/**
 * Link bài viết: /posts/<id>, permalink.php, story.php, `story_fbid=` (kể cả pfbid - Page `profile.php?id=` giao diện mới),
 * và link ẢNH của bài (/photo/?fbid=, /photo.php, /<Page>/photos/...). Reel / video (/reel/, /videos/, /watch/) KHÔNG khớp.
 */
const POST_URL_RE = /\/posts\/|permalink\.php|story\.php|story_fbid=|\/photo[/.?]|\/photos\//i;

export interface KpiClipRow {
  kind: KpiItemKind;
  externalId: string;
  url: string | null;
  title: string | null;
  publishedAt: Date;
  views: number;
  viewsText: string | null;
  likes: number;
  comments: number;
  /** null = chưa đọc được số chia sẻ. */
  shares: number | null;
}

export interface IncomingClip {
  kind?: KpiItemKind;
  externalId: string;
  url?: string;
  title?: string;
  publishedAt: string;
  views: number;
  viewsText?: string;
  likes: number;
  comments: number;
  shares?: number;
}

export type IngestMode = 'replace' | 'merge';

export function toClipRow(c: IncomingClip, prev?: KpiClipRow): KpiClipRow {
  return {
    kind: kindOf({ kind: c.kind ?? prev?.kind, url: c.url ?? prev?.url }),
    externalId: c.externalId,
    url: c.url ?? prev?.url ?? null,
    title: c.title ?? prev?.title ?? null,
    publishedAt: new Date(c.publishedAt),
    views: c.views,
    viewsText: c.viewsText ?? prev?.viewsText ?? null,
    likes: c.likes,
    comments: c.comments,
    shares: c.shares ?? prev?.shares ?? null,
  };
}

/** Trả { clips: danh sách cuối cùng (theo giờ đăng), touched: các clip của lần gửi này (đã gộp số cũ) }. */
export function mergeKpiClips(
  existing: KpiClipRow[],
  incoming: IncomingClip[],
  mode: IngestMode = 'replace',
) {
  const prevById = new Map(existing.map((c) => [c.externalId, c]));
  const touched = incoming.map((c) => toClipRow(c, prevById.get(c.externalId)));
  let clips: KpiClipRow[];
  if (mode === 'merge') {
    const byId = new Map(existing.map((c) => [c.externalId, c]));
    for (const c of touched) byId.set(c.externalId, c);
    clips = [...byId.values()];
  } else clips = touched;
  clips.sort((a, b) => a.publishedAt.getTime() - b.publishedAt.getTime());
  return { clips, touched };
}

/**
 * Tổng của ngày: `clipCount` / `totalViews` CHỈ tính clip (bài viết không có lượt xem, không tính KPI clip);
 * cảm xúc / bình luận / chia sẻ tính cả bài viết (cùng loại tương tác); `postCount` = số bài viết.
 */
export function clipTotals(clips: KpiClipRow[]) {
  const onlyClips = clips.filter((c) => (c.kind ?? 'clip') !== 'post');
  return {
    clipCount: onlyClips.length,
    postCount: clips.length - onlyClips.length,
    totalViews: onlyClips.reduce((a, c) => a + c.views, 0),
    totalLikes: clips.reduce((a, c) => a + c.likes, 0),
    totalComments: clips.reduce((a, c) => a + c.comments, 0),
    totalShares: clips.reduce((a, c) => a + (c.shares ?? 0), 0),
  };
}

/** Clip thiếu số liệu tương tác (chưa có số chia sẻ = quét bằng bot cũ / reel đọc lỗi) -> cần "Quét bù". */
export const isClipMissingEngagement = (c: { shares: number | null; kind?: string | null }) =>
  c.kind !== 'post' && c.shares == null; // bài viết: không có "Quét bù" (bot quét bù chỉ mở reel) -> không tính thiếu

/** Mục mới / mất giữa 2 lần quét cùng (Page, ngày), TÁCH clip và bài viết (bài viết không lẫn vào số clip mới / mất). */
export function diffItemsByKind(
  before: Array<{ externalId: string; kind?: string | null; url?: string | null }>,
  after: Array<{ externalId: string; kind?: string | null; url?: string | null }>,
) {
  const ids = (rows: typeof before, k: KpiItemKind) => rows.filter((c) => kindOf(c) === k).map((c) => c.externalId);
  const diff = (k: KpiItemKind) => {
    const b = new Set(ids(before, k));
    const a = new Set(ids(after, k));
    return { added: [...a].filter((id) => !b.has(id)).length, removed: [...b].filter((id) => !a.has(id)).length };
  };
  const clip = diff('clip');
  const post = diff('post');
  return { clipsAdded: clip.added, clipsRemoved: clip.removed, postsAdded: post.added, postsRemoved: post.removed };
}

/** Số liệu đổi giữa 2 lần đọc cùng 1 mục (lượt xem, cảm xúc, bình luận, chia sẻ - chia sẻ null = chưa đọc được, không tính đổi). */
function metricsChanged(a: Pick<KpiClipRow, 'views' | 'likes' | 'comments' | 'shares'>, b: Pick<KpiClipRow, 'views' | 'likes' | 'comments' | 'shares'>): boolean {
  return a.views !== b.views || a.likes !== b.likes || a.comments !== b.comments || (b.shares != null && a.shares !== b.shares);
}

export interface KindUpdateCounts {
  /** Mục lần này mới thấy (trước đó chưa có trong ngày). */
  added: number;
  /** Mục đã có, lần này đọc lại thấy số liệu ĐỔI (được cập nhật). */
  updated: number;
  /** Mục đã có, đọc lại số liệu y như cũ. */
  unchanged: number;
}

/**
 * Reel / bài viết của 1 lần gửi có được CẬP NHẬT không (Tổng kết tuần, bot v1.2.0): so các mục bot gửi lên (`touched`, đã gộp
 * số cũ) với số đã lưu trước đó (`before`), TÁCH clip và bài viết. Mục không gửi lên lần này không tính (chế độ merge giữ nguyên).
 */
export function diffUpdatesByKind(before: KpiClipRow[], touched: KpiClipRow[]): { clips: KindUpdateCounts; posts: KindUpdateCounts } {
  const prev = new Map(before.map((c) => [c.externalId, c]));
  const out = { clips: { added: 0, updated: 0, unchanged: 0 }, posts: { added: 0, updated: 0, unchanged: 0 } };
  for (const c of touched) {
    const bucket = kindOf(c) === 'post' ? out.posts : out.clips;
    const p = prev.get(c.externalId);
    if (!p) bucket.added++;
    else if (metricsChanged(p, c)) bucket.updated++;
    else bucket.unchanged++;
  }
  return out;
}

export interface KindTotals {
  count: number;
  views: number;
  likes: number;
  comments: number;
  shares: number;
}

/**
 * Thống kê TÁCH RIÊNG reel/video và bài viết (bài viết không có lượt xem; cảm xúc / bình luận / chia sẻ tính riêng thay vì
 * gộp chung như `clipTotals`). Dùng cho báo cáo ngày + tổng kết tuần.
 */
export function kindTotals(items: Array<{ kind?: string | null; url?: string | null; views: number; likes: number; comments: number; shares: number | null }>): {
  reels: KindTotals;
  posts: KindTotals;
} {
  const zero = (): KindTotals => ({ count: 0, views: 0, likes: 0, comments: 0, shares: 0 });
  const out = { reels: zero(), posts: zero() };
  for (const c of items) {
    const t = kindOf(c) === 'post' ? out.posts : out.reels;
    t.count++;
    if (t === out.reels) t.views += c.views;
    t.likes += c.likes;
    t.comments += c.comments;
    t.shares += c.shares ?? 0;
  }
  return out;
}
