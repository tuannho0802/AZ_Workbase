import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

// Dữ liệu (state.json) ra thư mục tạm - phải đặt TRƯỚC khi nạp module bot.
process.env.AZ_BOT_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'bot-run-'));
process.env.AZ_BOT_ENV_FILE = path.join(process.env.AZ_BOT_DATA, 'bot.env');
const { runScan, zeroClipHint } = await import('./run.mjs');
const { kpiWindow } = await import('./kpi-time.mjs');
const { readState } = await import('./common.mjs');
const { describeDiag } = await import('./facebook.mjs');

const diag = (over = {}) => ({ tabs: [{ tab: 'reels', listed: 4 }, { tab: 'videos', listed: 0 }], opened: 4, inWindow: 1, older: 3, newer: 0, noPublishTime: 0, readErrors: 0, ...over });
const fakeBrowser = { openBrowser: async () => ({ page: {}, close: async () => {} }) };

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
  const scanPage = async () => ({ clips: [], followers: null, diag: diag({ tabs: [{ tab: 'reels', listed: 0 }, { tab: 'videos', listed: 0 }], opened: 0, inWindow: 0, older: 0 }) });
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
