import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

process.env.AZ_BOT_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'bot-posts-'));
process.env.AZ_BOT_ENV_FILE = path.join(process.env.AZ_BOT_DATA, 'bot.env');
const { harvestPosts } = await import('./fb-data.mjs');
const { pageFeedUrl, postIdFromUrl, postUrl } = await import('./kpi-time.mjs');
const { describeDiag, scanPostsFeed } = await import('./facebook.mjs');
const { runScan } = await import('./run.mjs');

const story = (over = {}) => ({
  __typename: 'Story',
  post_id: '123456789012',
  wwwURL: 'https://www.facebook.com/abc/posts/pfbid02AbCdEfGhIjKlMnOpQ',
  message: { text: 'Bài viết thử' },
  meta: { story: { creation_time: 1796000000 } },
  feedback: { reaction_count: { count: 42 }, comment_rendering_instance: { comments: { total_count: 7 } }, share_count: { count: 3 } },
  ...over,
});

test('postIdFromUrl: nhận bài viết, bỏ reel / video / link bình luận không có id', () => {
  assert.equal(postIdFromUrl('https://www.facebook.com/abc/posts/pfbid02AbCdEfGhIjKlMnOp?x=1'), 'pfbid02AbCdEfGhIjKlMnOp');
  assert.equal(postIdFromUrl('https://www.facebook.com/abc/posts/123456789012'), '123456789012');
  assert.equal(postIdFromUrl('https://www.facebook.com/permalink.php?story_fbid=987654321&id=5'), '987654321');
  assert.equal(postIdFromUrl('https://www.facebook.com/reel/123456789/'), null);
  assert.equal(postIdFromUrl('https://www.facebook.com/abc/videos/123456789/'), null);
  assert.equal(pageFeedUrl('https://www.facebook.com/abc'), 'https://www.facebook.com/abc/');
  assert.equal(pageFeedUrl('https://www.facebook.com/profile.php?id=77'), 'https://www.facebook.com/profile.php?id=77');
  assert.equal(postUrl('https://www.facebook.com/abc', 'pfbid0X'), 'https://www.facebook.com/abc/posts/pfbid0X');
});

test('harvestPosts: id số + pfbid cùng 1 bài, đọc cảm xúc / bình luận / chia sẻ, KHÔNG có lượt xem, bỏ bài lồng', () => {
  const m = harvestPosts({ node: story({ play_count: 999, attached_story: { post_id: '999999999', feedback: { reaction_count: { count: 1000 } } } }) });
  const a = m.get('123456789012');
  assert.equal(a, m.get('pfbid02AbCdEfGhIjKlMnOpQ'));
  assert.deepEqual({ likes: a.likes, comments: a.comments, shares: a.shares, publishTime: a.publishTime, title: a.title }, { likes: 42, comments: 7, shares: 3, publishTime: 1796000000, title: 'Bài viết thử' });
  assert.equal(a.views, undefined);
  assert.equal(m.get('999999999')?.likes, 1000, 'bài lồng là object riêng, không làm lẫn số của bài ngoài');
});

test('harvestPosts: bài có video không tính (đã đọc ở tab Reels / Video)', () => {
  const m = harvestPosts({ node: story({ attachments: [{ media: { __typename: 'Video', id: '555555' } }] }) });
  assert.equal(m.size, 0);
});

// Page giả: dòng thời gian có 3 bài (1 trong khung, 1 mới hơn, 1 cũ hơn), 1 bài chỉ có link DOM (phải mở đọc).
function fakePage(hrefs) {
  return {
    goto: async () => {},
    url: () => 'https://www.facebook.com/abc/',
    mouse: { wheel: async () => {} },
    evaluate: async (fn) => {
      const src = String(fn);
      if (src.includes('[role="article"]')) return hrefs;
      return { loginForm: false, videoLinks: 1, title: '', text: '' }; // sessionStateOf
    },
  };
}
const collectorOf = (facts) => {
  const postMap = new Map();
  for (const f of facts) for (const i of f.ids) postMap.set(i, f);
  return { postMap, flush: async () => {}, readHydration: async () => {} };
};

test('scanPostsFeed: chỉ lấy bài trong khung giờ, views = 0, kind = post, đọc đủ cảm xúc/bình luận/chia sẻ', async () => {
  const from = new Date('2026-12-07T02:00:00Z');
  const to = new Date('2026-12-08T02:00:00Z');
  const t = (iso) => Math.floor(new Date(iso).getTime() / 1000);
  const facts = [
    { id: '111111111', ids: ['111111111', 'pfbid0INWINDOWxxxx'], publishTime: t('2026-12-07T05:00:00Z'), likes: 10, comments: 2, shares: 1, title: 'Trong khung' },
    { id: '222222222', ids: ['222222222', 'pfbid0NEWERxxxxxx'], publishTime: t('2026-12-08T05:00:00Z'), likes: 1, comments: 1, shares: 1 },
    { id: '333333333', ids: ['333333333', 'pfbid0OLDERxxxxxx'], publishTime: t('2026-12-01T05:00:00Z'), likes: 1, comments: 1, shares: 1 },
    { id: '444444444', ids: ['444444444', 'pfbid0OLDER2xxxxx'], publishTime: t('2026-12-01T04:00:00Z'), likes: 1, comments: 1, shares: 1 },
  ];
  const page = fakePage([
    'https://www.facebook.com/abc/posts/pfbid0INWINDOWxxxx?__cft__=1',
    'https://www.facebook.com/abc/posts/pfbid0NEWERxxxxxx',
    'https://www.facebook.com/abc/posts/pfbid0OLDERxxxxxx',
    'https://www.facebook.com/abc/posts/pfbid0OLDER2xxxxx',
  ]);
  const r = await scanPostsFeed(page, 'https://www.facebook.com/abc', from, to, { collector: collectorOf(facts), scrollRounds: 3, log: () => {}, openForEngagement: false });
  assert.equal(r.clips.length, 1);
  const c = r.clips[0];
  assert.equal(c.kind, 'post');
  assert.equal(c.externalId, '111111111');
  assert.equal(c.views, 0);
  assert.deepEqual([c.likes, c.comments, c.shares], [10, 2, 1]);
  assert.equal(c.title, 'Trong khung');
  assert.equal(c.url, 'https://www.facebook.com/abc/posts/pfbid0INWINDOWxxxx');
  assert.equal(r.stats.newer, 1);
  assert.equal(r.stats.inWindow, 1);
  assert.ok(r.stats.older >= 1);
});

test('describeDiag: có dòng bài viết; lỗi quét bài viết hiện rõ', () => {
  const base = { mode: 'fast', tabs: [{ tab: 'reels', listed: 2 }], opened: 0, fromData: 2, inWindow: 1, older: 1, newer: 0, noPublishTime: 0, readErrors: 0 };
  assert.match(describeDiag({ ...base, posts: { enabled: true, listed: 5, inWindow: 2, noTime: 0, readErrors: 0 } }), /bài viết: thấy 5, 2 trong khung giờ/);
  assert.match(describeDiag({ ...base, posts: { enabled: true, error: 'timeout' } }), /bài viết: lỗi \(timeout\)/);
  assert.doesNotMatch(describeDiag(base), /bài viết/);
});

const okCheck = { status: 'ok', detail: '', accountId: '1', at: '2026-12-07T00:00:00Z' };
const fakeBrowser = { openBrowser: async () => ({ page: {}, close: async () => {} }), checkSession: async () => okCheck, sessions: { recordCheck: () => {}, backupCandidates: () => [], promoteBackup: () => {} }, pageDelay: async () => {} };

for (const [name, postsDiag, expectMerge] of [
  ['quét bài viết OK -> replace như thường', { enabled: true, listed: 1, inWindow: 1 }, false],
  ['quét bài viết LỖI -> gửi mode merge để không xoá bài viết đã có', { enabled: true, error: 'timeout' }, true],
]) {
  test(`runScan: ${name}`, async () => {
    const sent = [];
    const api = {
      listPages: async () => [{ id: 1, name: 'A', url: 'https://www.facebook.com/a' }],
      ingest: async (payload) => (sent.push(payload), { isFinal: true, pages: [{ fanpageId: 1, clips: payload.pages[0].clips.length }] }),
    };
    const scanPage = async (_p, _u, from) => {
      const at = new Date(from.getTime() + 3600_000).toISOString();
      return {
        clips: [
          { externalId: '1', publishedAt: at, views: 5, likes: 1, comments: 1, shares: 0 },
          { kind: 'post', externalId: '2', publishedAt: at, views: 0, likes: 3, comments: 2, shares: 1 },
        ],
        followers: 10,
        diag: { tabs: [{ tab: 'reels', listed: 1 }], opened: 0, inWindow: 2, older: 1, newer: 0, noPublishTime: 0, readErrors: 0, posts: postsDiag },
      };
    };
    const logs = [];
    await runScan({ api, mode: 'date', date: '2026-11-29', runId: 'r1', log: (m) => logs.push(m), deps: { ...fakeBrowser, scanPage } });
    assert.equal(sent.length, 1);
    assert.equal(sent[0].mode, expectMerge ? 'merge' : undefined);
    assert.equal(sent[0].pages[0].clips.length, 2);
    assert.ok(logs.some((l) => /gồm 1 bài viết/.test(l)));
  });
}

test('api.ingest: không gửi trường kind lên backend (whitelist DTO)', async () => {
  const { createApi } = await import('./api.mjs');
  const bodies = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, opts) => {
    bodies.push(JSON.parse(opts.body));
    return { ok: true, status: 200, headers: new Map(), text: async () => '{}', json: async () => ({}) };
  };
  try {
    const api = createApi('http://x/api', 's');
    await api.ingest({ date: '2026-12-07', pages: [{ fanpageId: 1, clips: [{ kind: 'post', externalId: '2', publishedAt: 'x', views: 0, likes: 0, comments: 0 }] }] });
  } finally {
    globalThis.fetch = realFetch;
  }
  assert.equal(bodies.length, 1);
  assert.equal('kind' in bodies[0].pages[0].clips[0], false);
});
