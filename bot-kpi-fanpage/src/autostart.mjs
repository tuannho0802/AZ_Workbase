// Bật/tắt "tự chạy lại khi máy khởi động / bật lại" = bật/tắt trigger của tác vụ Windows "AZ Bot KPI Fanpage".
// Tác vụ vẫn còn (chạy tay được), chỉ không tự bật khi khởi động máy (prod) / đăng nhập Windows (local).
//  - prod: agent chạy bằng SYSTEM nên sửa tác vụ trực tiếp.
//  - local: agent chạy bằng tài khoản thường -> mở hộp thoại UAC xin quyền Administrator.
import { execFile } from 'node:child_process';
import path from 'node:path';
import { IS_SERVICE, MODE, ROOT, TASK_NAME } from './paths.mjs';

const ps = (command, timeout = 30000) =>
  new Promise((resolve) => {
    execFile('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', command], { timeout, windowsHide: true }, (err, stdout, stderr) =>
      resolve({ ok: !err, out: String(stdout || '').trim(), err: String(stderr || err?.message || '').trim() }),
    );
  });

export const autostartSupported = () => process.platform === 'win32' && MODE !== 'dev';

/** 'on' | 'off' | 'none' (tác vụ không có trigger) | 'unknown' */
export async function getAutostart() {
  if (!autostartSupported()) return 'unknown';
  const r = await ps(
    `$t = Get-ScheduledTask -TaskName '${TASK_NAME}' -ErrorAction Stop; $tr = @($t.Triggers); ` +
      `if ($tr.Count -eq 0) { 'none' } elseif (@($tr | Where-Object { $_.Enabled }).Count) { 'on' } else { 'off' }`,
  );
  return r.ok && ['on', 'off', 'none'].includes(r.out) ? r.out : 'unknown';
}

export async function setAutostart(enabled) {
  if (!autostartSupported()) throw new Error('Chỉ dùng được khi cài bằng bộ cài trên Windows.');
  const script = path.join(ROOT, 'scripts', 'set-autostart.ps1');
  const args = `-Enable ${enabled ? 1 : 0} -Mode ${MODE}`;
  if (IS_SERVICE) {
    const r = await ps(`& '${script}' ${args}`);
    if (!r.ok) throw new Error(r.err || 'Không sửa được tác vụ Windows');
  } else {
    // Máy local: tài khoản thường không sửa được tác vụ do Administrator tạo -> xin quyền (UAC) rồi chờ xong.
    const r = await ps(
      `$p = Start-Process powershell.exe -Verb RunAs -Wait -PassThru -WindowStyle Hidden -ArgumentList ` +
        `'-NoProfile','-ExecutionPolicy','Bypass','-File','"${script}"',${args
          .split(' ')
          .map((a) => `'${a}'`)
          .join(',')}; exit $p.ExitCode`,
      120000,
    );
    if (!r.ok) throw new Error('Chưa đổi được (hộp thoại xin quyền Administrator bị từ chối hoặc lỗi).');
  }
  return getAutostart();
}
