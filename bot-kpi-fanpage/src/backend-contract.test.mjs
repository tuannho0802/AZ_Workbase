import assert from 'node:assert/strict';
import http from 'node:http';
import { test } from 'node:test';
import { createApi } from './api.mjs';
import { checkBackendContract } from './backend-contract.mjs';

async function withServer(handler, fn) {
  const srv = http.createServer(handler);
  await new Promise((r) => srv.listen(0, r));
  try {
    return await fn(createApi(`http://127.0.0.1:${srv.address().port}/api`, 'x', { retryDelayMs: 5, timeoutMs: 2000 }));
  } finally {
    srv.close();
  }
}
const json = (res, status, body) => (res.writeHead(status, { 'content-type': 'application/json' }), res.end(JSON.stringify(body)));
const now = new Date('2026-12-10T05:00:00Z');
const levels = (rows) => Object.fromEntries(rows.map((r) => [r.name.split(' (')[0], r.level]));

/** Backend mới: đọc OK, dữ liệu sai -> 400 đúng lý do. `writes` đếm request ghi THÀNH CÔNG (phải = 0). */
function newBackend(writes) {
  return (req, res) => {
    const u = req.url;
    if (u.startsWith('/api/fanpage-kpi-bot/coverage')) return json(res, 200, { total: 37, pages: [] });
    if (u.startsWith('/api/fanpage-kpi-bot/follower-watch')) return json(res, 200, { items: [] });
    if (u.startsWith('/api/fanpage-kpi-bot/backfill-targets')) return json(res, 200, { pages: [{ items: [1, 2] }] });
    if (u.endsWith('/ingest')) return json(res, 400, { message: 'Ngày KPI chưa bắt đầu' });
    if (u.endsWith('/followers')) return json(res, 400, { message: ['fanpageId must not be less than 1', 'followers must not be less than 0'] });
    if (u.endsWith('/page-url')) return json(res, 400, { message: ['fanpageId must not be less than 1', 'url should not be empty'] });
    if (u.includes('/finish')) return json(res, 404, { message: 'Không thấy lượt chạy kiem-tra' });
    writes.n++;
    json(res, 200, { ok: true });
  };
}

test('backend mới: mọi API bot dùng đều OK, không ghi gì', async () => {
  const writes = { n: 0 };
  const rows = await withServer(newBackend(writes), (api) => checkBackendContract(api, { now }));
  assert.equal(rows.length, 7);
  assert.deepEqual([...new Set(rows.map((r) => r.level))], ['ok'], JSON.stringify(rows));
  assert.match(rows[2].name, /2026-12-09/, 'quét bù hỏi ngày KPI hôm qua');
  assert.equal(writes.n, 0);
});

test('backend bản cũ: thiếu API -> cảnh báo deploy, chưa có chế độ cập nhật -> cảnh báo rõ', async () => {
  const rows = await withServer(
    (req, res) => {
      if (req.url.endsWith('/ingest')) return json(res, 400, { message: ['mode must be one of the following values: replace'] });
      if (req.url.startsWith('/api/fanpage-kpi-bot/coverage')) return json(res, 200, { total: 1, pages: [] });
      json(res, 404, { message: `Cannot ${req.method} ${req.url}` });
    },
    (api) => checkBackendContract(api, { now }),
  );
  const l = levels(rows);
  assert.equal(l['Độ phủ số liệu'], 'ok');
  assert.equal(l['Kiểm tra lại follower'], 'warn');
  assert.equal(l['Gửi số liệu'], 'warn');
  assert.match(rows.find((r) => r.name.startsWith('Gửi số liệu')).msg, /chế độ CẬP NHẬT/);
  assert.equal(l['Sửa link chia sẻ'], 'warn');
  assert.equal(l['Kết thúc lượt quét'], 'bad', '404 KHÔNG có lời "Không thấy lượt chạy" = route không tồn tại');
});

test('backend NHẬN dữ liệu sai (thiếu kiểm tra) hoặc lỗi 500 -> báo lỗi', async () => {
  const rows = await withServer(
    (req, res) => (req.url.endsWith('/ingest') ? json(res, 200, { ok: true }) : json(res, 500, { message: 'ER_NO_SUCH_TABLE fanpage_kpi_daily' })),
    (api) => checkBackendContract(api, { now }),
  );
  const ingest = rows.find((r) => r.name.startsWith('Gửi số liệu'));
  assert.equal(ingest.level, 'bad');
  assert.match(ingest.msg, /NHẬN dữ liệu sai/);
  assert.equal(rows.find((r) => r.name.startsWith('Độ phủ')).level, 'bad');
});
