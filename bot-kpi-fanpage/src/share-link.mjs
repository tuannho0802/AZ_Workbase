// v1.2.0 - LINK CHIA SẺ của Facebook (vd https://www.facebook.com/share/14vxauHXcuS/?mibextid=wwXIfr, https://fb.me/xxx).
// Link này KHÔNG chứa tên / id Page: ghép tab kiểu `/share/14vxauHXcuS/reels/` ra trang lỗi -> bot đọc sai / 0 clip.
// Cách xử lý: mở link bằng trình duyệt của bot (đã đăng nhập), để Facebook tự chuyển hướng tới Page thật, lấy link gốc của
// Page (profile.php?id=X, /people/<tên>/<id>/ hoặc /<slug>), quét bằng link đó và báo web sửa lại link trong module Fanpage.

const FB_HOST_RE = /^(?:www\.|m\.|mobile\.|mbasic\.|web\.)?(?:facebook\.com|fb\.com)$/i;

/** Đoạn đầu đường dẫn KHÔNG phải tên Page (trang hệ thống / bài / video / nhóm...). */
const RESERVED = new Set([
  'share',
  'sharer',
  'sharer.php',
  'login',
  'login.php',
  'checkpoint',
  'reel',
  'reels',
  'watch',
  'video',
  'videos',
  'photo',
  'photo.php',
  'photos',
  'story.php',
  'permalink.php',
  'groups',
  'events',
  'hashtag',
  'search',
  'marketplace',
  'gaming',
  'home.php',
  'help',
  'policies',
  'privacy',
  'settings',
  'notifications',
  'messages',
  'bookmarks',
  'friends',
  'stories',
  'l.php',
  'dialog',
  'plugins',
  'ads',
  'business',
  'pages',
]);

const safeUrl = (raw) => {
  try {
    return new URL(String(raw ?? '').trim());
  } catch {
    return null;
  }
};

/**
 * Link chia sẻ / rút gọn của Facebook (không dùng trực tiếp để ghép tab được):
 *  - facebook.com/share/<mã>/, /share/p/<mã>/ (bài), /share/r/<mã>/ (reel), /share/v/<mã>/ (video)
 *  - fb.me/<mã>
 */
export function isShareLink(raw) {
  const u = safeUrl(raw);
  if (!u) return false;
  const host = u.hostname.toLowerCase();
  if (host === 'fb.me' || host === 'www.fb.me') return true;
  return FB_HOST_RE.test(host) && /^\/share(?:\/|$)/i.test(u.pathname);
}

/**
 * Link chuyển hướng tới (sau khi mở link chia sẻ) -> link GỐC của Page để bot ghép tab, hoặc null nếu không suy ra được Page
 * (vẫn là link chia sẻ, trang đăng nhập / xác minh, link reel / video không có tên Page...).
 * Kết quả: https://www.facebook.com/profile.php?id=<id> | https://www.facebook.com/people/<tên>/<id>/ | https://www.facebook.com/<slug>
 */
export function canonicalPageUrl(raw) {
  const u = safeUrl(raw);
  if (!u || !FB_HOST_RE.test(u.hostname)) return null;
  const segs = u.pathname.split('/').filter(Boolean);
  const first = (segs[0] ?? '').toLowerCase();
  const idParam = u.searchParams.get('id');
  if (first === 'profile.php') return /^\d{5,}$/.test(idParam ?? '') ? `https://www.facebook.com/profile.php?id=${idParam}` : null;
  // Bài viết dạng permalink.php?story_fbid=..&id=<id Page> / story.php?...&id=<id Page>
  if ((first === 'permalink.php' || first === 'story.php') && /^\d{5,}$/.test(idParam ?? '')) return `https://www.facebook.com/profile.php?id=${idParam}`;
  if (first === 'people' && segs[1] && /^\d{5,}$/.test(segs[2] ?? '')) return `https://www.facebook.com/people/${segs[1]}/${segs[2]}/`;
  // /pg/<slug>/... (link Page kiểu cũ)
  if (first === 'pg' && segs[1]) return `https://www.facebook.com/${segs[1]}`;
  if (!first || RESERVED.has(first) || first.endsWith('.php')) return null;
  // /<slug>, /<slug>/posts/<id>, /<slug>/videos/..., /<slug>/reels/ -> Page = <slug>
  if (!/^[\w.\-]{2,}$/u.test(segs[0])) return null;
  return `https://www.facebook.com/${segs[0]}`;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * Mở link chia sẻ và chờ Facebook chuyển hướng tới Page thật (có khi chuyển bằng JS sau khi tải xong). Thử thêm
 * <link rel="canonical"> / og:url khi địa chỉ trang chưa đổi. Trả { url, via } hoặc ném lỗi dễ hiểu.
 */
export async function resolveShareLink(page, shareUrl, { timeoutMs = 20000, pollMs = 500 } = {}) {
  // v1.1.5: chỉ cần Facebook trả lời (chuyển hướng) - không chờ trang tải xong; quá hạn vẫn đọc địa chỉ hiện tại.
  await page.goto(shareUrl, { waitUntil: 'commit', timeout: 30000 }).catch((e) => {
    if (!/Timeout \d+ms exceeded/i.test(String(e?.message))) throw e;
  });
  const until = Date.now() + timeoutMs;
  let last = page.url();
  for (;;) {
    last = page.url();
    if (/\/login|\/checkpoint\//i.test(last)) throw new Error(`Mở link chia sẻ thì Facebook chuyển tới trang đăng nhập / xác minh (${last.slice(0, 120)})`);
    const fromUrl = !isShareLink(last) ? canonicalPageUrl(last) : null;
    if (fromUrl) return { url: fromUrl, via: 'redirect', finalUrl: last };
    if (Date.now() >= until) break;
    await sleep(pollMs);
  }
  // Địa chỉ không đổi: đọc link gốc khai báo trong trang.
  const meta = await page
    .evaluate(() => [document.querySelector('link[rel="canonical"]')?.href, document.querySelector('meta[property="og:url"]')?.content].filter(Boolean))
    .catch(() => []);
  for (const m of meta) {
    const c = !isShareLink(m) ? canonicalPageUrl(m) : null;
    if (c) return { url: c, via: 'meta', finalUrl: last };
  }
  throw new Error(`Link chia sẻ không mở ra Page nào (trang dừng ở ${String(last).slice(0, 120)}). Mở link trên trình duyệt, copy link Page thật rồi sửa trong module Fanpage.`);
}

/**
 * Link dùng để quét 1 Page: link thường -> giữ nguyên; link chia sẻ -> mở ra link Page thật (nhớ trong `cache` để lượt sau
 * khỏi mở lại), báo web sửa link trong module Fanpage (`api.fixPageUrl`, lỗi / backend cũ thì chỉ ghi nhật ký).
 * Trả { url, fixed: { from, to, saved } | null }.
 */
export async function pageUrlForScan(browserPage, p, { api, log = console.log, cache = null, dryRun = false, resolve = resolveShareLink } = {}) {
  if (!isShareLink(p.url)) return { url: p.url, fixed: null };
  let to = cache?.get?.(p.url) ?? null;
  if (!to) {
    log(`  "${p.name}": link là link CHIA SẺ (${p.url}) -> mở để lấy link Page thật...`);
    to = (await resolve(browserPage, p.url)).url;
    cache?.set?.(p.url, to);
  }
  log(`  -> Link Page thật: ${to}`);
  let saved = false;
  if (!dryRun && api?.fixPageUrl) {
    try {
      const r = await api.fixPageUrl({ fanpageId: p.id, from: p.url, url: to });
      saved = !!r?.updated;
      log(
        saved
          ? '  => Đã sửa link Page trong module Fanpage.'
          : `  ! Web chưa sửa link Page (${r?.reason === 'duplicate' ? `trùng link với Page "${r?.duplicateOf?.name ?? r?.duplicateOf?.id}"` : r?.reason === 'changed' ? 'link trên web đã được sửa khác' : r?.reason ?? 'không rõ'}) - vẫn quét bằng link thật.`,
      );
    } catch (e) {
      log(`  ! Không báo được web sửa link Page: ${String(e.message).split('\n')[0]} - vẫn quét bằng link thật.`);
    }
  }
  return { url: to, fixed: { from: p.url, to, saved } };
}
