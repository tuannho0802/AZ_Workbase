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
