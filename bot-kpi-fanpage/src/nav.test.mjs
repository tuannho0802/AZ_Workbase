import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isTransientNavError, namesMatch, NavError, normName, openUrl, waitForReady } from './nav.mjs';

/** Trang giả: `plan` = danh sách hành vi của từng lần goto ('timeout' | 'ok' | 'empty' | 'dns'). */
function fakePage(plan) {
  const calls = [];
  let content = false;
  let some = false;
  return {
    calls,
    goto: async (url, opts) => {
      if (url === 'about:blank') return calls.push('blank');
      const what = plan.shift() ?? 'ok';
      calls.push(`${what}:${opts?.waitUntil}`);
      if (what === 'timeout') throw new Error('page.goto: Timeout 25000ms exceeded.');
      if (what === 'dns') throw new Error('page.goto: net::ERR_NAME_NOT_RESOLVED');
      content = what === 'ok';
      some = what === 'ok' || what === 'partial';
    },
    evaluate: async (fn) => {
      const src = String(fn);
      if (src.includes('window.stop')) return calls.push('stop'), undefined;
      if (src.includes('> 80')) return some; // hasSomeContent
      return content;
    },
  };
}

test('openUrl: chỉ chờ "commit" rồi tự kiểm tra nội dung, mở được ngay lần đầu', async () => {
  const p = fakePage(['ok']);
  const r = await openUrl(p, 'https://www.facebook.com/x/reels/', { timeoutMs: 1000, readyMs: 50 });
  assert.equal(r.attempts, 1);
  assert.equal(r.ready, true);
  assert.deepEqual(p.calls, ['ok:commit']);
});

test('openUrl: quá hạn -> dừng tải, về trang trắng, thử lại và thành công', async () => {
  const p = fakePage(['timeout', 'ok']);
  const logs = [];
  const stats = {};
  const r = await openUrl(p, 'u', { timeoutMs: 1000, readyMs: 50, log: (m) => logs.push(m), label: 'Tab Video', stats });
  assert.equal(r.attempts, 2);
  assert.deepEqual(p.calls, ['timeout:commit', 'stop', 'blank', 'ok:commit']);
  assert.match(logs[0], /Tab Video tải chậm .* thử lại/);
  assert.deepEqual(stats, { navs: 2, timeouts: 1, retries: 1 });
});

test('openUrl: quá hạn cả 2 lần -> NavError (transient), không treo', async () => {
  const p = fakePage(['timeout', 'timeout']);
  await assert.rejects(openUrl(p, 'u', { timeoutMs: 1000, readyMs: 50 }), (e) => e instanceof NavError && e.transient && e.attempts === 2 && /đã thử 2 lần/.test(e.message));
});

test('openUrl: trang trống quá lâu -> thử lại; lần cuối vẫn trống thì trả ready=false (để chẩn đoán)', async () => {
  const p = fakePage(['empty', 'ok']);
  assert.equal((await openUrl(p, 'u', { timeoutMs: 1000, readyMs: 30 })).attempts, 2);
  const q = fakePage(['empty', 'empty']);
  const r = await openUrl(q, 'u', { timeoutMs: 1000, readyMs: 30 });
  assert.equal(r.ready, false);
});

test('openUrl: lỗi không phải mạng (link sai) -> báo lỗi ngay, không thử lại', async () => {
  const p = fakePage(['dns', 'ok']);
  await assert.rejects(openUrl(p, 'u', { timeoutMs: 1000, readyMs: 50 }), (e) => e instanceof NavError && !e.transient);
  assert.deepEqual(p.calls, ['dns:commit']);
});

test('waitForReady: trang giả (evaluate trả object) coi như sẵn sàng', async () => {
  assert.equal(await waitForReady({ evaluate: async () => ({}) }, 10), true);
  assert.equal(await waitForReady({ evaluate: async () => false }, 10, 5), false);
});

test('isTransientNavError', () => {
  assert.ok(isTransientNavError(new Error('page.goto: Timeout 60000ms exceeded.')));
  assert.ok(isTransientNavError(new Error('net::ERR_CONNECTION_RESET at https://www.facebook.com')));
  assert.ok(!isTransientNavError(new Error('net::ERR_NAME_NOT_RESOLVED')));
});

test('namesMatch: so tên Page bỏ dấu / hoa thường; cảnh báo khi link trỏ nhầm Page khác', () => {
  assert.equal(normName('Ông Chủ Tiệm Vàng'), 'ong chu tiem vang');
  assert.ok(namesMatch('Ông Chủ Tiệm Vàng', 'ÔNG CHỦ TIỆM VÀNG'));
  assert.ok(namesMatch('Cô Huyền - Chuyện giá vàng', 'Cô Huyền - Chuyện Giá Vàng'));
  assert.ok(namesMatch('Giá Vàng', 'GIÁ VÀNG'));
  assert.ok(namesMatch('Kim Phú Quý', 'Kim Phú Quý Gold'));
  assert.ok(namesMatch('Đầu Tư Thông Minh', 'Dau tu thong minh cung chuyen gia'));
  assert.ok(!namesMatch('Kim Phú Quý Gold', 'Tiệm Vàng Thịnh Phát'));
  assert.ok(!namesMatch('A', 'Tiệm Vàng Thịnh Phát'), 'không so chuỗi con');
  assert.ok(namesMatch('', 'bất kỳ'), 'thiếu tên -> không cảnh báo');
});

test('v1.1.8: trang CÓ nội dung nhưng chưa thấy dấu hiệu quen -> đọc luôn, KHÔNG xoá trang tải lại', async () => {
  const p = fakePage(['partial', 'ok']);
  const r = await openUrl(p, 'u', { timeoutMs: 1000, readyMs: 30 });
  assert.equal(r.attempts, 1);
  assert.equal(r.ready, false);
  assert.deepEqual(p.calls, ['partial:commit'], 'không stop / about:blank / tải lại');
});

test('v1.1.8: trang TRẮNG hẳn -> vẫn tải lại như cũ', async () => {
  const p = fakePage(['empty', 'ok']);
  const r = await openUrl(p, 'u', { timeoutMs: 1000, readyMs: 30 });
  assert.equal(r.attempts, 2);
  assert.deepEqual(p.calls, ['empty:commit', 'stop', 'blank', 'ok:commit']);
});

test('v1.2.3: tiêu đề tab có số thông báo "(20+)" / "(99+)" KHÔNG thành tên Page (log 14/12: cảnh báo sai "trỏ nhầm Page" mọi Page)', async () => {
  const { nameFromTitle, bogusPageName } = await import('./nav.mjs');
  assert.equal(nameFromTitle('(20+) Facebook'), null);
  assert.equal(nameFromTitle('(5) Facebook'), null);
  assert.equal(nameFromTitle('(99+) Vàng Mỗi Ngày | Facebook'), 'Vàng Mỗi Ngày');
  assert.equal(nameFromTitle('Vàng Mỗi Ngày | Facebook'), 'Vàng Mỗi Ngày');
  for (const n of ['(20+)', '20+', '(5)', 'Facebook', '(20+) Facebook', '']) assert.ok(bogusPageName(n), n);
  assert.ok(!bogusPageName('Vàng Mỗi Ngày'));
  assert.ok(!bogusPageName('24h Vàng'));
});
