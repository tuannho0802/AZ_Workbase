import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

process.env.AZ_BOT_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'bot-sess-'));
process.env.AZ_BOT_ENV_FILE = path.join(process.env.AZ_BOT_DATA, 'bot.env');
const S = await import('./fb-sessions.mjs');
const { SESSION_FILE } = await import('./paths.mjs');
const { safeUrl } = await import('./fb-viewer.mjs');

const st = (uid) => ({ cookies: [{ name: 'c_user', value: uid, domain: '.facebook.com', path: '/' }, { name: 'xs', value: 'x', domain: '.facebook.com', path: '/' }], origins: [] });

test('phiên đang dùng + dự phòng: lưu, không trùng tài khoản, giới hạn số phiên, đổi phiên giữ phiên cũ làm dự phòng', () => {
  S.writeActiveState(st('1001'), { label: 'Chính' });
  assert.equal(S.listSessions()[0].accountId, '1001');
  assert.throws(() => S.saveBackup(st('1001')), /đang là phiên ĐANG DÙNG/);
  assert.throws(() => S.saveBackup({ cookies: [] }), /chưa đăng nhập/);
  const a = S.saveBackup(st('2002'), { label: 'Phụ 1', max: 2 });
  const again = S.saveBackup(st('2002'), { max: 2 }); // cùng tài khoản -> ghi đè, không thêm
  assert.equal(a, again);
  S.saveBackup(st('3003'), { max: 2 });
  assert.throws(() => S.saveBackup(st('4004'), { max: 2 }), /Đã đủ 2 phiên dự phòng/);

  S.recordCheck('active', { status: 'checkpoint', detail: 'xác minh', at: '2026-12-07T01:00:00Z' });
  S.recordCheck(a, { status: 'ok', at: '2026-12-07T01:00:00Z' });
  assert.equal(S.backupCandidates()[0].id, a);
  S.promoteBackup(a);
  const after = S.listSessions();
  assert.equal(after[0].accountId, '2002');
  assert.equal(after[0].label, 'Phụ 1');
  const demoted = after.find((x) => x.accountId === '1001');
  assert.equal(demoted.active, false);
  assert.equal(demoted.lastCheck.status, 'checkpoint'); // phiên hỏng giữ dấu hỏng -> không được chọn lại tự động
  assert.equal(S.backupCandidates()[0].accountId, '3003');
  assert.equal(JSON.parse(fs.readFileSync(SESSION_FILE, 'utf8')).cookies[0].value, '2002');

  const sum = S.sessionSummary();
  assert.deepEqual(sum, { activeAccount: '…2002', activeLabel: 'Phụ 1', backups: 2, healthyBackups: 1 });
  S.removeBackup(demoted.id);
  assert.equal(S.listSessions().length, 2);
  // Lưu 1 tài khoản đang là dự phòng làm phiên đang dùng -> bản dự phòng trùng bị bỏ
  S.writeActiveState(st('3003'));
  assert.deepEqual(S.listSessions().map((x) => x.accountId), ['3003']);
  assert.throws(() => S.removeBackup('../x'), /không hợp lệ/);
});

test('Trình duyệt của bot chỉ mở trang Facebook', () => {
  assert.equal(safeUrl('facebook.com/abc'), 'https://facebook.com/abc');
  assert.equal(safeUrl('http://m.facebook.com/x'), 'https://m.facebook.com/x');
  assert.equal(safeUrl(''), 'https://www.facebook.com/');
  assert.throws(() => safeUrl('https://evil.com/facebook.com'), /Chỉ mở được trang Facebook/);
  assert.throws(() => safeUrl('https://facebook.com.evil.com/'), /Chỉ mở được trang Facebook/);
});
