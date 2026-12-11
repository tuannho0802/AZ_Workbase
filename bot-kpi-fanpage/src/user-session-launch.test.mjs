import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildLaunchScript, launchLoginInUserSession, LOGIN_TASK, loginArgs } from './user-session-launch.mjs';

test('tham số cửa sổ đăng nhập: chỉ giá trị hợp lệ, nhãn đã lọc ký tự lạ', () => {
  assert.deepEqual(loginArgs({ mode: 'active' }), []);
  assert.deepEqual(loginArgs({ mode: 'fresh' }), ['--fresh']);
  assert.deepEqual(loginArgs({ mode: 'backup', label: 'Nick phụ 1"; rm -rf' }), ['--fresh', '--backup', '--label', '"Nick phụ 1 rm -rf"']);
  assert.deepEqual(loginArgs({ mode: 'session', sessionId: 'ab12cd34' }), ['--session', 'ab12cd34']);
  assert.deepEqual(loginArgs({ mode: 'session', sessionId: '../x & calc' }), []);
});

test('bản Production: tạo tác vụ Interactive cho người đang đăng nhập rồi chạy', async () => {
  const script = buildLaunchScript(['--fresh'], { AZ_BOT_DATA: 'C:\\ProgramData\\AZBotKpiFanpage', AZ_BOT_ENV_FILE: 'bad"&calc' });
  assert.match(script, /explorer\.exe/);
  assert.match(script, /-LogonType Interactive -RunLevel Highest/);
  assert.match(script, new RegExp(LOGIN_TASK));
  assert.match(script, /set "AZ_BOT_DATA=C:\\ProgramData\\AZBotKpiFanpage"&& /);
  assert.doesNotMatch(script, /calc/); // giá trị có ký tự đặc biệt của cmd -> bỏ
  assert.match(script, /login\.mjs" --fresh & pause/);
  assert.deepEqual(await launchLoginInUserSession({ mode: 'fresh' }, { run: async () => 'USER:VPS\\Administrator\r\n' }), { user: 'VPS\\Administrator' });
  await assert.rejects(launchLoginInUserSession({}, { run: async () => 'NO_USER' }), /Đăng nhập VPS qua RDP/);
});

test('v1.2.0: nút "Lướt Facebook bằng tay" -> --browse; Windows cũ KHÔNG chcp 65001 (gây "write EIO" làm sập cửa sổ)', () => {
  assert.deepEqual(loginArgs({ mode: 'browse' }), ['--browse']);
  const legacy = buildLaunchScript(['--browse'], {}, { legacy: true });
  assert.ok(!legacy.includes('chcp'), 'Windows cũ: không đổi trang mã');
  assert.match(legacy, /Luot Facebook \(Chromium\)/);
  assert.match(legacy, /login\.mjs" --browse/);
  assert.match(legacy, /New-TimeSpan -Hours 4/);
  assert.match(buildLaunchScript([], {}, { legacy: false }), /chcp 65001/);
});

test('v1.2.0: lỗi ghi ra console (write EIO) không làm sập tiến trình', async () => {
  const { spawnSync } = await import('node:child_process');
  const url = new URL('./safe-console.mjs', import.meta.url).href;
  const code = `await import(${JSON.stringify(url)}); const e = Object.assign(new Error('write EIO'), { code: 'EIO' }); process.stdout.emit('error', e); process.stderr.emit('error', e); console.log('vẫn chạy'); setTimeout(() => process.exit(7), 50);`;
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', code], { encoding: 'utf8' });
  assert.equal(r.status, 7, r.stderr);
  const bare = spawnSync(process.execPath, ['--input-type=module', '-e', `process.stdout.emit('error', Object.assign(new Error('write EIO'), { code: 'EIO' })); setTimeout(() => process.exit(7), 50);`], { encoding: 'utf8' });
  assert.notEqual(bare.status, 7, 'không có bảo vệ thì sập (đúng như ảnh lỗi)');
});
