import test from 'node:test';
import assert from 'node:assert/strict';
import { notBeforeStart, POLL_LIMITS } from './common.mjs';

test('v1.0.7: giờ quét sáng sớm hơn giờ bắt đầu ngày KPI tự dời về đúng giờ đó', () => {
  assert.equal(notBeforeStart('08:00', 9), '09:00');
  assert.equal(notBeforeStart('08:59', 9), '09:00');
  assert.equal(notBeforeStart('09:00', 9), '09:00');
  assert.equal(notBeforeStart('10:15', 9), '10:15');
  assert.equal(notBeforeStart('', 9), ''); // trống = tắt lượt sáng
});

test('v1.0.7: chu kỳ liên lạc khi đang quét 10-600 giây', () => {
  assert.deepEqual(POLL_LIMITS.runningPollSeconds, [10, 600]);
});

test('v1.1.7: đổi tên file trên Windows bị giữ (EPERM / EBUSY) -> thử lại, vẫn bị giữ thì ghi thẳng; lỗi khác thì báo', async () => {
  const fs = await import('node:fs');
  const os = await import('node:os');
  const path = await import('node:path');
  const { replaceFileSync } = await import('./common.mjs');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rep-'));
  const tmp = path.join(dir, 'a.tmp');
  const dest = path.join(dir, 'a.json');
  const err = (code) => Object.assign(new Error(code), { code });
  // EPERM 2 lần rồi đổi tên được
  fs.writeFileSync(tmp, '{"v":1}');
  let n = 0;
  replaceFileSync(tmp, dest, { rename: (a, b) => (++n <= 2 ? (() => { throw err('EPERM'); })() : fs.renameSync(a, b)) });
  assert.equal(n, 3);
  assert.equal(fs.readFileSync(dest, 'utf8'), '{"v":1}');
  // luôn EBUSY -> ghi thẳng, xoá file tạm
  fs.writeFileSync(tmp, '{"v":2}');
  replaceFileSync(tmp, dest, { rename: () => { throw err('EBUSY'); }, attempts: 2 });
  assert.equal(fs.readFileSync(dest, 'utf8'), '{"v":2}');
  assert.equal(fs.existsSync(tmp), false);
  // lỗi khác -> ném ra
  fs.writeFileSync(tmp, 'x');
  assert.throws(() => replaceFileSync(tmp, dest, { rename: () => { throw err('ENOSPC'); } }), /ENOSPC/);
});
