// v1.1.5 - scanPage với trang Facebook GIẢ: ngắt mở reel khi lỗi liên tiếp, giới hạn thời gian / Page, bỏ tab Video.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { scanPage } from './facebook.mjs';

const VIDEOS = ['111111', '222222', '333333'];

/** `reelGoto(url)`: hành vi khi mở 1 reel (ném lỗi = mở lỗi). */
function fakeFb({ reelGoto = async () => {} } = {}) {
  const gotos = [];
  const page = {
    gotos,
    on: () => {},
    off: () => {},
    url: () => 'https://www.facebook.com/abc/reels/',
    mouse: { wheel: async () => {}, move: async () => {} },
    goto: async (url) => {
      if (url === 'about:blank') return;
      gotos.push(url);
      if (url.includes('/reel/')) await reelGoto(url);
    },
    evaluate: async (fn) => {
      const src = String(fn);
      if (src.includes('window.stop')) return undefined;
      if (src.includes('loginForm')) return { loginForm: false, videoLinks: 3, title: 'abc', text: '' };
      if (src.includes('byId')) return { videos: VIDEOS.map((id) => ({ id, url: `https://www.facebook.com/reel/${id}/`, title: 't', viewsText: '1K' })) };
      if (src.includes('folRe')) return { links: [], header: [] };
      if (src.includes('[role="complementary"]')) return { h1: 'Abc Page', title: '(20+) Facebook' };
      if (src.includes('seen')) return VIDEOS;
      if (src.includes('application/json')) return [];
      if (src.includes('articleLinksNoHref')) return null;
      return true;
    },
  };
  return page;
}
const from = new Date('2026-12-09T02:00:00Z');
const to = new Date('2026-12-10T02:00:00Z');
const opts = { log: () => {}, blockMedia: false, scanPosts: false, openForEngagement: false, scrollRounds: 1 };

test('mở reel lỗi 2 lần liền -> thôi mở các reel còn lại (không tốn thêm thời gian)', async () => {
  const page = fakeFb({ reelGoto: async () => { throw new Error('net::ERR_NAME_NOT_RESOLVED'); } });
  const { diag } = await scanPage(page, 'https://www.facebook.com/abc', from, to, { ...opts, skipVideoTab: true, budgetMs: 0 });
  assert.equal(page.gotos.filter((u) => u.includes('/reel/')).length, 2, 'chỉ mở 2 reel rồi ngắt');
  assert.equal(diag.openBreaker, true);
  assert.equal(diag.readErrors, 2);
  assert.ok(diag.opensSkipped >= 1);
});

test('bỏ tab Video theo lịch sử (chỉ khi tab Reels đọc được video) -> không mở tab Video, đánh dấu đọc thiếu', async () => {
  const page = fakeFb();
  const { diag } = await scanPage(page, 'https://www.facebook.com/abc', from, to, { ...opts, skipVideoTab: true, budgetMs: 0, maxOpenFails: 0 });
  assert.ok(!page.gotos.some((u) => u.endsWith('/videos')), 'không mở tab Video');
  assert.deepEqual(diag.tabs.map((t) => [t.tab, t.skipped ?? null]), [['reels', null], ['videos', 'auto']]);
  assert.equal(diag.fbName, 'Abc Page');
});

test('quá giới hạn thời gian / Page -> bỏ tab Video + bài viết, partial = true (gửi chế độ cập nhật)', async () => {
  const page = fakeFb();
  const { diag } = await scanPage(page, 'https://www.facebook.com/abc', from, to, { ...opts, scanPosts: true, budgetMs: 1, maxOpenFails: 0 });
  await new Promise((r) => setTimeout(r, 5));
  assert.ok(!page.gotos.some((u) => u.endsWith('/videos')));
  assert.equal(diag.tabs[1].skipped, 'budget');
  assert.equal(diag.budgetHit, true);
  assert.equal(diag.partial, true);
  assert.match(diag.posts.error, /quá giới hạn thời gian/);
});

test('không bỏ gì: đọc cả tab Reels lẫn tab Video', async () => {
  const page = fakeFb();
  const { diag } = await scanPage(page, 'https://www.facebook.com/abc', from, to, { ...opts, budgetMs: 0, maxOpenFails: 0 });
  assert.ok(page.gotos.some((u) => u.endsWith('/reels/')));
  assert.ok(page.gotos.some((u) => u.endsWith('/videos')));
  assert.equal(diag.partial, undefined);
});

test('v1.1.6: reel web đã có số chia sẻ (skipEngagement) -> không mở reel, vẫn lấy cảm xúc / bình luận trong danh sách', async () => {
  // Dữ liệu danh sách có giờ đăng + cảm xúc + bình luận nhưng thiếu chia sẻ (thường gặp) -> bản cũ mở từng reel.
  const page = fakeFb();
  const t = Math.floor(new Date('2026-12-09T05:00:00Z').getTime() / 1000);
  const json = JSON.stringify({ data: VIDEOS.map((id) => ({ video: { id, publish_time: t, play_count: 100, feedback: { reaction_count: { count: 5 }, total_comment_count: 2 } } })) });
  const ev = page.evaluate;
  page.evaluate = async (fn, arg) => (String(fn).includes('application/json') ? [json] : ev(fn, arg));
  const asked = [];
  const { clips, diag } = await scanPage(page, 'https://www.facebook.com/abc', from, to, {
    ...opts, openForEngagement: true, skipVideoTab: true, budgetMs: 0,
    skipEngagement: (id) => (asked.push(id), id !== '333333'),
  });
  const opened = page.gotos.filter((u) => u.includes('/reel/'));
  assert.deepEqual(opened, ['https://www.facebook.com/reel/333333/'], 'chỉ mở reel web chưa có số chia sẻ');
  assert.equal(diag.openSkippedKnown, 2);
  assert.ok(clips.length >= 2);
  assert.ok(clips.every((c) => c.likes === 5 || c.externalId === '333333'));
  assert.ok(!('shares' in clips.find((c) => c.externalId === '111111')), 'không gửi shares -> web giữ số cũ');
});

test('v1.1.7: trang "You\'re Temporarily Blocked" -> ThrottledError (không đọc / không gửi số 0)', async () => {
  const { ThrottledError } = await import('./facebook.mjs');
  const page = fakeFb();
  const ev = page.evaluate;
  page.evaluate = async (fn, arg) => (String(fn).includes('slice(0, 1500)') ? "Facebook\nYou’re Temporarily Blocked\nIt looks like you were misusing this feature by going too fast." : ev(fn, arg));
  await assert.rejects(scanPage(page, 'https://www.facebook.com/abc', from, to, { ...opts, budgetMs: 0 }), (e) => e instanceof ThrottledError && e.kind === 'throttled');
  const vi = fakeFb();
  const ev2 = vi.evaluate;
  vi.evaluate = async (fn, arg) => (String(fn).includes('slice(0, 1500)') ? 'Bạn tạm thời bị chặn\nCó vẻ như bạn đã dùng tính năng này quá nhanh.' : ev2(fn, arg));
  await assert.rejects(scanPage(vi, 'https://www.facebook.com/abc', from, to, { ...opts, budgetMs: 0 }), ThrottledError);
});

test('v1.1.8: chẩn đoán ghi thời gian từng bước (Reels / Video / bài viết / mở reel)', async () => {
  const { describeDiag } = await import('./facebook.mjs');
  const page = fakeFb({ reelGoto: async () => { await new Promise((r) => setTimeout(r, 5)); } });
  const { diag } = await scanPage(page, 'https://www.facebook.com/abc', from, to, { ...opts, budgetMs: 0, maxOpenFails: 5 });
  assert.equal(typeof diag.steps.reels, 'number');
  assert.equal(typeof diag.steps.videos, 'number');
  assert.ok(diag.steps.opens >= 1, 'đếm số lần mở reel');
  const t = describeDiag({ ...diag, steps: { reels: 12_400, videos: 8_000, posts: 21_000, opens: 4, openMs: 61_000 } });
  assert.match(t, /\(Reels 12s, Video 8s, bài viết 21s, mở 4 reel 61s\)/);
});

test('v1.1.8: tab Reels gặp "Target page, context or browser has been closed" -> ném BrowserClosedError (không ghi "Page lỗi")', async () => {
  const { BrowserClosedError } = await import('./facebook.mjs');
  const page = fakeFb();
  page.goto = async () => {
    throw new Error('page.goto: Target page, context or browser has been closed');
  };
  await assert.rejects(scanPage(page, 'https://www.facebook.com/abc', from, to, { ...opts, budgetMs: 0 }), (e) => e instanceof BrowserClosedError && e.kind === 'browser_closed');
});

test('v1.1.8: reel KHÔNG xếp mới -> cũ: video cũ có sẵn giờ đăng không làm dừng sớm, vẫn thấy reel mới phía sau', async () => {
  const page = fakeFb();
  const older = Math.floor(new Date('2026-12-05T05:00:00Z').getTime() / 1000);
  const inWin = Math.floor(new Date('2026-12-09T05:00:00Z').getTime() / 1000);
  const times = { 111111: older, 222222: older, 333333: inWin }; // 2 video cũ đứng TRƯỚC reel mới
  const json = JSON.stringify({ data: VIDEOS.map((id) => ({ video: { id, publish_time: times[id], play_count: 10, feedback: { reaction_count: { count: 1 }, total_comment_count: 0 } } })) });
  const ev = page.evaluate;
  page.evaluate = async (fn, arg) => (String(fn).includes('application/json') ? [json] : ev(fn, arg));
  const { clips, diag } = await scanPage(page, 'https://www.facebook.com/abc', from, to, { ...opts, budgetMs: 0, skipVideoTab: true, stopAfterOlder: 2 });
  assert.deepEqual(clips.map((c) => c.externalId), ['333333']);
  assert.equal(diag.older, 2);
});

test('v1.1.9: skipPosts -> không mở dòng thời gian, đánh dấu bỏ qua + gửi cập nhật', async () => {
  const page = fakeFb();
  const { diag } = await scanPage(page, 'https://www.facebook.com/abc', from, to, { ...opts, scanPosts: true, skipPosts: true, budgetMs: 0, maxOpenFails: 0 });
  assert.equal(diag.posts.skipped, 'auto');
  assert.equal(diag.partial, true);
  assert.ok(!page.gotos.some((u) => /\/abc\/?$/.test(u)), 'không mở dòng thời gian');
});

test('v1.1.9: mở reel lấy thêm số (đã có giờ đăng) quá hạn -> KHÔNG thử lại, dùng số trong danh sách', async () => {
  const page = fakeFb({ reelGoto: async () => { throw new Error('page.goto: Timeout 25000ms exceeded.'); } });
  const t = Math.floor(new Date('2026-12-09T05:00:00Z').getTime() / 1000);
  const json = JSON.stringify({ data: VIDEOS.map((id) => ({ video: { id, publish_time: t, play_count: 100, feedback: { reaction_count: { count: 5 }, total_comment_count: 2 } } })) });
  const ev = page.evaluate;
  page.evaluate = async (fn, arg) => (String(fn).includes('application/json') ? [json] : ev(fn, arg));
  const { clips } = await scanPage(page, 'https://www.facebook.com/abc', from, to, { ...opts, openForEngagement: true, skipVideoTab: true, budgetMs: 0, maxOpenFails: 5 });
  const reelOpens = page.gotos.filter((u) => u.includes('/reel/'));
  assert.equal(reelOpens.length, 3, 'mỗi reel mở đúng 1 lần (bản cũ: 2 lần)');
  assert.equal(clips.length, 3);
  assert.ok(clips.every((c) => c.likes === 5 && c.comments === 2), 'dùng số trong danh sách');
});

test('v1.1.9: trình duyệt chết lúc quét BÀI VIẾT -> BrowserClosedError (v1.1.8 ghi nhầm thành lỗi bài viết)', async () => {
  const { BrowserClosedError } = await import('./facebook.mjs');
  const page = fakeFb();
  const go = page.goto;
  page.goto = async (url) => {
    if (/\/abc\/?$/.test(url)) throw new Error('page.goto: Target page, context or browser has been closed');
    return go(url);
  };
  await assert.rejects(scanPage(page, 'https://www.facebook.com/abc', from, to, { ...opts, scanPosts: true, skipVideoTab: true, budgetMs: 0, maxOpenFails: 0 }), BrowserClosedError);
});
