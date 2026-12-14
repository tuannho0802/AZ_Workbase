import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

process.env.AZ_BOT_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'bot-posts-'));
process.env.AZ_BOT_ENV_FILE = path.join(process.env.AZ_BOT_DATA, 'bot.env');
const { harvestPosts } = await import('./fb-data.mjs');
const { pageFeedUrl, postIdFromUrl, postUrl, postRefFromUrl, cleanPhotoUrl } = await import('./kpi-time.mjs');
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

test('api.ingest (v1.1.2): gửi kind; backend bản cũ từ chối kind -> tự gửi lại bản không có kind', async () => {
  const { createApi } = await import('./api.mjs');
  const bodies = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, opts) => {
    const body = JSON.parse(opts.body);
    bodies.push(body);
    const hasKind = body.pages[0].clips.some((c) => 'kind' in c);
    if (hasKind && globalThis.__oldBackend) {
      const msg = JSON.stringify({ message: ['pages.0.clips.0.property kind should not exist'] });
      return { ok: false, status: 400, headers: new Map(), text: async () => msg, json: async () => JSON.parse(msg) };
    }
    return { ok: true, status: 200, headers: new Map(), text: async () => '{}', json: async () => ({}) };
  };
  const payload = { date: '2026-12-07', pages: [{ fanpageId: 1, clips: [{ kind: 'post', externalId: '2', publishedAt: 'x', views: 0, likes: 0, comments: 0 }] }] };
  try {
    const api = createApi('http://x/api', 's');
    await api.ingest(payload);
    assert.equal(bodies.length, 1);
    assert.equal(bodies[0].pages[0].clips[0].kind, 'post');
    bodies.length = 0;
    globalThis.__oldBackend = true;
    await api.ingest(payload);
  } finally {
    globalThis.fetch = realFetch;
    delete globalThis.__oldBackend;
  }
  assert.equal(bodies.length, 2);
  assert.equal('kind' in bodies[1].pages[0].clips[0], false);
});

test('postRefFromUrl: bài có ảnh (/photo/?fbid=, set=pcb.<id bài>), bài thường; bỏ reel / video', () => {
  assert.deepEqual(postRefFromUrl('https://www.facebook.com/abc/posts/pfbid02AbCdEfGhIjKlMnOp'), { id: 'pfbid02AbCdEfGhIjKlMnOp', ids: ['pfbid02AbCdEfGhIjKlMnOp'], photo: false });
  assert.deepEqual(postRefFromUrl('https://www.facebook.com/photo/?fbid=123456789012&set=pcb.987654321098'), { id: '123456789012', ids: ['123456789012', '987654321098'], photo: true });
  assert.deepEqual(postRefFromUrl('https://www.facebook.com/photo.php?fbid=123456789012&set=a.55'), { id: '123456789012', ids: ['123456789012'], photo: true });
  assert.equal(postRefFromUrl('https://www.facebook.com/reel/123456789/'), null);
  assert.equal(postRefFromUrl('https://www.facebook.com/abc/videos/123456789/'), null);
  assert.equal(postRefFromUrl('https://www.facebook.com/photo/?x=1'), null);
  assert.equal(cleanPhotoUrl('https://www.facebook.com/photo/?fbid=123456789012&set=pcb.9&__cft__[0]=abc&__tn__=R'), 'https://www.facebook.com/photo/?fbid=123456789012&set=pcb.9');
});

test('scanPostsFeed (v1.1.2): bài CÓ ẢNH (chỉ có link /photo/?fbid=) vẫn được quét, mở đúng link ảnh, url gửi lên là link ảnh', async () => {
  const from = new Date('2026-12-07T02:00:00Z');
  const to = new Date('2026-12-08T02:00:00Z');
  const t = (iso) => Math.floor(new Date(iso).getTime() / 1000);
  const facts = [{ id: '987654321098', ids: ['987654321098'], publishTime: t('2026-12-07T05:00:00Z'), likes: 12, comments: 2, shares: 0, title: 'Bài có ảnh' }];
  // Bài ảnh khớp dữ liệu trang qua id bài trong set=pcb.<id>; bài ảnh thứ 2 không có dữ liệu -> phải mở link ảnh.
  const page = fakePage([
    'https://www.facebook.com/photo/?fbid=123456789012&set=pcb.987654321098&__cft__[0]=zz',
    'https://www.facebook.com/photo/?fbid=555555555555&set=pcb.111111111111',
  ]);
  const gotos = [];
  page.goto = async (u) => gotos.push(u);
  const r = await scanPostsFeed(page, 'https://www.facebook.com/abc', from, to, { collector: collectorOf(facts), scrollRounds: 1, log: () => {}, openForEngagement: false }).catch((e) => ({ err: e }));
  assert.ok(!r.err, String(r.err?.message));
  assert.equal(r.stats.listed, 2);
  const c = r.clips.find((x) => x.title === 'Bài có ảnh');
  assert.ok(c, 'bài ảnh có dữ liệu trang được nhận');
  assert.equal(c.kind, 'post');
  assert.equal(c.views, 0);
  assert.deepEqual([c.likes, c.comments], [12, 2]);
  assert.equal(c.externalId, '987654321098');
  // Bài ảnh thứ 2 không có dữ liệu trang -> mở đúng link ảnh (không phải /posts/<id ảnh>).
  assert.ok(gotos.some((u) => u.includes('/photo/?fbid=555555555555')), 'mở link ảnh để đọc giờ đăng');
  assert.ok(!gotos.some((u) => u.includes('/posts/555555555555')));
});

test('scanPostsFeed (v1.1.2): rê chuột qua link giờ đăng chưa có href để Facebook điền link', async () => {
  const from = new Date('2026-12-07T02:00:00Z');
  const to = new Date('2026-12-08T02:00:00Z');
  const moves = [];
  let revealed = false;
  const page = {
    goto: async () => {},
    url: () => 'https://www.facebook.com/abc/',
    mouse: { wheel: async () => {}, move: async (x, y) => { moves.push([x, y]); revealed = true; } },
    evaluate: async (fn) => {
      const src = String(fn);
      if (src.includes('TIME')) return [{ x: 10, y: 20 }];
      if (src.includes('rank')) return revealed ? ['https://www.facebook.com/abc/posts/pfbid0HOVERxxxxxx'] : [];
      return { loginForm: false, videoLinks: 1, title: '', text: '' };
    },
  };
  const facts = [{ id: '777777777', ids: ['777777777', 'pfbid0HOVERxxxxxx'], publishTime: Math.floor(new Date('2026-12-07T05:00:00Z').getTime() / 1000), likes: 1, comments: 1, shares: 1 }];
  const r = await scanPostsFeed(page, 'https://www.facebook.com/abc', from, to, { collector: collectorOf(facts), scrollRounds: 1, log: () => {}, openForEngagement: false });
  assert.deepEqual(moves, [[10, 20]].concat(moves.slice(1)).slice(0, moves.length));
  assert.equal(r.clips.length, 1);
  assert.equal(r.clips[0].externalId, '777777777');
});

test('scanPostsFeed (v1.1.2): dòng thời gian 0 bài -> ghi lại bot thực sự thấy gì (stats.view) để chẩn đoán', async () => {
  const from = new Date('2026-12-07T02:00:00Z');
  const to = new Date('2026-12-08T02:00:00Z');
  const logs = [];
  const page = {
    goto: async () => {},
    url: () => 'https://www.facebook.com/abc/',
    mouse: { wheel: async () => {} },
    evaluate: async (fn) => {
      const src = String(fn);
      if (src.includes('[role="article"]') && src.includes('articleLinksNoHref')) return { url: 'https://www.facebook.com/abc/', title: 'Trang', text: 'Nội dung không khả dụng', articles: 0, reelLinks: 0, videoLinks: 0, postLinks: 0, photoLinks: 0, articleLinksNoHref: 0 };
      if (src.includes('[role="article"]')) return [];
      return { loginForm: false, videoLinks: 1, title: '', text: '' };
    },
  };
  const r = await scanPostsFeed(page, 'https://www.facebook.com/abc', from, to, { collector: collectorOf([]), scrollRounds: 1, log: (m) => logs.push(m), openForEngagement: false });
  assert.deepEqual(r.clips, []);
  assert.equal(r.stats.view.title, 'Trang');
  assert.ok(logs.some((l) => l.includes('Dòng thời gian 0 bài') && l.includes('Nội dung không khả dụng')));
});

// ===== v1.1.3: Page kiểu mới (profile.php?id=...) - bài không có role="article" =====
test('ownerIdsOf / harvestPosts (v1.1.3): ghi lại chủ bài, không lẫn chủ của bài lồng', async () => {
  const { ownerIdsOf } = await import('./fb-data.mjs');
  const node = story({ actors: [{ __typename: 'Page', id: '61596894373790' }], attached_story: { post_id: '999999999', actors: [{ id: '777777777' }] } });
  assert.deepEqual(ownerIdsOf(node), ['61596894373790']);
  const m = harvestPosts({ node });
  assert.deepEqual(m.get('123456789012').owners, ['61596894373790']);
});

test('postsFromData (v1.1.3): chỉ lấy bài có giờ đăng + đúng chủ Page, mới -> cũ', async () => {
  const { postsFromData } = await import('./facebook.mjs');
  const a = { id: '111111111', ids: ['111111111', 'pfbid0AAAAAAAAAAAA'], publishTime: 1796000100, owners: ['61596894373790'] };
  const b = { id: '222222222', ids: ['222222222'], publishTime: 1796000500 }; // không biết chủ -> giữ
  const c = { id: '333333333', ids: ['333333333'], publishTime: 1796000900, owners: ['55555555555'] }; // Page khác -> bỏ
  const d = { id: '444444444', ids: ['444444444'] }; // không giờ đăng -> bỏ
  const map = new Map([['111111111', a], ['pfbid0AAAAAAAAAAAA', a], ['222222222', b], ['333333333', c], ['444444444', d]]);
  const out = postsFromData(map, 'https://www.facebook.com/profile.php?id=61596894373790');
  assert.deepEqual(out.map((x) => x.key), ['222222222', '111111111']);
  assert.equal(out[1].href, 'https://www.facebook.com/permalink.php?story_fbid=pfbid0AAAAAAAAAAAA&id=61596894373790');
  // Page dạng slug: không biết id số -> không lọc theo chủ bài.
  assert.equal(postsFromData(map, 'https://www.facebook.com/abc').length, 3);
});

test('scanPostsFeed (v1.1.3): DOM không thấy bài (profile.php) -> dùng bài trong dữ liệu trang, đúng khung giờ, gửi kind=post', async () => {
  const from = new Date('2026-12-09T02:00:00Z');
  const to = new Date('2026-12-10T02:00:00Z');
  const t = (iso) => Math.floor(new Date(iso).getTime() / 1000);
  const mkFacts = (id, iso, extra = {}) => ({ id, ids: [id], publishTime: t(iso), likes: 5, comments: 3, shares: 4, owners: ['61596894373790'], ...extra });
  const facts = [mkFacts('111111111', '2026-12-09T09:30:00Z', { title: 'Anh chị ơi vàng hôm nay bao nhiêu một chỉ ạ ?' }), mkFacts('222222222', '2026-12-01T09:30:00Z'), { ...mkFacts('333333333', '2026-12-09T09:00:00Z'), owners: ['1'] }];
  const logs = [];
  const page = {
    goto: async () => {},
    url: () => 'https://www.facebook.com/profile.php?id=61596894373790',
    mouse: { wheel: async () => {} },
    evaluate: async (fn) => {
      const src = String(fn);
      if (src.includes('[role="article"]') && src.includes('articleLinksNoHref')) return { url: 'u', title: 'Facebook', text: 'Giá Vàng Trực Tuyến', articles: 0, reelLinks: 1, videoLinks: 0, postLinks: 0, photoLinks: 7, postPhotoLinks: 1, agoLinks: 1, articleLinksNoHref: 0 };
      if (src.includes('TIME')) return [];
      if (src.includes('[role="article"]')) return [];
      return { loginForm: false, videoLinks: 1, title: '', text: '' };
    },
  };
  const r = await scanPostsFeed(page, 'https://www.facebook.com/profile.php?id=61596894373790', from, to, { collector: collectorOf(facts), scrollRounds: 1, log: (m) => logs.push(m), openForEngagement: false });
  assert.equal(r.stats.listed, 2, 'bài của Page khác bị loại');
  assert.equal(r.clips.length, 1);
  assert.deepEqual([r.clips[0].kind, r.clips[0].externalId, r.clips[0].views, r.clips[0].likes, r.clips[0].comments, r.clips[0].shares], ['post', '111111111', 0, 5, 3, 4]);
  assert.equal(r.clips[0].url, 'https://www.facebook.com/permalink.php?story_fbid=111111111&id=61596894373790');
  assert.ok(logs.some((l) => l.includes('đọc 2 bài có giờ đăng từ dữ liệu trang')));
});
