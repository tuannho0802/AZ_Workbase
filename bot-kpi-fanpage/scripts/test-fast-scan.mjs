// Thử cách quét NHANH với trình duyệt THẬT trên 1 "Facebook giả" (không ra Internet): chặn mọi request tới
// facebook.com và trả nội dung giả lập đúng kiểu Facebook (JSON nhúng trong HTML + /api/graphql/ khi cuộn + trang reel).
//   CHROME_PATH=/duong/dan/chrome node scripts/test-fast-scan.mjs
// Không chạy trong `npm test` (cần Chrome). Kiểm: bóc dữ liệu từ HTML + phản hồi khi cuộn, cuộn thông minh dừng sớm,
// chỉ mở reel khi thiếu dữ liệu, kết quả clip đúng.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { scanPage, describeDiag } from '../src/facebook.mjs';

const H = 3600;
const now = Math.floor(Date.UTC(2026, 11, 1, 5, 0, 0) / 1000); // 12:00 01/12 VN
const vids = [
  // id, giờ đăng (giây), view, like, bl. 1-2: nhúng trong HTML; 3-6: chỉ có khi cuộn (graphql); 7: không có dữ liệu (phải mở reel).
  ['1000000000000001', now - 1 * H, 1200, 10, 2],
  ['1000000000000002', now - 2 * H, 3400, 30, 4],
  ['1000000000000003', now - 20 * H, 800, 5, 1],
  ['1000000000000007', null, null, null, null],
  ['1000000000000004', now - 50 * H, 90, 1, 0],
  ['1000000000000005', now - 60 * H, 70, 1, 0],
  ['1000000000000006', now - 70 * H, 60, 1, 0],
];
const reelTime7 = now - 3 * H;
const node = ([id, t, v, l, c]) => ({ node: { __typename: 'ReelCard', creation_time: t, video: { __typename: 'Video', id, play_count: v }, feedback: { reaction_count: { count: l }, total_comment_count: c } } });
const tile = (id) => `<div><div><a href="/reel/${id}/"><span>▶</span></a><span>${id.slice(-1)}K</span></div></div>`;
const reelsHtml = `<!doctype html><html><body><div role="navigation"><span>Page khác: 1,6K người theo dõi</span><a href="/profile.php?id=61500000000001&sk=followers">1,6K người theo dõi</a></div><div role="main"><div><h1>Page</h1><span><a href="/profile.php?id=61580000000000&sk=followers">383 người theo dõi</a></span></div></div><div id="grid">${vids.slice(0, 2).map(([id]) => tile(id)).join('')}</div>
<script type="application/json">${JSON.stringify({ require: [[{ __bbox: { result: { data: { edges: vids.slice(0, 2).map(node) } } } }]] })}</script>
<div style="height:3000px"></div>
<script>
let page = 0;
window.addEventListener('scroll', async () => {
  if (page >= 2) return; page++;
  const r = await fetch('/api/graphql/?p=' + page, { method: 'POST' });
  const t = await r.text();
  const ids = ${JSON.stringify(vids.slice(2).map(([id]) => id))}.slice((page - 1) * 3, page * 3);
  document.getElementById('grid').insertAdjacentHTML('beforeend', ids.map((id) => '<div><div><a href="/reel/' + id + '/">▶</a><span>1K</span></div></div>').join(''));
  document.body.insertAdjacentHTML('beforeend', '<div style="height:3000px"></div>');
});
</script></body></html>`;
const gql = (p) => 'for (;;);' + vids.slice(2).slice((p - 1) * 3, p * 3).filter((x) => x[1]).map((x) => JSON.stringify({ data: { node: node(x) } })).join('\n');
const reelHtml = (id) => `<html><body><script>var d={"video_id":"${id}","publish_time":${reelTime7}}</script><div aria-label="Thích, 7 cảm xúc"></div><div aria-label="Bình luận, 2 bình luận"></div></body></html>`;

const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const ctx = await browser.newContext();
const page = await ctx.newPage();
const opened = [];
await ctx.route('**/*', (route) => {
  const u = new URL(route.request().url());
  if (u.pathname.includes('/api/graphql/')) return route.fulfill({ contentType: 'application/json; charset=utf-8', body: gql(Number(u.searchParams.get('p'))) });
  const m = u.pathname.match(/^\/reel\/(\d+)/);
  if (m) {
    opened.push(m[1]);
    return route.fulfill({ contentType: 'text/html; charset=utf-8', body: reelHtml(m[1]) });
  }
  if (/sk=reels_tab|\/reels\//.test(u.href)) return route.fulfill({ contentType: 'text/html; charset=utf-8', body: reelsHtml });
  if (/sk=videos|\/videos/.test(u.href)) return route.fulfill({ contentType: 'text/html; charset=utf-8', body: '<html><body>Không có video</body></html>' });
  return route.fulfill({ status: 204, body: '' });
});

const t0 = Date.now();
const from = new Date((now - 48 * H) * 1000); // 2 ngày gần nhất
const to = new Date(now * 1000);
const { clips, followers, diag } = await scanPage(page, 'https://www.facebook.com/profile.php?id=61580000000000', from, to, { log: () => {}, blockMedia: false });
const secs = Math.round((Date.now() - t0) / 1000);
console.log(`Chẩn đoán: ${describeDiag(diag)} · ${secs}s`);
console.log(clips.map((c) => `${c.externalId} ${c.publishedAt} xem=${c.views} thích=${c.likes} bl=${c.comments}`).join('\n'));
const openedFast = [...opened];
if (process.argv.includes('--compare')) {
  opened.length = 0;
  const t1 = Date.now();
  const full = await scanPage(page, 'https://www.facebook.com/profile.php?id=61580000000000', from, to, { log: () => {}, blockMedia: false, mode: 'full' });
  console.log(`So sánh cách cũ (mở từng reel): ${describeDiag(full.diag)} · ${Math.round((Date.now() - t1) / 1000)}s`);
}
opened.length = 0;
opened.push(...openedFast);
await browser.close();

assert.equal(followers, 383);
assert.deepEqual(clips.map((c) => c.externalId).sort(), ['1000000000000001', '1000000000000002', '1000000000000003', '1000000000000007']);
const c1 = clips.find((c) => c.externalId === '1000000000000001');
assert.deepEqual([c1.views, c1.likes, c1.comments], [1200, 10, 2]);
const c7 = clips.find((c) => c.externalId === '1000000000000007');
assert.deepEqual([c7.publishedAt, c7.views, c7.likes, c7.comments], [new Date(reelTime7 * 1000).toISOString(), 1000, 7, 2]);
assert.deepEqual(opened, ['1000000000000007'], 'chỉ mở đúng reel thiếu dữ liệu');
assert.ok(diag.fromData >= 5 && diag.opened === 1, JSON.stringify(diag));
console.log('OK: cách quét nhanh đọc đúng dữ liệu HTML + /api/graphql/, chỉ mở 1 reel thiếu dữ liệu.');
