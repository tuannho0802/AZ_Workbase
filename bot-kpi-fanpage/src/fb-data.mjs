// ĐỌC NHANH dữ liệu video từ JSON mà CHÍNH Facebook đã gửi cho trình duyệt (không mở từng reel):
//   1. JSON nhúng sẵn trong HTML lúc tải trang: <script type="application/json"> (dữ liệu "hydration" cho React).
//   2. Phản hồi /api/graphql/ mà trang TỰ tải khi người dùng cuộn tab Reels / Video.
// Bot chỉ ĐỌC những gì trình duyệt đã nhận (lắng nghe), KHÔNG tự gửi request, không bấm, không thao tác gì khác.
//
// Vì sao không dùng class CSS: Facebook sinh class tự động (vd "x1rg5ohu x1n2onr6") và đổi theo mỗi lần phát hành ->
// selector theo class gãy liên tục. JSON dữ liệu thì giữ tên trường ổn định hơn nhiều (publish_time, play_count...).
// Tên trường có thể đổi theo thời gian -> TẤT CẢ gom ở FIELD_KEYS dưới đây để sửa 1 chỗ; chạy `npm run inspect-page`
// để xem trường nào đang có dữ liệu.
//
// File này THUẦN (không Playwright) để test dễ; phần gắn vào trình duyệt ở facebook.mjs.
import { parseCount } from './kpi-time.mjs';

/** Tên trường Facebook hay dùng cho từng loại số liệu (thứ tự = ưu tiên). Sửa ở đây khi Facebook đổi tên. */
export const FIELD_KEYS = {
  /** Thời điểm đăng (giây Unix). */
  time: ['publish_time', 'creation_time', 'created_time', 'publish_timestamp'],
  /** Lượt xem dạng số. */
  views: ['play_count', 'video_view_count', 'view_count', 'total_plays', 'play_count_v2'],
  /** Lượt xem dạng chữ đã làm tròn ("1,2K"). */
  viewsText: ['play_count_reduced', 'view_count_reduced', 'video_view_count_reduced'],
  /** Cảm xúc / lượt thích: số, hoặc object có `count`. */
  likes: ['reaction_count', 'reactors', 'unified_reactors', 'like_count', 'likers', 'top_reactions'],
  /** Bình luận: số, hoặc object có `count` / `total_count`. */
  comments: ['total_comment_count', 'comment_count', 'comments_count', 'comments', 'comment_rendering_instance'],
  /** Tiêu đề / mô tả. */
  title: ['message', 'title', 'description', 'savable_description', 'name'],
};

/** Khoá id video (giá trị chuỗi số >= 6 chữ số). */
const ID_KEYS = ['video_id', 'videoId', 'videoID', 'video_fbid', 'post_id_video', 'id'];
const NUM_ID = /^\d{6,}$/;
/** Object con thường bọc video (vd node Reel -> { video: { id } }). */
const VIDEO_WRAPPERS = ['video', 'short_form_video_context', 'playback_video', 'attached_video', 'media'];

const isObj = (v) => v !== null && typeof v === 'object';

/**
 * Tách 1 phản hồi Facebook thành các object JSON. Hỗ trợ tiền tố "for (;;);" và phản hồi GraphQL gửi NHIỀU
 * object nối nhau theo dòng (streaming / @defer). Phần không parse được bỏ qua.
 */
export function parseFbPayload(text) {
  if (!text) return [];
  const body = String(text).replace(/^\s*for\s*\(;;\);\s*/, '');
  try {
    return [JSON.parse(body)];
  } catch {}
  const out = [];
  for (const line of body.split(/\r?\n/)) {
    const t = line.trim();
    if (!t || (t[0] !== '{' && t[0] !== '[')) continue;
    try {
      out.push(JSON.parse(t));
    } catch {}
  }
  return out;
}

/** Số đếm: số trực tiếp, chuỗi số, hoặc object { count | total_count | i18n... }. */
function countOf(v) {
  if (typeof v === 'number' && Number.isFinite(v) && v >= 0) return Math.round(v);
  if (typeof v === 'string') {
    if (/^\d+$/.test(v)) return Number(v);
    return null;
  }
  if (isObj(v)) {
    for (const k of ['count', 'total_count', 'totalCount', 'reaction_count']) {
      if (k in v) {
        const c = countOf(v[k]);
        if (c != null) return c;
      }
    }
    for (const k of ['i18n_reaction_count', 'i18n_count', 'count_reduced']) {
      if (typeof v[k] === 'string') return parseCount(v[k]);
    }
  }
  return null;
}

function textOf(v) {
  if (typeof v === 'string') return v.trim() || null;
  if (isObj(v) && typeof v.text === 'string') return v.text.trim() || null;
  return null;
}

/** Giây Unix hợp lệ (2010 -> 2100). */
const unixSec = (v) => {
  const n = typeof v === 'string' && /^\d{10}$/.test(v) ? Number(v) : v;
  return typeof n === 'number' && n > 1262304000 && n < 4102444800 ? n : null;
};

function videoIdOf(o) {
  for (const k of ID_KEYS) {
    const v = o[k];
    if ((typeof v === 'string' && NUM_ID.test(v)) || (typeof v === 'number' && v > 99999)) {
      // `id` chung chung chỉ tính là id video khi node có dấu hiệu là video.
      if (k === 'id' && !looksLikeVideo(o)) continue;
      return String(v);
    }
  }
  for (const w of VIDEO_WRAPPERS) {
    const inner = o[w];
    if (isObj(inner)) {
      const id = inner.id ?? inner.video_id ?? inner.videoId;
      if ((typeof id === 'string' && NUM_ID.test(id)) || (typeof id === 'number' && id > 99999)) return String(id);
    }
  }
  return null;
}

function looksLikeVideo(o) {
  if (o.__typename === 'Video' || o.__isVideo || o.__typename === 'ShortFormVideo') return true;
  return [...FIELD_KEYS.time, ...FIELD_KEYS.views, ...FIELD_KEYS.viewsText, 'playable_url', 'playable_duration_in_ms', 'length_in_second'].some(
    (k) => k in o,
  );
}

/** Lấy số liệu nằm ngay trong object hoặc object con 1-2 tầng (feedback, video, ufi...). */
function factsOf(o) {
  const f = {};
  const scan = (node, depth) => {
    if (!isObj(node) || depth > 2) return;
    for (const k of FIELD_KEYS.time) if (f.publishTime == null && k in node) f.publishTime = unixSec(node[k]);
    for (const k of FIELD_KEYS.views) if (f.views == null && k in node) f.views = countOf(node[k]);
    for (const k of FIELD_KEYS.viewsText) if (f.viewsText == null && typeof node[k] === 'string') f.viewsText = node[k];
    for (const k of FIELD_KEYS.likes) if (f.likes == null && k in node) f.likes = countOf(node[k]);
    for (const k of FIELD_KEYS.comments) if (f.comments == null && k in node) f.comments = countOf(node[k]);
    for (const k of FIELD_KEYS.title) if (f.title == null && k in node) f.title = textOf(node[k]);
    for (const [k, v] of Object.entries(node)) {
      if (!isObj(v) || Array.isArray(v)) continue;
      // Không đi sâu vào node video KHÁC (tránh lấy nhầm số liệu của video bên cạnh).
      const otherId = v.id ?? v.video_id;
      if (depth > 0 && otherId && NUM_ID.test(String(otherId)) && k !== 'video') continue;
      scan(v, depth + 1);
    }
  };
  scan(o, 0);
  for (const k of Object.keys(f)) if (f[k] == null) delete f[k];
  if (f.views == null && f.viewsText) f.views = parseCount(f.viewsText) ?? undefined;
  if (f.views == null) delete f.views;
  return f;
}

/**
 * Duyệt cây JSON, gom số liệu theo id video vào `into` (Map id -> {publishTime, views, viewsText, likes, comments, title}).
 * Cùng 1 id xuất hiện nhiều chỗ -> GỘP (chỗ nào có trường nào thì lấy, không ghi đè giá trị đã có).
 * `stats` (tuỳ chọn) đếm số lần thấy mỗi loại trường - dùng cho `npm run inspect-page`.
 */
export function harvestVideos(root, into = new Map(), stats = null) {
  const seen = new Set();
  const walk = (node, depth) => {
    if (!isObj(node) || depth > 60 || seen.has(node)) return;
    seen.add(node);
    if (Array.isArray(node)) {
      for (const x of node) walk(x, depth + 1);
      return;
    }
    const id = videoIdOf(node);
    if (id) {
      const facts = factsOf(node);
      if (Object.keys(facts).length) {
        const cur = into.get(id) ?? { id };
        for (const [k, v] of Object.entries(facts)) if (cur[k] == null) cur[k] = v;
        into.set(id, cur);
        if (stats) for (const k of Object.keys(facts)) stats[k] = (stats[k] ?? 0) + 1;
      }
    }
    for (const v of Object.values(node)) if (isObj(v)) walk(v, depth + 1);
  };
  walk(root, 0);
  return into;
}

/** Gom từ nhiều chuỗi phản hồi / script JSON. */
export function harvestTexts(texts, into = new Map(), stats = null) {
  for (const t of texts) for (const obj of parseFbPayload(t)) harvestVideos(obj, into, stats);
  return into;
}

/** Chuỗi có khả năng chứa dữ liệu video (lọc nhanh trước khi parse JSON lớn). */
export const mayHaveVideoData = (text) =>
  typeof text === 'string' && [...FIELD_KEYS.time, ...FIELD_KEYS.views].some((k) => text.includes(`"${k}"`));
