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
  return c.url && /\/posts\/|permalink\.php/i.test(c.url) ? 'post' : 'clip';
}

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
