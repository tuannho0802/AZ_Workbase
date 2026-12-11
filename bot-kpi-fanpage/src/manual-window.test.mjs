import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { clearManualWindow, manualWindowInfo, markManualWindow } from './manual-window.mjs';

test('v1.2.0: cửa sổ Chromium dùng tay - mở / còn mới / quá 90 giây coi như đã đóng / chỉ tiến trình mở mới xoá', () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'mw-')), 'm.json');
  assert.equal(manualWindowInfo({ file }), null);
  const t0 = new Date('2026-12-11T08:00:00Z');
  markManualWindow({ mode: 'browse', pid: 11, file, now: t0 });
  assert.equal(manualWindowInfo({ file, now: t0.getTime() + 60_000 })?.mode, 'browse');
  assert.equal(manualWindowInfo({ file, now: t0.getTime() + 91_000 }), null);
  clearManualWindow({ pid: 12, file });
  assert.ok(fs.existsSync(file), 'tiến trình khác không xoá');
  clearManualWindow({ pid: 11, file });
  assert.ok(!fs.existsSync(file));
});
