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
