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
