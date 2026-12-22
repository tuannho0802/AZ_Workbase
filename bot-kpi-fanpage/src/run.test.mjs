import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

// Dữ liệu (state.json) ra thư mục tạm - phải đặt TRƯỚC khi nạp module bot.
process.env.AZ_BOT_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'bot-run-'));
process.env.AZ_BOT_ENV_FILE = path.join(process.env.AZ_BOT_DATA, 'bot.env');
const { planDates, runScan, zeroClipHint } = await import('./run.mjs');
const { addDays, kpiDateOf, kpiWindow } = await import('./kpi-time.mjs');
const { readState } = await import('./common.mjs');
const { describeDiag } = await import('./facebook.mjs');

const diag = (over = {}) => ({ tabs: [{ tab: 'reels', listed: 4 }, { tab: 'videos', listed: 0 }], opened: 4, inWindow: 1, older: 3, newer: 0, noPublishTime: 0, readErrors: 0, ...over });
const okCheck = { status: 'ok', detail: '', accountId: '1000123', at: '2026-12-07T00:00:00Z' };
const noSessions = { recordCheck: () => {}, backupCandidates: () => [], promoteBackup: () => {} };
const fakeBrowser = { openBrowser: async () => ({ page: {}, close: async () => {} }), checkSession: async () => okCheck, sessions: noSessions, pageDelay: async () => {} };

test('gửi số liệu NGAY sau từng Page (bài đăng hiện trong lúc quét), có chẩn đoán', async () => {
  const events = [];
  const pages = [
    { id: 1, name: 'A', url: 'https://www.facebook.com/a' },
    { id: 2, name: 'B', url: 'https://www.facebook.com/b' },
  ];
  const api = {
    listPages: async () => pages,
    ingest: async (payload) => {
      events.push(`ingest ${payload.pages[0].fanpageId} ${payload.date} run=${payload.runId}`);
      return { isFinal: true, pages: [{ fanpageId: payload.pages[0].fanpageId, clips: payload.pages[0].clips.length, sync: { postsCreated: payload.pages[0].clips.length, postsUpdated: 0, postsSkipped: 0 } }] };
    },
  };
  const scanPage = async (_page, url, from) => {
    events.push(`scan ${url.slice(-1)}`);
    const at = new Date(from.getTime() + 3600_000).toISOString();
    return { clips: url.endsWith('a') ? [{ externalId: '111', publishedAt: at, views: 10, likes: 0, comments: 0 }] : [], followers: 50, diag: url.endsWith('a') ? diag() : diag({ inWindow: 0 }) };
  };
  const logs = [];
  const r = await runScan({ api, mode: 'date', date: '2026-11-29', runId: 'r1', log: (m) => logs.push(m), deps: { ...fakeBrowser, scanPage } });
  assert.deepEqual(events, ['scan a', 'ingest 1 2026-11-29 run=r1', 'scan b', 'ingest 2 2026-11-29 run=r1']);
  assert.equal(r.status, 'success');
  assert.match(r.message, /2\/2 Page OK, 1 bài đăng mới/);
  assert.equal(r.pages[0].diag, describeDiag(diag()));
  assert.ok(logs.some((l) => /0 clip: các video mới nhất đều đăng TRƯỚC khung giờ/.test(l)), 'Page 0 clip phải có giải thích');
});

test('Page quét được nhưng gửi lỗi -> Page đó lỗi, Page khác vẫn gửi; catchup không dời mốc', async () => {
  const pages = [
    { id: 1, name: 'A', url: 'https://www.facebook.com/a' },
    { id: 2, name: 'B', url: 'https://www.facebook.com/b' },
  ];
  const sentIds = [];
  const api = {
    listPages: async () => pages,
    ingest: async (payload) => {
      if (payload.pages[0].fanpageId === 1) throw new Error('POST /fanpage-kpi-bot/ingest lỗi 500');
      sentIds.push(payload.pages[0].fanpageId);
      return { isFinal: true, pages: [{ fanpageId: 2, clips: 0 }] };
    },
  };
  const scanPage = async () => ({ clips: [], followers: null, diag: diag({ inWindow: 0 }) });
  const before = readState().lastSentFinal;
  const r = await runScan({ api, mode: 'catchup', log: () => {}, deps: { ...fakeBrowser, scanPage } });
  assert.deepEqual(sentIds, [2]);
  assert.deepEqual(r.pagesFailed, ['A']);
  assert.match(r.pages[0].error, /gửi số liệu lỗi/);
  assert.equal(readState().lastSentFinal, before);
});

test('gợi ý khi 0 clip', () => {
  assert.match(zeroClipHint(diag({ tabs: [{ tab: 'reels', listed: 0 }, { tab: 'videos', listed: 0 }] })), /không thấy video nào/);
  assert.match(zeroClipHint(diag({ older: 0, newer: 0, noPublishTime: 4 })), /không đọc được giờ đăng/);
});

test('quét bù số liệu 1 ngày: mở thẳng từng reel, clip trong khung -> ingest merge, bài ngoài khung -> post-metrics', async () => {
  const date = '2026-11-29';
  const { start } = kpiWindow(date);
  const inWin = Math.floor(start.getTime() / 1000) + 3600;
  const outWin = Math.floor(start.getTime() / 1000) - 3600;
  const calls = [];
  const api = {
    backfillTargets: async (d) => {
      calls.push(`targets ${d}`);
      return {
        date: d,
        missing: 2,
        pages: [
          {
            fanpageId: 1,
            name: 'A',
            url: 'https://www.facebook.com/a',
            items: [
              { externalId: '111111', url: 'https://www.facebook.com/reel/111111/', publishedAt: new Date(inWin * 1000).toISOString(), views: 900, likes: 1, comments: 0 },
              { externalId: '222222', postId: 77, url: 'https://www.facebook.com/reel/222222/' },
              { externalId: '333333', postId: 78, url: 'https://www.facebook.com/reel/333333/' },
            ],
          },
          { fanpageId: 2, name: 'B', url: 'https://www.facebook.com/b', items: [] },
        ],
      };
    },
    ingest: async (payload) => {
      calls.push(`ingest ${payload.date} ${payload.mode} ${payload.pages[0].clips.map((c) => `${c.externalId}:${c.views}/${c.likes}/${c.comments}/${c.shares}`).join(',')} followers=${payload.pages[0].followers ?? '-'}`);
      return { isFinal: true, pages: [{ fanpageId: 1, sync: { postsCreated: 0, postsUpdated: 1, postsSkipped: 0, postsFilled: 0 } }] };
    },
    postMetrics: async (payload) => {
      calls.push(`posts ${payload.fanpageId} ${payload.items.map((i) => `${i.postId}:${i.likes}/${i.shares}`).join(',')}`);
      return { updated: payload.items.length };
    },
  };
  const readVideo = async (_page, id) =>
    id === '111111'
      ? { loaded: true, publishTime: inWin, views: null, viewsText: null, likes: 15, comments: 2, shares: 4 }
      : id === '222222'
        ? { loaded: true, publishTime: outWin, views: 50, likes: 3, comments: 1, shares: 0 }
        : { loaded: false };
  const r = await runScan({ api, mode: 'backfill', date, runId: 'r9', log: () => {}, deps: { ...fakeBrowser, scanPage: null, readVideo, pause: async () => {} } });
  assert.deepEqual(calls, [
    'targets 2026-11-29',
    // view không đọc được -> giữ số cũ 900, KHÔNG gửi follower
    'ingest 2026-11-29 merge 111111:900/15/2/4 followers=-',
    'posts 1 77:3/0',
  ]);
  assert.equal(r.status, 'success');
  assert.match(r.message, /cập nhật 2\/3 reel, 1 reel không đọc được/);
});

const { NotLoggedInError } = await import('./facebook.mjs');
const twoPages = [
  { id: 1, name: 'A', url: 'https://www.facebook.com/a' },
  { id: 2, name: 'B', url: 'https://www.facebook.com/b' },
];
const emptyDiag = () => ({ ...diag({ tabs: [{ tab: 'reels', listed: 0 }, { tab: 'videos', listed: 0 }], opened: 0, inWindow: 0, older: 0 }), emptyList: true });
const okApi = (sent) => ({
  listPages: async () => twoPages,
  ingest: async (payload) => {
    sent.push(payload.pages[0].fanpageId);
    return { isFinal: true, pages: [{ fanpageId: payload.pages[0].fanpageId, clips: payload.pages[0].clips.length }] };
  },
});

test('v1.0.3: phiên Facebook hỏng ngay từ đầu, không có dự phòng -> KHÔNG quét, KHÔNG gửi gì (không ghi 0 đè số cũ)', async () => {
  const sent = [];
  let scanned = 0;
  const reported = [];
  await assert.rejects(
    runScan({
      api: okApi(sent),
      mode: 'date',
      date: '2026-12-01',
      log: () => {},
      onSession: (c) => reported.push(c.status),
      deps: { ...fakeBrowser, checkSession: async () => ({ status: 'checkpoint', detail: 'Facebook đang bắt xác minh' }), scanPage: async () => (scanned++, { clips: [], diag: emptyDiag() }) },
    }),
    (e) => e instanceof NotLoggedInError && e.kind === 'checkpoint' && /giữ nguyên số liệu cũ/.test(e.message),
  );
  assert.equal(scanned, 0);
  assert.deepEqual(sent, []);
  assert.deepEqual(reported, ['checkpoint']);
});

test('v1.0.3: cả 2 tab trống + phiên bị đăng xuất giữa chừng -> đổi sang phiên dự phòng, quét lại Page đó rồi gửi', async () => {
  const sent = [];
  let current = 'main';
  const checks = { main: ['ok', 'logged_out', 'logged_out'], backup: ['ok'] };
  const promoted = [];
  const sessions = {
    recordCheck: () => {},
    backupCandidates: () => (current === 'main' ? [{ id: 'bk01', accountId: '2000999', label: 'Dự phòng 1', lastCheck: { status: 'ok' } }] : []),
    promoteBackup: (id) => {
      promoted.push(id);
      current = 'backup';
    },
  };
  const at = new Date(kpiWindow('2026-12-01').start.getTime() + 3600_000).toISOString();
  const scanPage = async () =>
    current === 'main' ? { clips: [], followers: null, diag: emptyDiag() } : { clips: [{ externalId: '9', publishedAt: at, views: 1, likes: 0, comments: 0 }], followers: 5, diag: diag() };
  const r = await runScan({
    api: okApi(sent),
    mode: 'date',
    date: '2026-12-01',
    log: () => {},
    deps: { ...fakeBrowser, sessions, checkSession: async () => ({ status: checks[current].shift() ?? 'ok', detail: 'x' }), scanPage },
  });
  assert.deepEqual(promoted, ['bk01']);
  assert.deepEqual(sent, [1, 2]);
  assert.equal(r.status, 'success');
});

test('v1.0.3: cả 2 tab trống nhưng phiên vẫn tốt -> bỏ qua Page (không gửi 0), không chặn mốc; nghỉ giữa các Page', async () => {
  const sent = [];
  const delays = [];
  const at = new Date(kpiWindow('2026-12-01').start.getTime() + 3600_000).toISOString();
  const scanPage = async (_p, url) =>
    url.endsWith('a') ? { clips: [], followers: null, diag: emptyDiag() } : { clips: [{ externalId: '9', publishedAt: at, views: 1, likes: 0, comments: 0 }], followers: 5, diag: diag() };
  const r = await runScan({ api: okApi(sent), mode: 'date', date: '2026-12-01', log: () => {}, deps: { ...fakeBrowser, scanPage, pageDelay: async (ms) => delays.push(ms) } });
  assert.deepEqual(sent, [2]);
  assert.deepEqual(r.pagesFailed, []);
  assert.equal(r.pages[0].skipped, true);
  assert.match(r.message, /bỏ qua \(không thấy video, giữ số cũ\): A/);
  // v1.1.6: nghỉ ĐÚNG số giây đã cài (mặc định 15), không dao động.
  assert.deepEqual(delays, [15_000]);
});

test('v1.0.5: quét khoảng ngày chọn ở giao diện bot; chỉ quét các Page được chọn (Page mới)', async () => {
  const sent = [];
  const scannedUrls = [];
  const at = (d) => new Date(kpiWindow(d).start.getTime() + 3600_000).toISOString();
  const scanPage = async (_p, url) => {
    scannedUrls.push(url);
    return { clips: [{ externalId: '1', publishedAt: at('2026-12-02'), views: 1, likes: 0, comments: 0 }, { externalId: '2', publishedAt: at('2026-12-03'), views: 2, likes: 0, comments: 0 }], followers: 3, diag: diag() };
  };
  const api = {
    listPages: async () => twoPages,
    ingest: async (payload) => {
      sent.push(`${payload.pages[0].fanpageId}:${payload.date}:${payload.pages[0].clips.length}`);
      return { isFinal: true, pages: [{ fanpageId: payload.pages[0].fanpageId, clips: payload.pages[0].clips.length }] };
    },
  };
  const r = await runScan({ api, mode: 'newpages', dates: ['2026-12-03', '2026-12-02'], pageIds: [2], log: () => {}, deps: { ...fakeBrowser, scanPage } });
  assert.deepEqual(scannedUrls, ['https://www.facebook.com/b']);
  assert.deepEqual(sent, ['2:2026-12-02:1', '2:2026-12-03:1']);
  assert.deepEqual(r.dates, ['2026-12-02', '2026-12-03']);
  const before = readState().lastSentFinal;
  await runScan({ api, mode: 'range', dates: ['2026-12-02', '2026-12-03'], log: () => {}, deps: { ...fakeBrowser, scanPage } });
  assert.equal(readState().lastSentFinal, before); // khoảng ngày lẻ không dời mốc catchup
  assert.throws(() => planDates({ mode: 'range', dates: ['2099-01-01'] }), /chưa bắt đầu/);
  assert.throws(() => planDates({ mode: 'range', dates: [] }), /Chưa chọn ngày/);
});

test('v1.0.6: lượt SÁNG luôn chốt lại ngày KPI hôm qua (kể cả đã gửi) + ngày còn thiếu, không gửi tạm tính', () => {
  const now = new Date(Date.UTC(2026, 11, 8, 3)); // 10:00 VN 08/12 -> ngày KPI hiện tại 08/12
  assert.deepEqual(planDates({ mode: 'morning' }, now, { lastSentFinal: '2026-12-07' }), { finals: ['2026-12-07'], provisional: null });
  assert.deepEqual(planDates({ mode: 'morning' }, now, { lastSentFinal: '2026-12-05' }), { finals: ['2026-12-06', '2026-12-07'], provisional: null });
  assert.deepEqual(planDates({ mode: 'today' }, now, {}), { finals: [], provisional: '2026-12-08' });
});

test('v1.0.7: Page mới chưa có reel -> đánh dấu noReels (không phải lỗi); Page có reel đầu tiên -> không gửi ngày trước đó', async () => {
  const pages = [
    { id: 1, name: 'Mới tinh', url: 'https://www.facebook.com/n', lastDate: null },
    { id: 2, name: 'Mới 3 ngày', url: 'https://www.facebook.com/m', lastDate: null },
    { id: 3, name: 'Cũ ẩn', url: 'https://www.facebook.com/o', lastDate: '2026-11-20' },
  ];
  const sent = [];
  const api = {
    listPages: async () => pages,
    ingest: async (payload) => {
      sent.push(`${payload.pages[0].fanpageId} ${payload.date}`);
      return { isFinal: true, pages: [{ fanpageId: payload.pages[0].fanpageId, clips: payload.pages[0].clips.length }] };
    },
  };
  const empty = diag({ tabs: [{ tab: 'reels', listed: 0 }, { tab: 'videos', listed: 0 }], emptyList: true, older: 0, inWindow: 0 });
  const first = kpiWindow('2026-11-28').start;
  const scanPage = async (_p, url) =>
    url.endsWith('m')
      ? { clips: [{ externalId: '9', publishedAt: new Date(first.getTime() + 3600_000).toISOString(), views: 5, likes: 0, comments: 0 }], followers: 5, diag: diag({ older: 0 }), firstReelAt: new Date(first.getTime() + 3600_000) }
      : { clips: [], followers: null, diag: empty };
  const r = await runScan({ api, mode: 'range', dates: ['2026-11-26', '2026-11-27', '2026-11-28', '2026-11-29'], log: () => {}, deps: { ...fakeBrowser, scanPage } });
  assert.deepEqual(sent, ['2 2026-11-28', '2 2026-11-29']);
  assert.equal(r.status, 'success');
  assert.deepEqual(r.pagesFailed, []);
  assert.match(r.pages[0].error, /chưa có reel/);
  assert.equal(r.pages[0].noReels, true);
  assert.equal(r.pages[1].firstReelDate, '2026-11-28');
  assert.equal(r.pages[2].skipped, true, 'Page đã có số liệu mà không thấy video vẫn là "bỏ qua" như cũ');
});

test('v1.0.7: lượt sáng / quét bù ngày thiếu bỏ qua Page đã đánh dấu chưa có reel', async () => {
  const scanned = [];
  const api = {
    listPages: async () => [
      { id: 1, name: 'A', url: 'https://www.facebook.com/a' },
      { id: 2, name: 'Chưa có reel', url: 'https://www.facebook.com/z', noReels: true },
    ],
    ingest: async (payload) => ({ isFinal: true, pages: [{ fanpageId: payload.pages[0].fanpageId, clips: 0 }] }),
  };
  const scanPage = async (_p, url) => {
    scanned.push(url.slice(-1));
    return { clips: [], followers: null, diag: diag({ inWindow: 0 }) };
  };
  await runScan({ api, mode: 'morning', log: () => {}, deps: { ...fakeBrowser, scanPage } });
  assert.deepEqual(scanned, ['a']);
});

test('v1.0.8: bấm "Dừng quét" -> dừng trước Page kế tiếp, giữ Page đã gửi, trả stopped', async () => {
  let stop = false;
  const sent = [];
  const api = {
    listPages: async () => [1, 2, 3].map((id) => ({ id, name: `P${id}`, url: `https://www.facebook.com/p${id}` })),
    ingest: async (payload) => {
      sent.push(payload.pages[0].fanpageId);
      stop = true; // người dùng bấm Dừng trong lúc Page 1 đang gửi
      return { isFinal: true, pages: [{ fanpageId: payload.pages[0].fanpageId, clips: 0 }] };
    },
  };
  const scanPage = async () => ({ clips: [], followers: null, diag: diag({ inWindow: 0 }) });
  const r = await runScan({ api, mode: 'date', date: '2026-11-29', log: () => {}, shouldStop: () => stop, deps: { ...fakeBrowser, scanPage } });
  assert.deepEqual(sent, [1]);
  assert.equal(r.stopped, true);
  assert.equal(r.status, 'failed');
  assert.match(r.message, /Đã dừng bằng tay.*sau 1\/3 Page/);
});

test('v1.0.9: Page không có reel -> vẫn gửi follower (không gửi clip); gửi follower lỗi không làm hỏng lượt', async () => {
  const got = [];
  let checks = 0;
  const api = {
    listPages: async () => [
      { id: 1, name: 'A', url: 'https://www.facebook.com/a', noReels: true },
      { id: 2, name: 'B', url: 'https://www.facebook.com/b', lastDate: '2026-11-20' },
    ],
    ingest: async () => assert.fail('không được gửi clip'),
    sendFollowers: async (b) => {
      got.push(b);
      if (b.fanpageId === 1) throw new Error('404');
      return { followers: 'saved' };
    },
  };
  const scanPage = async () => ({ clips: [], followers: 0, diag: diag({ tabs: [{ tab: 'reels', listed: 0 }, { tab: 'videos', listed: 0 }], emptyList: true, inWindow: 0 }) });
  const run = (status) => runScan({ api, mode: 'date', date: '2026-11-29', log: () => {}, deps: { ...fakeBrowser, scanPage, checkSession: async () => ({ status: checks++ === 0 ? 'ok' : status, detail: '' }) } });
  await run('ok');
  assert.deepEqual(got, [{ fanpageId: 1, followers: 0 }, { fanpageId: 2, followers: 0 }]);
  got.length = 0;
  checks = 0;
  await run('error'); // không chắc phiên tốt -> không gửi
  assert.deepEqual(got, []);
});

test('v1.0.9: quét 1 Page bất kỳ -> chỉ Page đó, hôm qua + hôm nay, kể cả Page chưa có reel; thiếu id thì báo lỗi', async () => {
  const scanned = [];
  const sent = [];
  const created = [];
  const api = {
    listPages: async () => [1, 2].map((id) => ({ id, name: `P${id}`, url: `https://www.facebook.com/p${id}`, noReels: true })),
    ingest: async (p) => (sent.push([p.pages[0].fanpageId, p.date]), { isFinal: false, pages: [{ fanpageId: 2, clips: 0 }] }),
    sendFollowers: async (b) => created.push(b),
  };
  const scanPage = async (_p, url) => (scanned.push(url.slice(-1)), { clips: [], followers: 7, diag: diag({ inWindow: 0 }) });
  const deps = { ...fakeBrowser, scanPage, readPageInfo: async () => ({ followers: 7, createdDate: '2026-12-04' }) };
  await runScan({ api, mode: 'page', pageIds: [2], log: () => {}, deps });
  const cur = kpiDateOf(new Date());
  assert.deepEqual(scanned, ['2']);
  assert.deepEqual(sent, [[2, addDays(cur, -1)], [2, cur]]);
  assert.deepEqual(created, [{ fanpageId: 2, pageCreatedDate: '2026-12-04' }]);
  await assert.rejects(runScan({ api, mode: 'page', log: () => {}, deps }), /Chưa chọn Page/);
});

test('v1.1.0: quét 1 Page + XÁC MINH -> đọc 2 lần, gửi verify, số đã xác minh thay số đọc lúc cuộn trong ingest', async () => {
  const sentF = [];
  const ingested = [];
  const infoOpts = [];
  const api = {
    listPages: async () => [{ id: 2, name: 'P2', url: 'https://www.facebook.com/p2', noReels: true, flag: 'spike', flagFrom: 0, flagTo: 1594 }],
    ingest: async (p) => (ingested.push(p.pages[0].followers), { isFinal: false, pages: [{ fanpageId: 2, clips: 0 }] }),
    sendFollowers: async (b) => (sentF.push(b), { followers: 'saved', verified: true, cleared: true, corrected: 2 }),
  };
  const scanPage = async () => ({ clips: [], followers: 1594, diag: diag({ inWindow: 0 }) });
  const readPageInfo = async (_p, _u, o) => (infoOpts.push(o), { followers: 0, createdDate: '2026-12-04' });
  await runScan({ api, mode: 'page', pageIds: [2], verify: true, log: () => {}, deps: { ...fakeBrowser, scanPage, readPageInfo } });
  assert.deepEqual(infoOpts, [{ confirm: true }]);
  assert.deepEqual(sentF, [{ fanpageId: 2, recheck: true, verify: true, followers: 0, pageCreatedDate: '2026-12-04' }]);
  assert.ok(ingested.length > 0 && ingested.every((f) => f === 0 || f === undefined), `ingest không được gửi lại số 1594: ${ingested}`);
  assert.ok(ingested.includes(0), 'ngày mới nhất mang số đã xác minh');
});

test('v1.1.0: xác minh KHÔNG đọc được số (hoặc web từ chối) -> quét như thường, dùng số đọc lúc cuộn; không ném lỗi', async () => {
  for (const [info, apiRes] of [
    [{ followers: null, createdDate: null }, { verified: false }],
    [{ followers: 0, createdDate: null }, { followers: 'saved' }],
  ]) {
    const ingested = [];
    const api = {
      listPages: async () => [{ id: 2, name: 'P2', url: 'https://www.facebook.com/p2', noReels: true }],
      ingest: async (p) => (ingested.push(p.pages[0].followers), { isFinal: false, pages: [{ fanpageId: 2, clips: 0 }] }),
      sendFollowers: async () => apiRes,
    };
    const scanPage = async () => ({ clips: [], followers: 7, diag: diag({ inWindow: 0 }) });
    const r = await runScan({ api, mode: 'page', pageIds: [2], verify: true, log: () => {}, deps: { ...fakeBrowser, scanPage, readPageInfo: async () => info } });
    assert.equal(r.status, 'success');
    assert.ok(ingested.includes(7));
  }
});

test('v1.1.0: không bật verify -> không gửi verify, vẫn như v1.0.9', async () => {
  const sentF = [];
  const api = {
    listPages: async () => [{ id: 2, name: 'P2', url: 'https://www.facebook.com/p2', noReels: true }],
    ingest: async () => ({ isFinal: false, pages: [{ fanpageId: 2, clips: 0 }] }),
    sendFollowers: async (b) => sentF.push(b),
  };
  const scanPage = async () => ({ clips: [], followers: 7, diag: diag({ inWindow: 0 }) });
  await runScan({ api, mode: 'page', pageIds: [2], log: () => {}, deps: { ...fakeBrowser, scanPage, readPageInfo: async () => ({ followers: 7, createdDate: '2026-12-04' }) } });
  assert.ok(sentF.every((b) => !('verify' in b)));
});

test('v1.2.0 TỔNG KẾT TUẦN: quét T2-T7, gửi merge (không ghi đè), không gửi follower, tổng hợp reel / bài viết được cập nhật', async () => {
  const { weekDatesOf } = await import('./schedule.mjs');
  const today = kpiDateOf(new Date());
  const dates = weekDatesOf(addDays(today, -7)); // tuần trước: mọi ngày đã chốt
  const sent = [];
  const api = {
    listPages: async () => [{ id: 1, name: 'A', url: 'https://www.facebook.com/a', noReels: true }],
    ingest: async (payload) => {
      sent.push(payload);
      return {
        isFinal: true,
        pages: [{ fanpageId: 1, clips: payload.pages[0].clips.length, updates: { clips: { added: 0, updated: payload.pages[0].clips.length, unchanged: 0 }, posts: { added: 1, updated: 0, unchanged: 2 } } }],
      };
    },
  };
  const scanPage = async (_p, _u, from) => {
    const at = (d) => new Date(kpiWindow(d).start.getTime() + 3600_000).toISOString();
    assert.ok(from <= kpiWindow(dates[0]).start);
    return { clips: [{ externalId: 'r1', publishedAt: at(dates[0]), views: 10, likes: 1, comments: 0 }], followers: 999, diag: diag() };
  };
  const r = await runScan({ api, mode: 'weekly', dates, runId: 'w1', log: () => {}, deps: { ...fakeBrowser, scanPage } });
  assert.deepEqual(sent.map((p) => p.date), dates, 'Page "chưa có reel" vẫn được tổng kết, đủ 6 ngày T2-T7');
  assert.ok(sent.every((p) => p.mode === 'merge'), 'chế độ cập nhật, không ghi đè');
  assert.ok(sent.every((p) => p.pages[0].followers === undefined), 'không ghi đè follower');
  assert.equal(r.status, 'success');
  assert.deepEqual(r.updates, { clips: { added: 0, updated: 1, unchanged: 0 }, posts: { added: 6, updated: 0, unchanged: 12 } });
  assert.match(r.message, /^Tổng kết tuần .*1\/1 Page OK; reel: \+0 mới, 1 cập nhật, 0 không đổi; bài viết: \+6 mới, 0 cập nhật, 12 không đổi/);
  assert.deepEqual(r.pages[0].updates, r.updates);
});

test('planDates weekly: thiếu ngày -> tuần hiện tại, chỉ ngày đã bắt đầu', async () => {
  const now = new Date('2026-12-03T05:00:00Z'); // T5 12:00 VN
  assert.deepEqual(planDates({ mode: 'weekly' }, now), { finals: ['2026-11-30', '2026-12-01', '2026-12-02'], provisional: '2026-12-03' });
  assert.deepEqual(planDates({ mode: 'weekly', dates: ['2026-11-30', '2026-12-01'] }, now).finals, ['2026-11-30', '2026-12-01']);
  assert.throws(() => planDates({ mode: 'weekly', date: '2026-12-10' }, now), /chưa có ngày KPI/);
});

test('v1.2.0 link CHIA SẺ: mở ra link Page thật, quét bằng link đó, báo web sửa link; lỗi mở link -> Page lỗi, Page khác vẫn quét', async () => {
  const pages = [
    { id: 1, name: 'Share', url: 'https://www.facebook.com/share/14vxauHXcuS/?mibextid=wwXIfr' },
    { id: 2, name: 'Hỏng', url: 'https://www.facebook.com/share/broken/' },
    { id: 3, name: 'Thường', url: 'https://www.facebook.com/c' },
  ];
  const fixed = [];
  const api = {
    listPages: async () => pages,
    fixPageUrl: async (b) => (fixed.push(b), { updated: true }),
    ingest: async (payload) => ({ isFinal: true, pages: [{ fanpageId: payload.pages[0].fanpageId, clips: 0 }] }),
  };
  const scanned = [];
  const scanPage = async (_p, url) => (scanned.push(url), { clips: [], followers: null, diag: diag({ inWindow: 0 }) });
  const { pageUrlForScan } = await import('./share-link.mjs');
  const resolve = async (_page, u) => {
    if (u.includes('broken')) throw new Error('Link chia sẻ không mở ra Page nào');
    return { url: 'https://www.facebook.com/profile.php?id=61550000000000' };
  };
  const pageUrl = (page, p, opts) => pageUrlForScan(page, p, { ...opts, cache: null, resolve });
  const r = await runScan({ api, mode: 'date', date: '2026-11-29', log: () => {}, deps: { ...fakeBrowser, scanPage, pageUrl } });
  assert.deepEqual(scanned, ['https://www.facebook.com/profile.php?id=61550000000000', 'https://www.facebook.com/c']);
  assert.deepEqual(fixed, [{ fanpageId: 1, from: pages[0].url, url: 'https://www.facebook.com/profile.php?id=61550000000000' }]);
  assert.deepEqual(r.pagesFailed, ['Hỏng']);
  assert.match(r.pages.find((x) => x.fanpageId === 2).error, /^Link Page lỗi/);
  assert.deepEqual(r.pages.find((x) => x.fanpageId === 1).urlFixed, { from: pages[0].url, to: 'https://www.facebook.com/profile.php?id=61550000000000', saved: true });
  assert.match(r.message, /sửa 1 link chia sẻ/);
});

// ===== v1.1.5: quét nhanh + chịu lỗi =====
const { shouldSkipVideoTab, nextVideoTabHist, recycleTab } = await import('./run.mjs');

test('v1.1.6: bỏ tab Video khi 2 lần liền vô ích, chỉ ở lượt hằng ngày (cả lượt tối), quét lại sau 6 lượt bỏ', () => {
  assert.equal(shouldSkipVideoTab(null, 'morning', 'auto'), false);
  assert.equal(shouldSkipVideoTab({ useless: 1, skips: 0 }, 'morning', 'auto'), false);
  assert.equal(shouldSkipVideoTab({ useless: 2, skips: 0 }, 'morning', 'auto'), true);
  assert.equal(shouldSkipVideoTab({ useless: 2, skips: 5 }, 'evening', 'auto'), true);
  assert.equal(shouldSkipVideoTab({ useless: 3, skips: 6 }, 'morning', 'auto'), false, 'tới lượt kiểm tra lại');
  for (const m of ['weekly', 'date', 'range', 'page', 'newpages']) assert.equal(shouldSkipVideoTab({ useless: 9, skips: 0 }, m, 'auto'), false, m);
  assert.equal(shouldSkipVideoTab({ useless: 9, skips: 0 }, 'morning', 'always'), false);

  const d = (t) => ({ tabs: [{ tab: 'reels', listed: 5 }, t] });
  assert.deepEqual(nextVideoTabHist(null, d({ tab: 'videos', listed: 10, inWindow: 0 })), { useless: 1, skips: 0 });
  assert.deepEqual(nextVideoTabHist({ useless: 2, skips: 0 }, d({ tab: 'videos', listed: 10, inWindow: 1 })), { useless: 0, skips: 0 }, 'tab Video có clip mới -> về 0');
  assert.deepEqual(nextVideoTabHist({ useless: 3, skips: 2 }, d({ tab: 'videos', listed: 0, skipped: 'auto' })), { useless: 3, skips: 3 });
  assert.deepEqual(nextVideoTabHist({ useless: 3, skips: 6 }, d({ tab: 'videos', listed: 4, inWindow: 0 })), { useless: 4, skips: 0 }, 'quét lại -> đếm lại số lượt bỏ');
  assert.deepEqual(nextVideoTabHist({ useless: 1, skips: 0 }, d({ tab: 'videos', listed: 0, error: 'Timeout' })), { useless: 1, skips: 0 }, 'tab lỗi -> giữ nguyên');
});

test('v1.1.5: đổi tab mới giữ trình duyệt; trình duyệt giả không có ctx -> giữ tab cũ', async () => {
  let closed = 0;
  const b = { page: { close: async () => closed++ }, ctx: { newPage: async () => ({ id: 'moi' }) } };
  assert.equal(await recycleTab(b), true);
  assert.equal(b.page.id, 'moi');
  assert.equal(closed, 1);
  assert.equal(await recycleTab({ page: {} }), false);
});

test('v1.1.5: Page đọc THIẾU (tab Video lỗi / bài viết lỗi) -> gửi chế độ cập nhật + gửi follower riêng; Page đủ -> ghi đè như cũ', async () => {
  const payloads = [];
  const followerCalls = [];
  const at = new Date(kpiWindow('2026-11-29').start.getTime() + 3600_000).toISOString();
  const api = {
    listPages: async () => twoPages,
    ingest: async (payload) => (payloads.push(payload), { isFinal: true, pages: [{ fanpageId: payload.pages[0].fanpageId, clips: payload.pages[0].clips.length }] }),
    sendFollowers: async (b) => (followerCalls.push(b), { followers: 'saved' }),
  };
  const clip = { externalId: '7', publishedAt: at, views: 1, likes: 0, comments: 0 };
  const scanPage = async (_p, url) =>
    url.endsWith('a')
      ? { clips: [clip], followers: 11, diag: diag({ tabs: [{ tab: 'reels', listed: 4 }, { tab: 'videos', listed: 0, error: 'page.goto: Timeout' }], partial: true }) }
      : { clips: [clip], followers: 22, diag: diag() };
  const logs = [];
  await runScan({ api, mode: 'date', date: '2026-11-29', log: (m) => logs.push(m), deps: { ...fakeBrowser, scanPage } });
  assert.equal(payloads.length, 2);
  assert.equal(payloads[0].mode, 'merge', 'Page A thiếu tab Video -> cập nhật, không xoá clip cũ');
  assert.equal(payloads[1].mode, undefined, 'Page B đọc đủ -> ghi đè như cũ');
  assert.deepEqual(followerCalls, [{ fanpageId: twoPages[0].id, followers: 11 }]);
  assert.ok(logs.some((l) => /gửi chế độ cập nhật/.test(l)));
});

test('v1.1.5: tên Page trên Facebook khác tên trong Workbase -> cảnh báo trong nhật ký + Chi tiết', async () => {
  const at = new Date(kpiWindow('2026-11-29').start.getTime() + 3600_000).toISOString();
  const scanPage = async (_p, url) => ({ clips: [{ externalId: '1', publishedAt: at, views: 1, likes: 0, comments: 0 }], followers: 1, diag: diag({ fbName: url.endsWith('a') ? 'Tiệm Vàng Thịnh Phát' : 'page b' }) });
  const logs = [];
  const r = await runScan({ api: okApi([]), mode: 'date', date: '2026-11-29', log: (m) => logs.push(m), deps: { ...fakeBrowser, scanPage } });
  const names = twoPages.map((p) => p.name);
  assert.match(r.pages[0].diag, /^⚠ Tên trên Facebook: "Tiệm Vàng Thịnh Phát"/, `${names}`);
  assert.doesNotMatch(r.pages[1].diag, /⚠/);
  assert.equal(r.pages[0].nameMismatch, undefined, 'không gửi field mới (backend chặn field lạ)');
  assert.ok(logs.some((l) => /Tiệm Vàng Thịnh Phát.*kiểm tra lại link Page/.test(l)));
});

test('v1.1.5: describeDiag ghi tab bỏ qua, số lần thử lại, ngắt mở reel, quá giới hạn', () => {
  const t = describeDiag(diag({ tabs: [{ tab: 'reels', listed: 4 }, { tab: 'videos', listed: 0, skipped: 'auto' }], nav: { retries: 2 }, openBreaker: true, budgetHit: true, ms: 95_000 }));
  assert.match(t, /Video bỏ qua/);
  assert.match(t, /thử lại 2 lần/);
  assert.match(t, /ngừng mở reel/);
  assert.match(t, /quá giới hạn thời gian/);
  assert.match(t, /95 giây/);
});

// ===== v1.1.6 =====
const { config: cfg, updateEnvFile, reloadConfig } = await import('./common.mjs');
const { isBeforeKpiStart, loadKnownShares } = await import('./run.mjs');

test('v1.1.6: nghỉ giữa Page ĐÚNG số đã cài và log ghi đúng số đó; đổi giữa lượt là áp dụng ngay', async () => {
  const old = cfg.pageDelaySeconds;
  try {
    cfg.pageDelaySeconds = 30;
    const delays = [];
    const logs = [];
    const at = new Date(kpiWindow('2026-12-01').start.getTime() + 3600_000).toISOString();
    const three = [...twoPages, { id: 3, name: 'C', url: 'https://www.facebook.com/c' }];
    const api = { ...okApi([]), listPages: async () => three };
    const scanPage = async () => ({ clips: [{ externalId: '9', publishedAt: at, views: 1, likes: 0, comments: 0 }], followers: 5, diag: diag() });
    await runScan({
      api, mode: 'date', date: '2026-12-01', log: (m) => logs.push(m),
      deps: { ...fakeBrowser, scanPage, pageDelay: async (ms) => { delays.push(ms); cfg.pageDelaySeconds = 45; } },
    });
    assert.deepEqual(delays, [30_000, 45_000]);
    assert.ok(logs.some((l) => /nghỉ 30 giây/.test(l)));
    assert.ok(logs.some((l) => /nghỉ 45 giây/.test(l)));
  } finally {
    cfg.pageDelaySeconds = old;
  }
});

test('v1.1.6: lưu cấu hình khi bot.env có khoá LẶP -> ghi 1 dòng, xoá dòng trùng (trước: dotenv lấy dòng cuối, giao diện sửa dòng đầu)', () => {
  fs.writeFileSync(process.env.AZ_BOT_ENV_FILE, 'PAGE_DELAY_SECONDS=30\r\nX=1\r\nPAGE_DELAY_SECONDS=15\r\n');
  reloadConfig();
  assert.equal(cfg.pageDelaySeconds, 15, 'tái hiện lỗi: dòng cuối thắng');
  updateEnvFile({ PAGE_DELAY_SECONDS: 30 });
  assert.equal(cfg.pageDelaySeconds, 30);
  assert.equal(fs.readFileSync(process.env.AZ_BOT_ENV_FILE, 'utf8').match(/PAGE_DELAY_SECONDS=/g).length, 1);
  fs.writeFileSync(process.env.AZ_BOT_ENV_FILE, '');
  reloadConfig();
});

test('v1.1.6: quét sáng TRƯỚC 9:00 -> tạm tính ngày KPI đang kết thúc; lượt tối chốt bù ngày còn thiếu + tạm tính hôm nay', () => {
  const early = new Date('2026-12-10T00:30:00Z'); // 07:30 VN, ngày KPI hiện tại vẫn là 09/12
  assert.equal(isBeforeKpiStart(early, 9), true);
  assert.equal(isBeforeKpiStart(new Date('2026-12-10T02:00:00Z'), 9), false);
  const st = { lastSentFinal: '2026-12-08' };
  assert.deepEqual(planDates({ mode: 'morning' }, early, st), { finals: [], provisional: '2026-12-09', early: true });
  // 09:30 VN: như cũ - chốt hôm qua
  assert.deepEqual(planDates({ mode: 'morning' }, new Date('2026-12-10T02:30:00Z'), st), { finals: ['2026-12-09'], provisional: null });
  // 18:00 VN cùng ngày, 09/12 chưa chốt (lượt sáng chạy sớm) -> tối chốt 09/12 + tạm tính 10/12 trong 1 lần quét
  assert.deepEqual(planDates({ mode: 'evening' }, new Date('2026-12-10T11:00:00Z'), st), { finals: ['2026-12-09'], provisional: '2026-12-10' });
  assert.deepEqual(planDates({ mode: 'evening' }, new Date('2026-12-10T11:00:00Z'), { lastSentFinal: '2026-12-09' }), { finals: [], provisional: '2026-12-10' });
});

test('v1.1.6: lượt tối gửi xong ngày đã chốt -> dời mốc "đã gửi tới ngày"', async () => {
  const { writeState } = await import('./common.mjs');
  const yesterday = addDays(kpiDateOf(new Date()), -1);
  writeState({ lastSentFinal: addDays(yesterday, -1) });
  const scanPage = async () => ({ clips: [], followers: 5, diag: diag() });
  await runScan({ api: okApi([]), mode: 'evening', log: () => {}, deps: { ...fakeBrowser, scanPage } });
  assert.equal(readState().lastSentFinal, yesterday);
});

/** Trình duyệt giả có ctx.newPage -> quét song song. */
const parallelBrowser = (tabs) => ({
  ...fakeBrowser,
  tabCap: 3, // không phụ thuộc RAM máy chạy test
  openBrowser: async () => {
    const mk = (id) => ({ id, close: async () => {} });
    const ctx = { newPage: async () => { const t = mk(`tab${tabs.length + 1}`); tabs.push(t); return t; } };
    const first = mk('tab1');
    tabs.push(first);
    return { page: first, ctx, close: async () => {} };
  },
});

test('v1.1.6: quét SONG SONG 2 tab - mỗi Page 1 tab, đủ Page, nhật ký từng Page in liền 1 khối', async () => {
  const old = cfg.scanConcurrency;
  cfg.scanConcurrency = 2;
  try {
    const tabs = [];
    const usedTabs = new Set();
    const at = new Date(kpiWindow('2026-12-01').start.getTime() + 3600_000).toISOString();
    const pages6 = Array.from({ length: 6 }, (_, k) => ({ id: k + 1, name: `P${k + 1}`, url: `https://www.facebook.com/p${k + 1}` }));
    const sent = [];
    const api = { ...okApi(sent), listPages: async () => pages6 };
    let running = 0;
    let maxRunning = 0;
    const scanPage = async (tab, url, _f, _t, { log }) => {
      usedTabs.add(tab.id);
      running++;
      maxRunning = Math.max(maxRunning, running);
      log(`  dòng 1 ${url}`);
      await new Promise((r) => setTimeout(r, 15));
      log(`  dòng 2 ${url}`);
      running--;
      return { clips: [{ externalId: url.slice(-2), publishedAt: at, views: 1, likes: 0, comments: 0 }], followers: 5, diag: diag() };
    };
    const logs = [];
    const r = await runScan({ api, mode: 'date', date: '2026-12-01', log: (m) => logs.push(m), deps: { ...parallelBrowser(tabs), scanPage } });
    assert.equal(r.pagesOk, 6);
    assert.deepEqual([...sent].sort(), [1, 2, 3, 4, 5, 6]);
    assert.equal(maxRunning, 2, 'đúng 2 Page chạy cùng lúc');
    assert.deepEqual([...usedTabs].sort(), ['tab1', 'tab2']);
    for (let k = 1; k <= 6; k++) {
      const i1 = logs.findIndex((l) => l === `  dòng 1 https://www.facebook.com/p${k}`);
      assert.equal(logs[i1 + 1], `  dòng 2 https://www.facebook.com/p${k}`, 'nhật ký 1 Page không bị chen dòng Page khác');
    }
    assert.ok(logs.some((l) => /Quét song song 2 tab/.test(l)));
  } finally {
    cfg.scanConcurrency = old;
  }
});

test('v1.1.6: song song - phiên hỏng ở 1 tab -> đổi phiên rồi quét lại đúng Page dở, không mất Page nào', async () => {
  const old = cfg.scanConcurrency;
  cfg.scanConcurrency = 2;
  try {
    const tabs = [];
    const at = new Date(kpiWindow('2026-12-01').start.getTime() + 3600_000).toISOString();
    const pages4 = Array.from({ length: 4 }, (_, k) => ({ id: k + 1, name: `P${k + 1}`, url: `https://www.facebook.com/p${k + 1}` }));
    const sent = [];
    let opened = 0;
    let broke = false;
    const deps = parallelBrowser(tabs);
    const openBrowser = deps.openBrowser;
    deps.openBrowser = async () => (opened++, openBrowser());
    const scanPage = async (_tab, url) => {
      if (url.endsWith('p3') && !broke) {
        broke = true;
        throw new NotLoggedInError('Facebook đã đăng xuất', 'logged_out');
      }
      return { clips: [{ externalId: url.slice(-1), publishedAt: at, views: 1, likes: 0, comments: 0 }], followers: 5, diag: diag() };
    };
    const r = await runScan({ api: { ...okApi(sent), listPages: async () => pages4 }, mode: 'date', date: '2026-12-01', log: () => {}, deps: { ...deps, scanPage } });
    assert.equal(opened, 2, 'mở lại trình duyệt 1 lần');
    assert.deepEqual([...sent].sort(), [1, 2, 3, 4]);
    assert.equal(r.pagesOk, 4);
  } finally {
    cfg.scanConcurrency = old;
  }
});

test('v1.1.6: mở reel thông minh - đọc reel đã có số chia sẻ của ngày tạm tính / Tổng kết tuần, chỉ ở các ngày đó', async () => {
  const today = kpiDateOf(new Date());
  const calls = [];
  const api = {
    ...okApi([]),
    backfillTargets: async (d) => (calls.push(d), { pages: [{ fanpageId: 1, items: [{ externalId: '111', missing: false }, { externalId: '222', missing: true }, { externalId: '333', missing: false, postId: 9 }] }] }),
  };
  const known = await loadKnownShares(api, [today]);
  assert.deepEqual([...known.get(1)], ['111'], 'bỏ reel thiếu số chia sẻ + bài đăng nhập tay');
  assert.equal((await loadKnownShares({ backfillTargets: async () => { throw new Error('404'); } }, [today])).size, 0, 'backend cũ -> mở như bình thường');
  let got = null;
  calls.length = 0;
  const scanPage = async (_p, _u, _f, _t, opts) => ((got ??= opts.skipEngagement ?? null), { clips: [], followers: 1, diag: diag() });
  await runScan({ api, mode: 'today', log: () => {}, deps: { ...fakeBrowser, scanPage } });
  assert.deepEqual(calls, [today]);
  assert.equal(typeof got, 'function');
  const inToday = new Date(kpiWindow(today).start.getTime() + 60_000);
  assert.equal(got('111', inToday), true);
  assert.equal(got('222', inToday), false);
  assert.equal(got('111', new Date(kpiWindow(today).start.getTime() - 60_000)), false, 'ngày khác (chốt) -> vẫn mở');
  // Lượt chốt ngày: không hỏi web, không bỏ mở
  calls.length = 0;
  got = null;
  await runScan({ api, mode: 'date', date: addDays(today, -1), log: () => {}, deps: { ...fakeBrowser, scanPage } });
  assert.deepEqual(calls, []);
  assert.equal(got, null);
});

// ===== v1.1.7: điều tốc + chống mất clip =====
const { createThrottle, guardEntries, orderLongestFirst } = await import('./run.mjs');
const { ThrottledError } = await import('./facebook.mjs');

test('v1.1.7: điều tốc AIMD - bị chặn giảm nửa số tab + nghỉ gấp đôi; 5 Page sạch tăng lại 1 tab', () => {
  const t = createThrottle(3);
  assert.equal(t.limit, 3);
  assert.deepEqual(t.backoff('x'), { before: 3, after: 1, factor: 2, reason: 'x' });
  assert.equal(t.backoff('y').after, 1, 'không xuống dưới 1');
  assert.equal(t.factor, 4, 'nghỉ tối đa gấp 4');
  for (let k = 0; k < 4; k++) assert.equal(t.ok(), null);
  assert.deepEqual(t.ok(), { before: 1, after: 2, factor: 2 });
  for (let k = 0; k < 4; k++) t.ok();
  assert.deepEqual(t.ok(), { before: 2, after: 3, factor: 1 });
  for (let k = 0; k < 10; k++) assert.equal(t.ok(), null, 'đã đủ tab + nghỉ đúng mức -> không đổi');
});

test('v1.1.7: Page lâu nhất lần trước chạy trước (LPT), Page chưa có số liệu giữ thứ tự', () => {
  const items = ['a', 'b', 'c', 'd'].map((id, i) => ({ p: { id }, i }));
  assert.deepEqual(orderLongestFirst(items, { b: 300, d: 900 }).map((x) => x.p.id), ['d', 'b', 'a', 'c']);
});

test('v1.1.7: chống mất clip - ngày thiếu reel web đang có -> chuyển chế độ cập nhật', () => {
  const web = new Map([['2026-12-09', { ids: new Set(['1', '2', '3']), shares: new Set() }]]);
  const entries = [
    { date: '2026-12-09', entry: { clips: [{ externalId: '1' }, { externalId: '2' }] } },
    { date: '2026-12-10', entry: { clips: [] } },
  ];
  assert.deepEqual(guardEntries(entries, web), [{ date: '2026-12-09', missing: 1 }]);
  assert.equal(entries[0].merge, true);
  assert.equal(entries[1].merge, undefined, 'web chưa có gì -> ghi đè như cũ');
  const full = [{ date: '2026-12-09', entry: { clips: ['1', '2', '3', '4'].map((externalId) => ({ externalId })) } }];
  assert.deepEqual(guardEntries(full, web), [], 'đọc đủ (kể cả có reel mới) -> ghi đè như cũ');
});

test('v1.1.7: lượt sáng đọc THIẾU reel web đang có -> gửi cập nhật (giữ reel), follower gửi riêng; quét lại tay vẫn ghi đè', async () => {
  const yesterday = addDays(kpiDateOf(new Date()), -1);
  const at = new Date(kpiWindow(yesterday).start.getTime() + 3600_000).toISOString();
  const payloads = [];
  const followerCalls = [];
  const api = {
    listPages: async () => [twoPages[0]],
    ingest: async (pl) => (payloads.push(pl), { isFinal: true, pages: [{ fanpageId: 1, clips: pl.pages[0].clips.length }] }),
    sendFollowers: async (b) => (followerCalls.push(b), { followers: 'saved' }),
    backfillTargets: async (d) => ({ pages: [{ fanpageId: 1, items: d === yesterday ? [{ externalId: '1', missing: false }, { externalId: '2', missing: true }] : [] }] }),
  };
  const scanPage = async () => ({ clips: [{ externalId: '1', publishedAt: at, views: 5, likes: 1, comments: 0 }], followers: 77, diag: diag() });
  const logs = [];
  await runScan({ api, mode: 'morning', log: (m) => logs.push(m), deps: { ...fakeBrowser, scanPage } });
  const p = payloads.find((x) => x.date === yesterday);
  assert.equal(p.mode, 'merge');
  assert.ok(logs.some((l) => /web có 1 reel mà lần này không thấy/.test(l)));
  assert.deepEqual(followerCalls, [{ fanpageId: 1, followers: 77 }]);
  payloads.length = 0;
  await runScan({ api, mode: 'date', date: yesterday, log: () => {}, deps: { ...fakeBrowser, scanPage } });
  assert.equal(payloads[0].mode, undefined, 'quét lại tay 1 ngày -> ghi đè');
});

test('v1.1.7: song song - Facebook chặn tạm -> giảm còn 1 tab, cả lượt nghỉ, quét lại Page đó, KHÔNG gửi số liệu dở', async () => {
  const old = cfg.scanConcurrency;
  cfg.scanConcurrency = 2;
  try {
    const at = new Date(kpiWindow('2026-12-01').start.getTime() + 3600_000).toISOString();
    const pages4 = Array.from({ length: 4 }, (_, k) => ({ id: k + 1, name: `P${k + 1}`, url: `https://www.facebook.com/p${k + 1}` }));
    const sent = [];
    let blocked = 0;
    let running = 0;
    const runningAfterBlock = [];
    const scanPage = async (_tab, url) => {
      running++;
      if (blocked) runningAfterBlock.push(running);
      await new Promise((r) => setTimeout(r, 20));
      running--;
      if (url.endsWith('p2') && !blocked) {
        blocked++;
        throw new ThrottledError('Facebook tạm chặn vì thao tác quá nhanh');
      }
      return { clips: [{ externalId: url.slice(-1), publishedAt: at, views: 1, likes: 0, comments: 0 }], followers: 5, diag: diag() };
    };
    const logs = [];
    const r = await runScan({
      api: { ...okApi(sent), listPages: async () => pages4 }, mode: 'date', date: '2026-12-01', log: (m) => logs.push(m),
      deps: { ...parallelBrowser([]), scanPage, throttleCooldownMs: 300 },
    });
    assert.equal(r.pagesOk, 4);
    assert.deepEqual([...sent].sort(), [1, 2, 3, 4], 'Page bị chặn được quét lại, gửi đúng 1 lần');
    assert.equal(sent.filter((x) => x === 2).length, 1);
    assert.ok(logs.some((l) => /giảm còn 1 tab, CẢ LƯỢT nghỉ/.test(l)));
    assert.ok(Math.max(...runningAfterBlock.slice(1)) <= 1, 'sau khi bị chặn chỉ còn 1 Page chạy cùng lúc');
  } finally {
    cfg.scanConcurrency = old;
  }
});

test('v1.1.7: bị chặn quá 3 lần trong 1 lượt -> dừng lượt, giữ Page đã gửi, báo rõ', async () => {
  const at = new Date(kpiWindow('2026-12-01').start.getTime() + 3600_000).toISOString();
  const sent = [];
  const scanPage = async (_t, url) => {
    if (url.endsWith('b')) throw new ThrottledError('Facebook tạm chặn vì thao tác quá nhanh');
    return { clips: [{ externalId: '1', publishedAt: at, views: 1, likes: 0, comments: 0 }], followers: 5, diag: diag() };
  };
  const r = await runScan({ api: okApi(sent), mode: 'date', date: '2026-12-01', log: () => {}, deps: { ...fakeBrowser, scanPage, throttleCooldownMs: 5 } });
  assert.equal(r.status, 'failed');
  assert.match(r.message, /Facebook chặn tạm 4 lần/);
  assert.deepEqual(sent, [1], 'Page A đã gửi được giữ');
});

test('v1.1.7: chạy song song nhưng Chi tiết lượt quét theo đúng thứ tự Page', async () => {
  const old = cfg.scanConcurrency;
  cfg.scanConcurrency = 3;
  try {
    const at = new Date(kpiWindow('2026-12-01').start.getTime() + 3600_000).toISOString();
    const pages5 = Array.from({ length: 5 }, (_, k) => ({ id: k + 1, name: `P${k + 1}`, url: `https://www.facebook.com/p${k + 1}` }));
    const scanPage = async (_t, url) => {
      await new Promise((r) => setTimeout(r, 60 - Number(url.slice(-1)) * 10));
      return { clips: [{ externalId: url.slice(-1), publishedAt: at, views: 1, likes: 0, comments: 0 }], followers: 5, diag: diag() };
    };
    const r = await runScan({ api: { ...okApi([]), listPages: async () => pages5 }, mode: 'date', date: '2026-12-01', log: () => {}, deps: { ...parallelBrowser([]), scanPage } });
    assert.deepEqual(r.pages.map((x) => x.fanpageId), [1, 2, 3, 4, 5]);
  } finally {
    cfg.scanConcurrency = old;
  }
});

test('v1.1.7: báo trạng thái quét song song - số tab, tab đang hoạt động, Page từng tab, kết thúc = null', async () => {
  const old = cfg.scanConcurrency;
  cfg.scanConcurrency = 2;
  try {
    const at = new Date(kpiWindow('2026-12-01').start.getTime() + 3600_000).toISOString();
    const pages4 = Array.from({ length: 4 }, (_, k) => ({ id: k + 1, name: `P${k + 1}`, url: `https://www.facebook.com/p${k + 1}` }));
    const states = [];
    const scanPage = async (_t, url) => {
      await new Promise((r) => setTimeout(r, 25));
      return { clips: [{ externalId: url.slice(-1), publishedAt: at, views: 1, likes: 0, comments: 0 }], followers: 5, diag: diag() };
    };
    await runScan({
      api: { ...okApi([]), listPages: async () => pages4 }, mode: 'date', date: '2026-12-01', log: () => {},
      onScanState: (st) => states.push(st && JSON.parse(JSON.stringify(st))),
      deps: { ...parallelBrowser([]), scanPage },
    });
    const live = states.filter(Boolean);
    assert.equal(states.at(-1), null, 'hết lượt -> null');
    assert.ok(live.every((x) => x.tabs === 2 && x.max === 2 && x.total === 4));
    assert.equal(Math.max(...live.map((x) => x.active)), 2, 'có lúc cả 2 tab cùng quét');
    const scanning = live.flatMap((x) => x.slots.filter((t) => t.page).map((t) => t.page));
    assert.deepEqual([...new Set(scanning)].sort(), ['P1', 'P2', 'P3', 'P4']);
    assert.equal(Math.max(...live.map((x) => x.done)), 4);
    assert.ok(live.some((x) => x.slots.every((t) => t.idle === 'done')), 'cuối lượt mọi tab xong');
  } finally {
    cfg.scanConcurrency = old;
  }
});

test('v1.1.7: lưu "mở tab mới sau mỗi N Page" (0 = tắt), ngoài 0-100 bị chặn ở giới hạn', () => {
  updateEnvFile({ TAB_RECYCLE_PAGES: 0 });
  assert.equal(cfg.tabRecyclePages, 0);
  updateEnvFile({ TAB_RECYCLE_PAGES: 12 });
  assert.equal(cfg.tabRecyclePages, 12);
  updateEnvFile({ TAB_RECYCLE_PAGES: 500 });
  assert.equal(cfg.tabRecyclePages, 100);
  fs.writeFileSync(process.env.AZ_BOT_ENV_FILE, '');
  reloadConfig();
});

test('v1.1.7: mở tab mới sau đúng N Page của mỗi tab', async () => {
  const oldC = cfg.scanConcurrency;
  const oldR = cfg.tabRecyclePages;
  cfg.scanConcurrency = 1;
  cfg.tabRecyclePages = 2;
  try {
    const at = new Date(kpiWindow('2026-12-01').start.getTime() + 3600_000).toISOString();
    const pages5 = Array.from({ length: 5 }, (_, k) => ({ id: k + 1, name: `P${k + 1}`, url: `https://www.facebook.com/p${k + 1}` }));
    const tabsUsed = [];
    const tabs = [];
    const scanPage = async (tab, url) => (tabsUsed.push(tab.id), { clips: [{ externalId: url.slice(-1), publishedAt: at, views: 1, likes: 0, comments: 0 }], followers: 5, diag: diag() });
    await runScan({ api: { ...okApi([]), listPages: async () => pages5 }, mode: 'date', date: '2026-12-01', log: () => {}, deps: { ...parallelBrowser(tabs), scanPage } });
    assert.deepEqual(tabsUsed, ['tab1', 'tab1', 'tab2', 'tab2', 'tab3'], 'Page 3 và 5 chạy trên tab mới');
  } finally {
    cfg.scanConcurrency = oldC;
    cfg.tabRecyclePages = oldR;
  }
});

test('v1.1.7: lỗi BẤT NGỜ ở 1 tab khi song song -> mọi tab dừng, runScan báo lỗi, KHÔNG để tab khác chạy mãi (CI windows treo)', async () => {
  const old = cfg.scanConcurrency;
  cfg.scanConcurrency = 2;
  try {
    const at = new Date(kpiWindow('2026-12-01').start.getTime() + 3600_000).toISOString();
    const pages6 = Array.from({ length: 6 }, (_, k) => ({ id: k + 1, name: `P${k + 1}`, url: `https://www.facebook.com/p${k + 1}` }));
    let calls = 0;
    let delays = 0;
    let blocked = false;
    const scanPage = async (_t, url) => {
      calls++;
      await new Promise((r) => setTimeout(r, 15));
      // Tab bị chặn tạm -> điều tốc còn 1 tab: tab 2 phải ĐỨNG CHỜ (đúng tình huống bị treo trước đây)
      if (!blocked && url.endsWith('p2')) {
        blocked = true;
        throw new ThrottledError('Facebook tạm chặn');
      }
      return { clips: [{ externalId: url.slice(-1), publishedAt: at, views: 1, likes: 0, comments: 0 }], followers: 5, diag: diag() };
    };
    // Lỗi bất ngờ trong tab 1 (vd ghi file bị Windows giữ) ở lần nghỉ thứ 2
    const pageDelay = async () => {
      if (++delays === 3) throw Object.assign(new Error('EPERM: operation not permitted, rename state.json'), { code: 'EPERM' });
    };
    const t0 = Date.now();
    await assert.rejects(
      runScan({ api: { ...okApi([]), listPages: async () => pages6 }, mode: 'date', date: '2026-12-01', log: () => {}, deps: { ...parallelBrowser([]), scanPage, pageDelay, throttleCooldownMs: 30 } }),
      /EPERM/,
    );
    assert.ok(Date.now() - t0 < 10_000, 'không treo');
    const after = calls;
    await new Promise((r) => setTimeout(r, 600));
    assert.equal(calls, after, 'không tab nào còn quét sau khi lượt đã báo lỗi');
  } finally {
    cfg.scanConcurrency = old;
  }
});

// ===== v1.1.8: trình duyệt chết giữa lượt =====
const { BrowserClosedError } = await import('./facebook.mjs');

test('v1.1.8: trình duyệt CHẾT giữa lượt (song song) -> mở lại trình duyệt, quét lại Page dở, KHÔNG Page nào bị đánh lỗi', async () => {
  const old = cfg.scanConcurrency;
  cfg.scanConcurrency = 2;
  try {
    const at = new Date(kpiWindow('2026-12-01').start.getTime() + 3600_000).toISOString();
    const pages8 = Array.from({ length: 8 }, (_, k) => ({ id: k + 1, name: `P${k + 1}`, url: `https://www.facebook.com/p${k + 1}` }));
    const sent = [];
    let dead = false;
    let opened = 0;
    let calls = 0;
    const deps = parallelBrowser([]);
    const ob = deps.openBrowser;
    deps.openBrowser = async () => ((dead = false), opened++, ob());
    const scanPage = async (_t, url) => {
      if (++calls === 4) dead = true; // trình duyệt sập khi đang quét Page thứ 4
      await new Promise((r) => setTimeout(r, 10));
      if (dead) throw new BrowserClosedError('Trình duyệt bị đóng / sập: page.goto: Target page, context or browser has been closed');
      return { clips: [{ externalId: url.slice(-1), publishedAt: at, views: 1, likes: 0, comments: 0 }], followers: 5, diag: diag() };
    };
    const logs = [];
    const r = await runScan({ api: { ...okApi(sent), listPages: async () => pages8 }, mode: 'date', date: '2026-12-01', log: (m) => logs.push(m), deps: { ...deps, scanPage } });
    assert.equal(opened, 2, 'mở lại trình duyệt 1 lần');
    assert.deepEqual([...sent].sort(), [1, 2, 3, 4, 5, 6, 7, 8]);
    assert.deepEqual(r.pagesFailed, []);
    assert.ok(logs.some((l) => /Mở lại trình duyệt \(lần 1\)/.test(l)));
  } finally {
    cfg.scanConcurrency = old;
  }
});

test('v1.1.8: lỗi "browser has been closed" dạng thô (chưa bọc) từ bước đọc link Page -> cũng mở lại trình duyệt', async () => {
  const at = new Date(kpiWindow('2026-12-01').start.getTime() + 3600_000).toISOString();
  let opened = 0;
  let thrown = false;
  const deps = { ...fakeBrowser, openBrowser: async () => (opened++, fakeBrowser.openBrowser()) };
  const pageUrl = async (_b, p) => {
    if (p.id === 2 && !thrown) {
      thrown = true;
      throw new Error('page.goto: Target page, context or browser has been closed');
    }
    return { url: p.url, fixed: null };
  };
  const sent = [];
  const scanPage = async () => ({ clips: [{ externalId: '1', publishedAt: at, views: 1, likes: 0, comments: 0 }], followers: 5, diag: diag() });
  const r = await runScan({ api: okApi(sent), mode: 'date', date: '2026-12-01', log: () => {}, deps: { ...deps, pageUrl, scanPage } });
  assert.equal(opened, 2);
  assert.deepEqual(sent, [1, 2]);
  assert.deepEqual(r.pagesFailed, []);
});

test('v1.1.8: 6 Page LIỀN lỗi -> mở lại trình duyệt 1 lần rồi quét tiếp (không đốt hết danh sách)', async () => {
  const at = new Date(kpiWindow('2026-12-01').start.getTime() + 3600_000).toISOString();
  const pages9 = Array.from({ length: 9 }, (_, k) => ({ id: k + 1, name: `P${k + 1}`, url: `https://www.facebook.com/p${k + 1}` }));
  let opened = 0;
  let broken = true;
  const deps = { ...fakeBrowser, openBrowser: async () => (opened++ > 0 && (broken = false), fakeBrowser.openBrowser()) };
  const scanPage = async (_t, url) => {
    if (broken) throw new Error('Không mở được tab Reels lẫn tab Video của Page');
    return { clips: [{ externalId: url.slice(-1), publishedAt: at, views: 1, likes: 0, comments: 0 }], followers: 5, diag: diag() };
  };
  const sent = [];
  const logs = [];
  const r = await runScan({ api: { ...okApi(sent), listPages: async () => pages9 }, mode: 'date', date: '2026-12-01', log: (m) => logs.push(m), deps: { ...deps, scanPage } });
  assert.equal(opened, 2);
  assert.equal(r.pagesFailed.length, 6);
  assert.deepEqual(sent, [7, 8, 9]);
  assert.ok(logs.some((l) => /6 Page liền lỗi -> mở lại trình duyệt/.test(l)));
});

test('v1.2.3: trình duyệt chết MÃI ở 1 Page -> mở lại 1 lần, sập lần 2 thì TẠM BỎ QUA Page (không ném lỗi cả lượt), Page khác vẫn gửi', async () => {
  let opened = 0;
  const at = new Date(kpiWindow('2026-12-01').start.getTime() + 3600_000).toISOString();
  const deps = { ...fakeBrowser, openBrowser: async () => (opened++, fakeBrowser.openBrowser()) };
  const scanPage = async (_t, url) => {
    if (url.endsWith('/a')) throw new BrowserClosedError('Trình duyệt bị đóng / sập');
    return { clips: [{ externalId: '1', publishedAt: at, views: 1, likes: 0, comments: 0 }], followers: 5, diag: diag() };
  };
  const sent = [];
  const logs = [];
  const r = await runScan({ api: okApi(sent), mode: 'date', date: '2026-12-01', log: (m) => logs.push(m), deps: { ...deps, scanPage } });
  assert.deepEqual(sent, [2], 'Page B vẫn gửi');
  assert.deepEqual(r.deferred.map((d) => d.id), [1]);
  assert.deepEqual(r.pagesFailed, ['A']);
  assert.equal(r.status, 'success');
  assert.ok(opened <= 3);
  assert.ok(logs.some((l) => /TẠM BỎ QUA "A" \(sập 2 lần\)/.test(l)));
  assert.match(r.message, /tạm bỏ qua 1 Page vì trình duyệt sập \(bot tự quét bù sau\): A/);
});

test('v1.2.3: 2 tab, trình duyệt sập -> GIẢM còn 1 tab cho phần còn lại của lượt, mọi Page vẫn gửi', async () => {
  const old = cfg.scanConcurrency;
  cfg.scanConcurrency = 2;
  try {
    const at = new Date(kpiWindow('2026-12-01').start.getTime() + 3600_000).toISOString();
    const pages6 = Array.from({ length: 6 }, (_, k) => ({ id: k + 1, name: `P${k + 1}`, url: `https://www.facebook.com/p${k + 1}` }));
    let dead = false;
    let calls = 0;
    let running = 0;
    let maxAfterCrash = 0;
    let crashed = false;
    const deps = parallelBrowser([]);
    const ob = deps.openBrowser;
    deps.openBrowser = async () => ((dead = false), ob());
    const scanPage = async (_t, url) => {
      running++;
      if (crashed) maxAfterCrash = Math.max(maxAfterCrash, running);
      if (++calls === 2) dead = true;
      await new Promise((r) => setTimeout(r, 10));
      running--;
      if (dead) {
        crashed = true;
        throw new BrowserClosedError('Trình duyệt bị đóng / sập: page.evaluate: Browser closed.');
      }
      return { clips: [{ externalId: url.slice(-1), publishedAt: at, views: 1, likes: 0, comments: 0 }], followers: 5, diag: diag() };
    };
    const sent = [];
    const logs = [];
    const r = await runScan({ api: { ...okApi(sent), listPages: async () => pages6 }, mode: 'date', date: '2026-12-01', log: (m) => logs.push(m), deps: { ...deps, scanPage } });
    assert.deepEqual([...sent].sort(), [1, 2, 3, 4, 5, 6]);
    assert.equal(r.deferred, undefined);
    assert.equal(maxAfterCrash, 1, 'sau khi sập chỉ còn 1 tab chạy');
    assert.ok(logs.some((l) => /giảm còn 1 tab cho phần còn lại của lượt/.test(l)));
  } finally {
    cfg.scanConcurrency = old;
  }
});

test('v1.2.3: 1 Page TREO (không bao giờ xong) -> quá giới hạn cứng thì bỏ qua Page đó, mở lại trình duyệt, quét tiếp', async () => {
  const at = new Date(kpiWindow('2026-12-01').start.getTime() + 3600_000).toISOString();
  let opened = 0;
  let closedBrowsers = 0;
  const deps = { ...fakeBrowser, openBrowser: async () => (opened++, { page: {}, close: async () => closedBrowsers++ }) };
  const scanPage = async (_t, url) => {
    if (url.endsWith('/a')) return new Promise(() => {}); // treo mãi như "Ngọc Luxury" 980 phút
    return { clips: [{ externalId: '1', publishedAt: at, views: 1, likes: 0, comments: 0 }], followers: 5, diag: diag() };
  };
  const sent = [];
  const logs = [];
  const r = await runScan({ api: okApi(sent), mode: 'date', date: '2026-12-01', log: (m) => logs.push(m), deps: { ...deps, scanPage, pageHangMs: 60 } });
  assert.deepEqual(sent, [2]);
  assert.equal(r.deferred[0].id, 1);
  assert.match(r.deferred[0].reason, /treo/);
  assert.equal(opened, 2, 'mở lại trình duyệt sau khi treo');
  assert.ok(closedBrowsers >= 2, 'đóng trình duyệt treo + trình duyệt cuối lượt');
  assert.ok(logs.some((l) => /treo quá/.test(l)));
});

test('v1.2.3: trình duyệt sập LIÊN TỤC -> tối đa 8 lần mở lại rồi DỪNG GỌN (không ném lỗi), Page chưa quét chuyển quét bù', async () => {
  let opened = 0;
  const deps = { ...fakeBrowser, openBrowser: async () => (opened++, fakeBrowser.openBrowser()) };
  const pages12 = Array.from({ length: 12 }, (_, k) => ({ id: k + 1, name: `P${k + 1}`, url: `https://www.facebook.com/p${k + 1}` }));
  const scanPage = async () => {
    throw new BrowserClosedError('Trình duyệt bị đóng / sập');
  };
  const sent = [];
  const logs = [];
  const r = await runScan({ api: { ...okApi(sent), listPages: async () => pages12 }, mode: 'date', date: '2026-12-01', log: (m) => logs.push(m), deps: { ...deps, scanPage } });
  assert.equal(opened, 9, 'mở lần đầu + 8 lần mở lại');
  assert.deepEqual(sent, []);
  assert.equal(r.deferred.length, 12, 'mọi Page chuyển quét bù');
  assert.equal(r.status, 'failed');
  assert.ok(logs.some((l) => /DỪNG lượt cho máy nghỉ/.test(l)));
});

test('v1.2.3: phiên Facebook hỏng (không phải sập) vẫn giữ giới hạn 3 lần mở lại rồi báo lỗi như cũ', async () => {
  const { NotLoggedInError } = await import('./facebook.mjs');
  let opened = 0;
  const deps = { ...fakeBrowser, openBrowser: async () => (opened++, fakeBrowser.openBrowser()) };
  const scanPage = async () => {
    throw new NotLoggedInError('Phiên lạ', 'weird');
  };
  await assert.rejects(runScan({ api: okApi([]), mode: 'date', date: '2026-12-01', log: () => {}, deps: { ...deps, scanPage } }), /Phiên lạ/);
  assert.equal(opened, 4);
});

test('v1.2.3: maxTabs=1 (quét bù Page bị bỏ qua) -> chỉ 1 tab dù cài 2', async () => {
  const old = cfg.scanConcurrency;
  cfg.scanConcurrency = 2;
  try {
    const at = new Date(kpiWindow('2026-12-01').start.getTime() + 3600_000).toISOString();
    let running = 0;
    let max = 0;
    const scanPage = async () => {
      max = Math.max(max, ++running);
      await new Promise((r) => setTimeout(r, 10));
      running--;
      return { clips: [{ externalId: '1', publishedAt: at, views: 1, likes: 0, comments: 0 }], followers: 5, diag: diag() };
    };
    await runScan({ api: okApi([]), mode: 'date', date: '2026-12-01', maxTabs: 1, log: () => {}, deps: { ...parallelBrowser([]), scanPage } });
    assert.equal(max, 1);
  } finally {
    cfg.scanConcurrency = old;
  }
});

test('v1.2.3: closeBrowserSafely - Chromium treo khi đóng -> giết tiến trình sau thời hạn', async () => {
  const { closeBrowserSafely } = await import('./run.mjs');
  let killed = null;
  const hung = { close: () => new Promise(() => {}), browser: { process: () => ({ kill: (sig) => (killed = sig) }) } };
  const t0 = Date.now();
  await closeBrowserSafely(hung, 30);
  assert.equal(killed, 'SIGKILL');
  assert.ok(Date.now() - t0 < 1000);
  let killed2 = false;
  await closeBrowserSafely({ close: async () => {}, browser: { process: () => ({ kill: () => (killed2 = true) }) } }, 30);
  assert.equal(killed2, false, 'đóng được bình thường thì không giết');
});

test('v1.1.8: số tab tối đa theo RAM máy (VPS 2 GB -> 1 tab)', async () => {
  const { tabCapForRam } = await import('./common.mjs');
  const GB = 1024 ** 3;
  assert.equal(tabCapForRam(2 * GB, false), 1);
  assert.equal(tabCapForRam(3.4 * GB, false), 1);
  assert.equal(tabCapForRam(4 * GB, false), 2);
  assert.equal(tabCapForRam(8 * GB, false), 3);
  assert.equal(tabCapForRam(2 * GB, true), 3, 'SCAN_IGNORE_RAM=1');
});

test('v1.1.8: cài 2 tab trên máy 2 GB -> chỉ chạy 1 tab, nhật ký báo rõ', async () => {
  const old = cfg.scanConcurrency;
  cfg.scanConcurrency = 2;
  try {
    const at = new Date(kpiWindow('2026-12-01').start.getTime() + 3600_000).toISOString();
    const pages4 = Array.from({ length: 4 }, (_, k) => ({ id: k + 1, name: `P${k + 1}`, url: `https://www.facebook.com/p${k + 1}` }));
    let running = 0;
    let maxRunning = 0;
    const scanPage = async (_t, url) => {
      maxRunning = Math.max(maxRunning, ++running);
      await new Promise((r) => setTimeout(r, 10));
      running--;
      return { clips: [{ externalId: url.slice(-1), publishedAt: at, views: 1, likes: 0, comments: 0 }], followers: 5, diag: diag() };
    };
    const logs = [];
    const r = await runScan({ api: { ...okApi([]), listPages: async () => pages4 }, mode: 'date', date: '2026-12-01', log: (m) => logs.push(m), deps: { ...parallelBrowser([]), tabCap: 1, scanPage } });
    assert.equal(r.pagesOk, 4);
    assert.equal(maxRunning, 1);
    assert.ok(logs.some((l) => /chỉ chạy 1 tab \(cài 2 tab\)/.test(l)));
    assert.ok(!logs.some((l) => /Quét song song/.test(l)));
  } finally {
    cfg.scanConcurrency = old;
  }
});

// ===== v1.1.9 =====
test('v1.1.9: bỏ quét bài viết khi 3 lần liền không có bài, quét lại sau 3 lượt bỏ, chỉ ở lượt hằng ngày', async () => {
  const { shouldSkipPosts, nextPostsHist } = await import('./run.mjs');
  assert.equal(shouldSkipPosts(null, 'morning'), false);
  assert.equal(shouldSkipPosts({ useless: 2, skips: 0 }, 'morning'), false);
  assert.equal(shouldSkipPosts({ useless: 3, skips: 0 }, 'morning'), true);
  assert.equal(shouldSkipPosts({ useless: 3, skips: 2 }, 'evening'), true);
  assert.equal(shouldSkipPosts({ useless: 3, skips: 3 }, 'morning'), false, 'tới lượt quét lại');
  for (const m of ['weekly', 'date', 'range', 'page', 'newpages']) assert.equal(shouldSkipPosts({ useless: 9, skips: 0 }, m), false, m);
  const d = (posts) => ({ posts });
  assert.deepEqual(nextPostsHist(null, d({ enabled: true, inWindow: 0 })), { useless: 1, skips: 0 });
  assert.deepEqual(nextPostsHist({ useless: 5, skips: 0 }, d({ enabled: true, inWindow: 1 })), { useless: 0, skips: 0 }, 'có bài -> về 0');
  assert.deepEqual(nextPostsHist({ useless: 3, skips: 1 }, d({ enabled: true, skipped: 'auto' })), { useless: 3, skips: 2 });
  assert.deepEqual(nextPostsHist({ useless: 3, skips: 3 }, d({ enabled: true, inWindow: 0 })), { useless: 4, skips: 0 });
  assert.deepEqual(nextPostsHist({ useless: 2, skips: 0 }, d({ enabled: true, error: 'Timeout' })), { useless: 2, skips: 0 }, 'lỗi -> giữ nguyên');
});

test('v1.1.9: Page bỏ quét bài viết -> runScan truyền skipPosts, gửi chế độ cập nhật (không xoá bài viết đã có)', async () => {
  const { writeState } = await import('./common.mjs');
  writeState({ postsHist: { 1: { useless: 5, skips: 0 }, 2: { useless: 1, skips: 0 } } });
  const at = new Date(kpiWindow(kpiDateOf(new Date())).start.getTime() + 60_000).toISOString();
  const got = {};
  const payloads = [];
  const api = { ...okApi([]), ingest: async (pl) => (payloads.push(pl), { isFinal: true, pages: [{ fanpageId: pl.pages[0].fanpageId, clips: 1 }] }) };
  const scanPage = async (_t, url, _f, _to, opts) => {
    const id = url.endsWith('a') ? 1 : 2;
    got[id] = opts.skipPosts;
    const skipped = opts.skipPosts;
    return { clips: [{ externalId: String(id), publishedAt: at, views: 1, likes: 0, comments: 0 }], followers: 5, diag: diag({ partial: skipped || undefined, posts: skipped ? { enabled: true, skipped: 'auto' } : { enabled: true, inWindow: 0 } }) };
  };
  const logs = [];
  await runScan({ api, mode: 'today', log: (m) => logs.push(m), deps: { ...fakeBrowser, scanPage } });
  assert.deepEqual(got, { 1: true, 2: false });
  assert.equal(payloads.find((p) => p.pages[0].fanpageId === 1).mode, 'merge');
  assert.equal(payloads.find((p) => p.pages[0].fanpageId === 2).mode, undefined);
  assert.ok(logs.some((l) => /bỏ qua phần không cần quét -> gửi chế độ cập nhật/.test(l)));
  assert.deepEqual(readState().postsHist[1], { useless: 5, skips: 1 });
  assert.deepEqual(readState().postsHist[2], { useless: 2, skips: 0 });
});

test('v1.2.0: 2 tab - tab 1 hết việc rồi Page cuối ở tab 2 bị chặn tạm -> tab 2 tự quét lại (trước: chờ tab 1 đã thoát, TREO cả lượt)', async () => {
  const { writeState } = await import('./common.mjs');
  writeState({ pageDurations: {} }); // thứ tự Page cố định: tab 1 lấy P1 (nhanh), tab 2 lấy P2 (chậm, bị chặn lần đầu)
  const old = cfg.scanConcurrency;
  cfg.scanConcurrency = 2;
  try {
    const at = new Date(kpiWindow('2026-12-01').start.getTime() + 3600_000).toISOString();
    const pages2 = [
      { id: 1, name: 'P1', url: 'https://www.facebook.com/p1' },
      { id: 2, name: 'P2', url: 'https://www.facebook.com/p2' },
    ];
    let blocked = 0;
    const scanPage = async (_tab, url) => {
      const slow = url.endsWith('p2');
      await new Promise((r) => setTimeout(r, slow ? 150 : 10));
      if (slow && !blocked++) throw new ThrottledError('Facebook tạm chặn vì thao tác quá nhanh');
      return { clips: [{ externalId: url.slice(-1), publishedAt: at, views: 1, likes: 0, comments: 0 }], followers: 5, diag: diag() };
    };
    const sent = [];
    const run = runScan({
      api: { ...okApi(sent), listPages: async () => pages2 }, mode: 'date', date: '2026-12-01', log: () => {},
      deps: { ...parallelBrowser([]), scanPage, throttleCooldownMs: 50 },
    });
    let timer;
    const hung = new Promise((r) => (timer = setTimeout(() => r('TREO'), 8000)));
    const r = await Promise.race([run, hung]);
    clearTimeout(timer);
    assert.notEqual(r, 'TREO', 'lượt quét bị treo');
    assert.equal(r.pagesOk, 2);
    assert.deepEqual([...sent].sort(), [1, 2]);
  } finally {
    cfg.scanConcurrency = old;
  }
});

test('v1.1.9+: hết hàng đợi -> hỏi lại web; máy khác vừa tắt thì web dồn thêm Page -> quét nốt trong cùng lượt', async () => {
  const at = new Date(kpiWindow('2026-12-01').start.getTime() + 3600_000).toISOString();
  const mine = [
    { id: 1, name: 'A', url: 'https://www.facebook.com/a' },
    { id: 2, name: 'B', url: 'https://www.facebook.com/b' },
  ];
  const dead = [{ id: 3, name: 'C (của máy vừa tắt)', url: 'https://www.facebook.com/c' }];
  let calls = 0;
  const scanned = [];
  const sent = [];
  const logs = [];
  const api = { ...okApi(sent), listPages: async () => (++calls === 1 ? mine : [...mine, ...dead]) };
  const scanPage = async (_t, url) => {
    scanned.push(url.slice(-1));
    return { clips: [{ externalId: url.slice(-1), publishedAt: at, views: 1, likes: 0, comments: 0 }], followers: 5, diag: diag() };
  };
  const r = await runScan({ api, mode: 'date', date: '2026-12-01', log: (m) => logs.push(m), deps: { ...fakeBrowser, scanPage } });
  assert.deepEqual(scanned, ['a', 'b', 'c']);
  assert.deepEqual([...sent].sort(), [1, 2, 3]);
  assert.equal(r.pagesOk, 3);
  assert.equal(calls, 3, 'đầu lượt + hỏi lại 2 lần (lần 2 không có gì mới -> xong)');
  assert.ok(logs.some((l) => /Web dồn thêm 1 Page cho máy này/.test(l)));
  // Quét 1 Page: không hỏi lại.
  calls = 0;
  await runScan({ api, mode: 'page', pageIds: [1], log: () => {}, deps: { ...fakeBrowser, scanPage } });
  assert.equal(calls, 1);
});

test('v1.2.1: KHÔNG QUÉT BỪA - lượt sáng hỏi web, bỏ Page đã chốt đủ, chỉ quét Page còn thiếu; tất cả đủ -> không quét, dời mốc', async () => {
  const { writeState } = await import('./common.mjs');
  const today = kpiDateOf(new Date());
  const y = addDays(today, -1);
  writeState({ lastSentFinal: addDays(today, -2) });
  const at = new Date(kpiWindow(y).start.getTime() + 3600_000).toISOString();
  const scanned = [];
  const sent = [];
  const logs = [];
  let asked = null;
  const api = { ...okApi(sent), finalStatus: async (dates) => ((asked = dates), { [y]: { final: [1], provisional: [2] } }) };
  const scanPage = async (_t, url) => (scanned.push(url.slice(-1)), { clips: [{ externalId: url.slice(-1), publishedAt: at, views: 1, likes: 0, comments: 0 }], followers: 5, diag: diag() });
  const r = await runScan({ api, mode: 'catchup', log: (m) => logs.push(m), deps: { ...fakeBrowser, scanPage } });
  assert.deepEqual(asked, [y]);
  assert.deepEqual(scanned, ['b'], 'Page A đã chốt -> không quét; Page B mới tạm tính -> quét');
  assert.deepEqual(sent, [2]);
  assert.equal(r.alreadyDone, 1);
  assert.match(r.message, /bỏ qua 1 Page đã đủ số liệu chốt/);
  assert.equal(readState().lastSentFinal, y);
  // Mọi Page đã chốt -> không mở trình duyệt, dời mốc (lượt sáng không chạy lại mỗi giờ).
  writeState({ lastSentFinal: addDays(today, -2) });
  scanned.length = 0;
  let opened = 0;
  const api2 = { ...okApi([]), finalStatus: async () => ({ [y]: { final: [1, 2], provisional: [] } }) };
  const r2 = await runScan({ api: api2, mode: 'catchup', log: () => {}, deps: { ...fakeBrowser, openBrowser: async (...a) => (opened++, fakeBrowser.openBrowser(...a)), scanPage } });
  assert.equal(opened, 0);
  assert.deepEqual(scanned, []);
  assert.equal(r2.status, 'success');
  assert.match(r2.message, /Mọi Page đã có số liệu chốt/);
  assert.equal(readState().lastSentFinal, y);
  // Backend cũ (404 -> null) -> quét như cũ.
  writeState({ lastSentFinal: addDays(today, -2) });
  scanned.length = 0;
  await runScan({ api: { ...okApi([]), finalStatus: async () => null }, mode: 'catchup', log: () => {}, deps: { ...fakeBrowser, scanPage } });
  assert.deepEqual(scanned.sort(), ['a', 'b']);
});

test('v1.2.1: quét lại ngày - Bổ sung gửi chế độ cập nhật + follower riêng; Chỉ Page còn thiếu bỏ Page đã chốt; Ghi đè như cũ', async () => {
  const y = addDays(kpiDateOf(new Date()), -1);
  const at = new Date(kpiWindow(y).start.getTime() + 3600_000).toISOString();
  const scanPage = async (_t, url) => ({ clips: [{ externalId: url.slice(-1), publishedAt: at, views: 1, likes: 0, comments: 0 }], followers: 7, diag: diag() });
  const mk = () => {
    const payloads = [];
    const followers = [];
    return {
      payloads,
      followers,
      api: {
        ...okApi([]),
        finalStatus: async () => ({ [y]: { final: [1], provisional: [] } }),
        ingest: async (pl) => (payloads.push(pl), { isFinal: true, pages: [{ fanpageId: pl.pages[0].fanpageId, clips: 1 }] }),
        sendFollowers: async (b) => (followers.push(b), { followers: 'ok' }),
      },
    };
  };
  const m = mk();
  await runScan({ api: m.api, mode: 'date', date: y, write: 'merge', log: () => {}, deps: { ...fakeBrowser, scanPage } });
  assert.equal(m.payloads.length, 2);
  assert.ok(m.payloads.every((p) => p.mode === 'merge'));
  assert.equal(m.followers.length, 2, 'chế độ cập nhật không ghi follower -> gửi riêng');
  const x = mk();
  await runScan({ api: x.api, mode: 'date', date: y, write: 'missing', log: () => {}, deps: { ...fakeBrowser, scanPage } });
  assert.deepEqual(x.payloads.map((p) => p.pages[0].fanpageId), [2]);
  assert.equal(x.payloads[0].mode, undefined, 'Page còn thiếu ghi như thường');
  const g = mk();
  await runScan({ api: g.api, mode: 'date', date: y, log: () => {}, deps: { ...fakeBrowser, scanPage } });
  assert.deepEqual(g.payloads.map((p) => p.pages[0].fanpageId).sort(), [1, 2], 'Ghi đè: không hỏi web, quét mọi Page');
});
