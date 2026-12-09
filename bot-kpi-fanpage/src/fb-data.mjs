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
import { parseCount, postIdFromUrl } from './kpi-time.mjs';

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
  /** Lượt chia sẻ: số, object có `count`, hoặc chữ làm tròn ("1,2K"). */
  shares: ['share_count', 'reshare_count', 'shares_count', 'i18n_share_count', 'share_count_reduced'],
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
    for (const k of ['i18n_reaction_count', 'i18n_share_count', 'i18n_count', 'count_reduced']) {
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
function factsOf(o, maxDepth = 2) {
  const f = {};
  const scan = (node, depth) => {
    if (!isObj(node) || depth > maxDepth) return;
    for (const k of FIELD_KEYS.time) if (f.publishTime == null && k in node) f.publishTime = unixSec(node[k]);
    for (const k of FIELD_KEYS.views) if (f.views == null && k in node) f.views = countOf(node[k]);
    for (const k of FIELD_KEYS.viewsText) if (f.viewsText == null && typeof node[k] === 'string') f.viewsText = node[k];
    for (const k of FIELD_KEYS.likes) if (f.likes == null && k in node) f.likes = countOf(node[k]);
    for (const k of FIELD_KEYS.comments) if (f.comments == null && k in node) f.comments = countOf(node[k]);
    for (const k of FIELD_KEYS.shares)
      if (f.shares == null && k in node) f.shares = typeof node[k] === 'string' && !/^\d+$/.test(node[k]) ? parseCount(node[k]) : countOf(node[k]);
    for (const k of FIELD_KEYS.title) if (f.title == null && k in node) f.title = textOf(node[k]);
    for (const [k, v] of Object.entries(node)) {
      if (!isObj(v) || Array.isArray(v)) continue;
      // Không đi sâu vào node video KHÁC (tránh lấy nhầm số liệu của video bên cạnh).
      const otherId = v.id ?? v.video_id;
      if (depth > 0 && otherId && NUM_ID.test(String(otherId)) && k !== 'video') continue;
      // Bài viết (maxDepth lớn): không đi vào story / bài khác lồng bên trong (bài được chia sẻ lại...).
      if (depth > 0 && maxDepth > 2 && NUM_ID.test(String(v.post_id ?? ''))) continue;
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
 * Duyệt cây JSON, gom số liệu theo id video vào `into` (Map id -> {publishTime, views, viewsText, likes, comments, shares, title}).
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

/**
 * Trang /reel/<id>/: số cảm xúc / bình luận / chia sẻ thường nằm trong object `feedback` ở XA node video (không lọt vào
 * 1-2 tầng của `factsOf`). Đọc thẳng chuỗi script: với mỗi loại số, lấy giá trị nằm GẦN chỗ xuất hiện id video nhất
 * (trang reel có thể kèm reel gợi ý khác -> không lấy số đầu tiên gặp). Chuỗi JSON bị escape (\\") cũng đọc được.
 * Trả { likes, comments, shares, publishTime } (thiếu = null).
 */
export const ENGAGEMENT_PATTERNS = {
  likes: [/"reaction_count":\{"count":(\d+)/g, /"unified_reactors":\{"count":(\d+)/g, /"reactors":\{"count":(\d+)/g, /"i18n_reaction_count":"([^"]+)"/g],
  comments: [/"total_comment_count":(\d+)/g, /"comments":\{"total_count":(\d+)/g, /"comment_count":\{"total_count":(\d+)/g, /"i18n_comment_count":"([^"]+)"/g],
  shares: [/"share_count":\{"count":(\d+)/g, /"reshare_count":(\d+)/g, /"share_count":(\d+)/g, /"i18n_share_count":"([^"]+)"/g, /"share_count_reduced":"([^"]+)"/g],
  publishTime: [/"publish_time":(\d{10})/g, /"creation_time":(\d{10})/g],
};

export function nearestEngagement(text, vid) {
  const out = { likes: null, comments: null, shares: null, publishTime: null };
  if (!text || !vid) return out;
  const src = String(text).replace(/\\+"/g, '"');
  const idPos = [];
  for (let i = src.indexOf(vid); i >= 0; i = src.indexOf(vid, i + vid.length)) idPos.push(i);
  if (!idPos.length) return out;
  const dist = (at) => {
    // Tìm nhị phân vị trí id gần nhất (script trang reel có thể dài vài MB).
    let lo = 0;
    let hi = idPos.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (idPos[mid] < at) lo = mid + 1;
      else hi = mid;
    }
    return Math.min(Math.abs(idPos[lo] - at), lo > 0 ? Math.abs(idPos[lo - 1] - at) : Infinity);
  };
  for (const [key, patterns] of Object.entries(ENGAGEMENT_PATTERNS)) {
    let best = null;
    for (const re of patterns) {
      for (const m of src.matchAll(re)) {
        const raw = m[1];
        const v = /^\d+$/.test(raw) ? Number(raw) : parseCount(raw);
        if (v == null) continue;
        const d = dist(m.index);
        if (!best || d < best.d) best = { v, d };
      }
    }
    if (best) out[key] = best.v;
  }
  return out;
}

// ===== BÀI VIẾT (Post) - v1.1.1 =====
// Bài viết KHÔNG có lượt xem: chỉ có cảm xúc (reaction), bình luận, chia sẻ + giờ đăng. Dữ liệu nằm trong node "story"
// của dòng thời gian Page (`post_id`, `creation_time`, `feedback` {reaction_count, comment_count, share_count}...),
// sâu hơn node video nên đọc rộng hơn (POST_FACT_DEPTH tầng).
const POST_FACT_DEPTH = 6;
const POST_ID_RE = /^\d{6,}$/;

/** Có video / reel gắn trong bài không (bài video đã đọc ở tab Reels / Video -> không tính lại thành bài viết). */
function hasVideo(node, depth = 0, seen = new Set()) {
  if (!isObj(node) || depth > POST_FACT_DEPTH || seen.has(node)) return false;
  seen.add(node);
  if (!Array.isArray(node)) {
    if (node.__typename === 'Video' || node.__typename === 'ShortFormVideo' || node.__isVideo || 'playable_url' in node || 'playable_duration_in_ms' in node) return true;
  }
  for (const v of Object.values(node)) if (isObj(v) && hasVideo(v, depth + 1, seen)) return true;
  return false;
}

/** v1.1.3: id chủ bài (actors / owner / author / page ...) nằm trong node 1-6 tầng, không đi vào bài lồng. Dùng loại bài của Page khác. */
const OWNER_KEYS = ['actors', 'actor', 'owner', 'author', 'page', 'profile'];
export function ownerIdsOf(o, maxDepth = POST_FACT_DEPTH) {
  const out = new Set();
  const scan = (node, depth) => {
    if (!isObj(node) || depth > maxDepth) return;
    for (const k of OWNER_KEYS) {
      for (const x of [].concat(node[k] ?? [])) if (isObj(x) && POST_ID_RE.test(String(x.id ?? ''))) out.add(String(x.id));
    }
    for (const v of Object.values(node)) {
      for (const c of Array.isArray(v) ? v : [v]) {
        if (!isObj(c) || Array.isArray(c)) continue;
        if (POST_ID_RE.test(String(c.post_id ?? ''))) continue; // bài lồng (node con có post_id riêng)
        scan(c, depth + 1);
      }
    }
  };
  scan(o, 0);
  return [...out];
}

/** Link bài viết nằm trong node (url / wwwURL / permalink) -> id kiểu pfbid hoặc số. */
function postUrlIdOf(o) {
  for (const k of ['wwwURL', 'url', 'permalink_url', 'story_url']) if (typeof o[k] === 'string') {
    const id = postIdFromUrl(o[k]);
    if (id) return id;
  }
  return null;
}

/**
 * Duyệt cây JSON, gom số liệu BÀI VIẾT vào `into` (Map id -> facts). Mỗi bài có thể có 2 id (số `post_id` và pfbid trong link)
 * -> cả 2 id trỏ về CÙNG 1 object (`facts.ids` liệt kê). Bỏ bài có video (đã đọc ở tab Reels / Video).
 */
export function harvestPosts(root, into = new Map(), stats = null) {
  const seen = new Set();
  const walk = (node, depth) => {
    if (!isObj(node) || depth > 60 || seen.has(node)) return;
    seen.add(node);
    if (Array.isArray(node)) {
      for (const x of node) walk(x, depth + 1);
      return;
    }
    const numeric = typeof node.post_id === 'string' && POST_ID_RE.test(node.post_id) ? node.post_id : null;
    const fromUrl = postUrlIdOf(node);
    const ids = [...new Set([numeric, fromUrl].filter(Boolean))];
    if (ids.length) {
      const facts = factsOf(node, POST_FACT_DEPTH);
      delete facts.views;
      delete facts.viewsText;
      const video = hasVideo(node);
      if (!video && Object.keys(facts).length) {
        const cur = ids.map((i) => into.get(i)).find(Boolean) ?? { id: ids[0], ids: [] };
        for (const [k, v] of Object.entries(facts)) if (cur[k] == null) cur[k] = v;
        const owners = ownerIdsOf(node);
        if (owners.length) cur.owners = [...new Set([...(cur.owners ?? []), ...owners])];
        for (const i of ids) {
          if (!cur.ids.includes(i)) cur.ids.push(i);
          into.set(i, cur);
        }
        if (stats) for (const k of Object.keys(facts)) stats['post_' + k] = (stats['post_' + k] ?? 0) + 1;
      }
    }
    for (const v of Object.values(node)) if (isObj(v)) walk(v, depth + 1);
  };
  walk(root, 0);
  return into;
}

export function harvestPostTexts(texts, into = new Map(), stats = null) {
  for (const t of texts) for (const obj of parseFbPayload(t)) harvestPosts(obj, into, stats);
  return into;
}

/** Chuỗi có khả năng chứa dữ liệu bài viết. */
export const mayHavePostData = (text) => typeof text === 'string' && (text.includes('"post_id"') || text.includes('/posts/'));
