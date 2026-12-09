import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { clearAllLogs, pruneLogs } from './log-cleanup.mjs';

const mk = () => fs.mkdtempSync(path.join(os.tmpdir(), 'bot-logs-'));
const put = (dir, name, ageDays) => {
  const f = path.join(dir, name);
  fs.writeFileSync(f, 'x'.repeat(100));
  const t = new Date(Date.now() - ageDays * 86400000);
  fs.utimesSync(f, t, t);
  return f;
};

test('pruneLogs: xoá file .log cũ hơn 7 ngày, giữ file mới và file không phải .log', () => {
  const d = mk();
  put(d, '2026-11-01.log', 30);
  put(d, 'update-1.1.2.log', 9);
  put(d, '2026-12-05.log', 4);
  put(d, '2026-12-09.log', 0);
  put(d, 'state.json', 90);
  assert.deepEqual(pruneLogs(d, 7), { removed: 2, kept: 2 });
  assert.deepEqual(fs.readdirSync(d).sort(), ['2026-12-05.log', '2026-12-09.log', 'state.json']);
  assert.deepEqual(pruneLogs(d, 1), { removed: 1, kept: 1 });
  assert.deepEqual(pruneLogs(path.join(d, 'khong-ton-tai'), 7), { removed: 0, kept: 0 });
});

test('clearAllLogs: xoá hết, riêng file hôm nay được làm trống', () => {
  const d = mk();
  const today = put(d, '2026-12-09.log', 0);
  put(d, '2026-12-08.log', 1);
  put(d, 'update-1.1.3.log', 1);
  put(d, 'bot.env', 1);
  const r = clearAllLogs(d, today);
  assert.equal(r.removed, 3);
  assert.equal(r.bytes, 300);
  assert.deepEqual(fs.readdirSync(d).sort(), ['2026-12-09.log', 'bot.env']);
  assert.equal(fs.statSync(today).size, 0);
});
