import assert from 'node:assert/strict';
import http from 'node:http';
import { test } from 'node:test';
import { createApi, normalizeApiUrl } from './api.mjs';

test('normalizeApiUrl tự thêm /api khi chỉ dán domain, giữ nguyên khi đã có', () => {
  assert.deepEqual(normalizeApiUrl('https://be.example.com'), {
    base: 'https://be.example.com/api',
    warning: 'AZ_API_URL thiếu "/api" ở cuối, bot tự dùng https://be.example.com/api',
  });
  assert.equal(normalizeApiUrl('https://be.example.com/api/').base, 'https://be.example.com/api');
  assert.equal(normalizeApiUrl('http://localhost:3001/api').warning, null);
});

/** Server giả lập các kiểu lỗi cấu hình hay gặp để kiểm tra lời khuyên sửa lỗi. */
async function withServer(handler, fn) {
  const srv = http.createServer(handler);
  await new Promise((r) => srv.listen(0, r));
  try {
    await fn(`http://127.0.0.1:${srv.address().port}/api`);
  } finally {
    srv.close();
  }
}

test('trỏ nhầm domain frontend (trả HTML) -> báo rõ phải dùng domain backend', async () => {
  await withServer(
    (req, res) => {
      res.writeHead(404, { 'content-type': 'text/html' });
      res.end('<!DOCTYPE html><html>Next.js 404</html>');
    },
    async (base) => {
      await assert.rejects(createApi(base, 's').listPages(), /domain FRONTEND/);
    },
  );
});

test('Vercel Firewall trả trang thử thách HTML -> báo rõ bị Firewall chặn (không phải domain frontend)', async () => {
  await withServer(
    (req, res) => {
      res.writeHead(403, { 'content-type': 'text/html', 'x-vercel-mitigated': 'challenge' });
      res.end('<!DOCTYPE html><html><head><title>Vercel Security Checkpoint</title></head></html>');
    },
    async (base) => {
      await assert.rejects(createApi(base, 's').listPages(), /Vercel Firewall/);
    },
  );
});

test('trang HTML không rõ nguồn -> kèm mã HTTP + tiêu đề trang để chẩn đoán', async () => {
  await withServer(
    (req, res) => {
      res.writeHead(502, { 'content-type': 'text/html' });
      res.end('<html><head><title>Proxy Error</title></head></html>');
    },
    async (base) => {
      await assert.rejects(createApi(base, 's').listPages(), /HTTP 502, trang "Proxy Error"/);
    },
  );
});

test('sai secret -> 401 có hướng dẫn; đúng -> trả dữ liệu + gửi header x-bot-secret', async () => {
  await withServer(
    (req, res) => {
      const okSecret = req.headers['x-bot-secret'] === 'dung';
      res.writeHead(okSecret ? 200 : 401, { 'content-type': 'application/json' });
      res.end(JSON.stringify(okSecret ? { pages: [{ id: 1, name: 'A', url: 'https://facebook.com/a' }] } : { message: 'Secret không hợp lệ.' }));
    },
    async (base) => {
      await assert.rejects(createApi(base, 'sai').listPages(), /KHÁC với giá trị trên backend/);
      assert.equal((await createApi(base, 'dung').listPages()).length, 1);
    },
  );
});

test('backend chưa đặt FANPAGE_KPI_BOT_SECRET (503) -> không thử lại, báo cách đặt env Vercel', async () => {
  let calls = 0;
  await withServer(
    (req, res) => {
      calls++;
      res.writeHead(503, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ message: 'FANPAGE_KPI_BOT_SECRET chưa được cấu hình trên server.' }));
    },
    async (base) => {
      await assert.rejects(createApi(base, 'x').ping(), /Environment Variables/);
    },
  );
  assert.equal(calls, 1);
});

test('backend Vercel cold start trả 504 lần đầu -> tự thử lại và thành công', async () => {
  let calls = 0;
  await withServer(
    (req, res) => {
      calls++;
      res.writeHead(calls === 1 ? 504 : 200, { 'content-type': 'application/json' });
      res.end(JSON.stringify(calls === 1 ? { message: 'timeout' } : { ok: true }));
    },
    async (base) => {
      assert.deepEqual(await createApi(base, 'x').ping(), { ok: true });
    },
  );
  assert.equal(calls, 2);
});

test('backend bản cũ từ chối runId / pages / logs -> tự gửi lại bản rút gọn', async () => {
  const bodies = [];
  await withServer(
    (req, res) => {
      let raw = '';
      req.on('data', (c) => (raw += c));
      req.on('end', () => {
        const body = JSON.parse(raw);
        bodies.push(body);
        const extra = ['runId', 'pages', 'logs'].filter((f) => f in body && (f !== 'pages' || req.url.includes('/finish')));
        res.writeHead(extra.length ? 400 : 200, { 'content-type': 'application/json' });
        res.end(JSON.stringify(extra.length ? { message: extra.map((f) => `property ${f} should not exist`) } : { ok: true, isFinal: true, pages: [] }));
      });
    },
    async (base) => {
      const api = createApi(base, 'x');
      await api.ingest({ date: '2026-11-30', pages: [], runId: 'abc' });
      await api.finishRun('abc', { status: 'success', pages: [{ fanpageId: 1 }], logs: [{ at: 'x', msg: 'y' }] });
    },
  );
  assert.equal(bodies.length, 4);
  assert.equal('runId' in bodies[1], false);
  assert.deepEqual(Object.keys(bodies[3]), ['status']);
});

test('v1.0.7: backend chưa có dấu Page -> bỏ noReels / firstReelDate, vẫn giữ Chi tiết từng Page', async () => {
  const bodies = [];
  await withServer(
    (req, res) => {
      let raw = '';
      req.on('data', (c) => (raw += c));
      req.on('end', () => {
        const body = JSON.parse(raw);
        bodies.push(body);
        const bad = (body.pages ?? []).some((p) => 'noReels' in p || 'firstReelDate' in p);
        res.writeHead(bad ? 400 : 200, { 'content-type': 'application/json' });
        res.end(JSON.stringify(bad ? { message: ['pages.0.property noReels should not exist'] } : { ok: true }));
      });
    },
    async (base) => {
      const api = createApi(base, 'x');
      await api.finishRun('abc', { status: 'success', pages: [{ fanpageId: 1, ok: false, noReels: true, skipped: true }] });
      await api.finishRun('abd', { status: 'success', pages: [{ fanpageId: 2, ok: true, firstReelDate: '2026-12-05' }] });
    },
  );
  assert.equal(bodies.length, 3);
  assert.deepEqual(bodies[1].pages, [{ fanpageId: 1, ok: false }]);
  assert.deepEqual(bodies[2].pages, [{ fanpageId: 2, ok: true }]);
});

// ===== Kết nối bot <-> backend: các trường hợp lỗi (10/12/2026) =====
const fast = { retryDelayMs: 5, timeoutMs: 2000 };
const json = (res, status, body) => {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(body));
};
const readBody = (req) => new Promise((r) => { let raw = ''; req.on('data', (c) => (raw += c)); req.on('end', () => r(raw ? JSON.parse(raw) : {})); });

test('400 dữ liệu sai -> KHÔNG thử lại, báo đúng lý do backend trả', async () => {
  let calls = 0;
  await withServer(
    (req, res) => (calls++, json(res, 400, { statusCode: 400, message: ['pages.0.clips.0.views must not be less than 0'] })),
    async (base) => {
      await assert.rejects(createApi(base, 'x', fast).ingest({ date: '2026-12-08', pages: [] }), (e) => e.status === 400 && !e.retryable && /Dữ liệu bị từ chối: pages\.0\.clips\.0\.views/.test(e.message));
    },
  );
  assert.equal(calls, 1);
});

test('502 / 503 / 504 liên tục -> thử đủ 3 lần rồi mới báo lỗi', async () => {
  let calls = 0;
  await withServer(
    (req, res) => (calls++, json(res, 502, { message: 'Bad gateway' })),
    async (base) => {
      await assert.rejects(createApi(base, 'x', fast).listPages(), (e) => e.status === 502 && e.retryable);
    },
  );
  assert.equal(calls, 3);
});

test('backend chưa bật (ECONNREFUSED) -> thử lại 3 lần, gợi ý bật backend', async () => {
  const srv = http.createServer();
  await new Promise((r) => srv.listen(0, r));
  const port = srv.address().port;
  await new Promise((r) => srv.close(r)); // cổng trống -> từ chối kết nối
  const t0 = Date.now();
  await assert.rejects(createApi(`http://127.0.0.1:${port}/api`, 'x', fast).ping(), (e) => /ECONNREFUSED/.test(e.message) && /backend đã bật chưa/.test(e.message));
  assert.ok(Date.now() - t0 < 5000);
});

test('backend treo không trả lời -> hết thời gian chờ thì báo "phản hồi quá chậm" (không treo bot)', async () => {
  await withServer(
    () => {}, // không bao giờ trả lời
    async (base) => {
      await assert.rejects(createApi(base, 'x', { retryDelayMs: 5, timeoutMs: 300 }).ping(), (e) => /quá chậm/.test(e.message));
    },
  );
});

test('200 nhưng thân không phải JSON (proxy / trang lỗi) -> báo lỗi rõ, không coi là thành công', async () => {
  await withServer(
    (req, res) => (res.writeHead(200, { 'content-type': 'text/plain' }), res.end('OK from proxy')),
    async (base) => {
      await assert.rejects(createApi(base, 'x', fast).ping(), (e) => /lỗi 200: OK from proxy/.test(e.message));
    },
  );
});

test('backend cũ chưa nhận `kind` (bài viết) -> gửi lại không kèm kind; chế độ merge KHÔNG bị hạ cấp bỏ `shares`', async () => {
  const bodies = [];
  await withServer(
    async (req, res) => {
      const b = await readBody(req);
      bodies.push(b);
      const clips = b.pages[0].clips;
      if (clips.some((c) => 'kind' in c)) return json(res, 400, { message: ['pages.0.clips.0.property kind should not exist'] });
      if (clips.some((c) => 'shares' in c)) return json(res, 400, { message: ['pages.0.clips.0.property shares should not exist'] });
      json(res, 200, { isFinal: true, pages: [] });
    },
    async (base) => {
      const api = createApi(base, 'x', fast);
      const clip = { externalId: '1', publishedAt: '2026-12-08T05:00:00Z', views: 0, likes: 1, comments: 0, shares: 1, kind: 'post' };
      // replace: bỏ kind rồi bỏ shares -> thành công
      await api.ingest({ date: '2026-12-08', pages: [{ fanpageId: 1, clips: [clip] }] });
      assert.deepEqual(Object.keys(bodies.at(-1).pages[0].clips[0]).sort(), ['comments', 'externalId', 'likes', 'publishedAt', 'views']);
      // merge: backend cũ sẽ ghi đè cả ngày -> KHÔNG gửi bản hạ cấp, báo lỗi để người dùng cập nhật backend
      bodies.length = 0;
      await assert.rejects(api.ingest({ date: '2026-12-08', mode: 'merge', pages: [{ fanpageId: 1, clips: [clip] }] }), /shares should not exist/);
      assert.ok(bodies.every((b) => b.pages[0].clips.every((c) => 'shares' in c)));
    },
  );
});

test('heartbeat: backend cũ từ chối field mới -> bỏ field đó, NHỚ cho các lần sau', async () => {
  const bodies = [];
  await withServer(
    async (req, res) => {
      const b = await readBody(req);
      bodies.push(b);
      if ('progress' in b) return json(res, 400, { message: ['property progress should not exist'] });
      json(res, 200, { job: null });
    },
    async (base) => {
      const api = createApi(base, 'x', fast);
      const hb = { status: 'running', host: 'h', version: '1.1.5', progress: { done: 1, total: 37 } };
      assert.deepEqual(await api.heartbeat(hb), { job: null });
      await api.heartbeat(hb);
    },
  );
  assert.equal(bodies.length, 3, 'lần 1: gửi + gửi lại; lần 2: gửi thẳng bản đã bỏ field');
  assert.equal('progress' in bodies[2], false);
});

test('báo TẮT bot: backend cũ chưa biết trạng thái "stopped" -> gửi lại "idle"', async () => {
  const statuses = [];
  await withServer(
    async (req, res) => {
      const b = await readBody(req);
      statuses.push(b.status);
      b.status === 'stopped' ? json(res, 400, { message: ['status must be one of the following values: idle, running'] }) : json(res, 200, { ok: true });
    },
    async (base) => {
      await createApi(base, 'x', fast).reportStopped({ status: 'idle', host: 'h', version: '1.1.5' });
    },
  );
  assert.deepEqual(statuses, ['stopped', 'idle']);
});

test('sửa link chia sẻ: backend cũ chưa có API (404) -> không lỗi, báo cần deploy backend', async () => {
  await withServer(
    (req, res) => json(res, 404, { message: 'Cannot POST /api/fanpage-kpi-bot/page-url' }),
    async (base) => {
      const r = await createApi(base, 'x', fast).fixPageUrl({ fanpageId: 1, from: 'a', url: 'b' });
      assert.equal(r.updated, false);
      assert.match(r.reason, /deploy backend mới/);
    },
  );
});

test('chờ tín hiệu (long-poll) bị huỷ -> lỗi "đã huỷ", không thử lại', async () => {
  let calls = 0;
  await withServer(
    () => calls++, // giữ kết nối
    async (base) => {
      const ac = new AbortController();
      setTimeout(() => ac.abort(), 100);
      await assert.rejects(createApi(base, 'x', fast).wait({ status: 'idle', host: 'h', version: '1.1.5' }, 5, ac.signal), (e) => e.status === 0 && /đã huỷ/.test(e.message));
    },
  );
  assert.equal(calls, 1);
});

test('v1.1.7: DB khoá chết khi nhiều tab gửi cùng lúc (500 Deadlock) -> gửi lại, thành công', async () => {
  let calls = 0;
  await withServer(
    (req, res) => (++calls === 1 ? json(res, 500, { message: 'ER_LOCK_DEADLOCK: Deadlock found when trying to get lock; try restarting transaction' }) : json(res, 200, { isFinal: true, pages: [] })),
    async (base) => {
      assert.deepEqual(await createApi(base, 'x', fast).ingest({ date: '2026-12-08', pages: [] }), { isFinal: true, pages: [] });
    },
  );
  assert.equal(calls, 2);
});

test('v1.1.7: lỗi 500 khác (không phải khoá chết) -> không gửi lại', async () => {
  let calls = 0;
  await withServer(
    (req, res) => (calls++, json(res, 500, { message: 'Internal server error' })),
    async (base) => {
      await assert.rejects(createApi(base, 'x', fast).ingest({ date: '2026-12-08', pages: [] }), (e) => e.status === 500);
    },
  );
  assert.equal(calls, 1);
});

test('v1.1.9 nhiều máy: gửi mã máy (query + body), nhận phần Page; backend cũ từ chối field lạ -> tự bỏ, vẫn chạy', async () => {
  const seen = [];
  let old = true;
  const OLD_FIELDS = ['agentId', 'agentName', 'agentNameAt', 'tabs', 'ignoreRam'];
  await withServer(
    (req, res) => {
      let raw = '';
      req.on('data', (c) => (raw += c));
      req.on('end', () => {
        const body = raw ? JSON.parse(raw) : null;
        seen.push({ url: req.url, body });
        const send = (code, obj) => (res.writeHead(code, { 'content-type': 'application/json' }), res.end(JSON.stringify(obj)));
        const extra = body ? OLD_FIELDS.filter((f) => f in body) : [];
        if (old && extra.length) return send(400, { message: extra.map((f) => `property ${f} should not exist`) });
        if (req.url.startsWith('/api/fanpage-kpi-bot/pages')) return send(200, { pages: [{ id: 1 }], ...(old ? {} : { scope: { agentId: 'abcd1234', count: 1, total: 2 } }) });
        if (req.url === '/api/fanpage-kpi-bot/runs') return send(200, { id: 'r1' });
        return send(200, { job: null, ...(old ? {} : { agent: { id: 'abcd1234', name: 'A4' } }) });
      });
    },
    async (base) => {
      const scopes = [];
      const api = createApi(base, 's', { agentId: () => 'abcd1234', onScope: (s) => scopes.push(s), retryDelayMs: 1 });
      // Backend cũ: bỏ qua query lạ, từ chối field lạ trong body -> gửi lại không kèm.
      assert.deepEqual(await api.listPages(), [{ id: 1 }]);
      assert.equal(seen.at(-1).url, '/api/fanpage-kpi-bot/pages?agentId=abcd1234');
      assert.equal(await api.startRun({ source: 'schedule', mode: 'catchup' }), 'r1');
      assert.equal(seen.at(-1).body.agentId, undefined);
      assert.equal(seen.at(-2).body.agentId, 'abcd1234');
      await api.heartbeat({ status: 'idle', agentId: 'abcd1234', agentName: 'A4', tabs: 3, ignoreRam: true });
      assert.deepEqual(Object.keys(seen.at(-1).body), ['status']);
      await api.coverage({ days: 30 });
      assert.equal(seen.at(-1).url, '/api/fanpage-kpi-bot/coverage?days=30&agentId=abcd1234');
      // Backend mới: nhận phần Page.
      old = false;
      await api.listPages();
      assert.deepEqual(scopes, [null, { agentId: 'abcd1234', count: 1, total: 2 }]);
      // Không có mã máy (bot cũ / test) -> đường dẫn như cũ.
      await createApi(base, 's').listPages();
      assert.equal(seen.at(-1).url, '/api/fanpage-kpi-bot/pages');
    },
  );
});

test('bắt đầu lượt: thử lại sau timeout gửi CÙNG requestKey (web trả lại lượt cũ, không tạo lượt trùng)', async () => {
  const keys = [];
  await withServer(
    (req, res) => {
      let raw = '';
      req.on('data', (c) => (raw += c));
      req.on('end', () => {
        keys.push(JSON.parse(raw).requestKey);
        const reply = () => (res.writeHead(200, { 'content-type': 'application/json' }), res.end(JSON.stringify({ id: 'r1' })));
        // Lần đầu: web đã ghi nhưng trả lời chậm quá thời gian chờ của bot.
        if (keys.length === 1) setTimeout(reply, 400);
        else reply();
      });
    },
    async (base) => {
      const api = createApi(base, 's', { timeoutMs: 150, retryDelayMs: 1 });
      assert.equal(await api.startRun({ source: 'schedule', mode: 'today' }), 'r1');
      assert.equal(keys.length, 2);
      assert.ok(keys[0]);
      assert.equal(keys[1], keys[0]);
      // Lượt mới -> mã mới.
      await api.startRun({ source: 'schedule', mode: 'today' });
      assert.notEqual(keys[2], keys[0]);
    },
  );
});
