// Mở CHROMIUM THẬT (cửa sổ) đăng nhập Facebook từ giao diện bot, kể cả bản Production (v1.0.4).
//
// Bản Production chạy bằng tài khoản SYSTEM (phiên 0, không có màn hình) nên KHÔNG tự hiện được cửa sổ. Cách làm: tạo 1 tác
// vụ Task Scheduler chạy dưới đúng người đang đăng nhập máy (RDP / màn hình chính, lấy theo chủ tiến trình explorer.exe),
// kiểu "Interactive" (không cần mật khẩu, chỉ chạy khi người đó đang đăng nhập) + quyền cao nhất (Administrator ghi được thư
// mục dữ liệu của bot) -> cửa sổ Chromium + cửa sổ log hiện ngay trên màn hình RDP của bạn.
// Tác vụ chạy `cmd.exe` đặt biến môi trường dữ liệu bot (giống `dang-nhap-facebook.cmd`) rồi `node src\login.mjs <tham số>`;
// cửa sổ console giữ lại (pause) để bạn đọc kết quả.
import { execFile } from 'node:child_process';
import path from 'node:path';
import { IS_LEGACY_WINDOWS, ROOT } from './paths.mjs';

export const LOGIN_TASK = 'AZBotKpiFanpage-FacebookLogin';

/** Tham số cho login.mjs theo lựa chọn ở giao diện (chỉ giá trị đã kiểm tra, không ghép chuỗi tuỳ ý). */
export function loginArgs({ mode = 'active', sessionId, label } = {}) {
  const out = [];
  if (mode === 'fresh') out.push('--fresh');
  else if (mode === 'browse') out.push('--browse');
  else if (mode === 'backup') out.push('--fresh', '--backup');
  else if (mode === 'session' && /^[a-z0-9-]{4,40}$/.test(String(sessionId ?? ''))) out.push('--session', String(sessionId));
  const l = String(label ?? '')
    .replace(/[^\p{L}\p{N} ._-]/gu, '')
    .trim()
    .slice(0, 40);
  if (l) out.push('--label', `"${l}"`);
  return out;
}

const psQuote = (s) => `'${String(s).replace(/'/g, "''")}'`;

/** Lệnh PowerShell: tìm người đang đăng nhập, đăng ký + chạy tác vụ tương tác. In "USER:<tên>" khi xong. */
export function buildLaunchScript(args, env = process.env, { legacy = IS_LEGACY_WINDOWS } = {}) {
  const node = path.join(ROOT, 'node.exe');
  const login = path.join(ROOT, 'src', 'login.mjs');
  const sets = [
    ['NODE_SKIP_PLATFORM_CHECK', '1'],
    ['AZ_BOT_DATA', env.AZ_BOT_DATA],
    ['AZ_BOT_ENV_FILE', env.AZ_BOT_ENV_FILE],
    ['AZ_BOT_PUBLIC', env.AZ_BOT_PUBLIC],
  ]
    .filter(([, v]) => v && !/["&|<>^%]/.test(v))
    .map(([k, v]) => `set "${k}=${v}"&& `)
    .join('');
  // v1.2.0: Windows cũ (Server 2012 R2...) + `chcp 65001` -> ghi ra console lỗi "write EIO" làm sập cửa sổ đăng nhập. Bỏ chcp ở
  // Windows cũ (Node ghi tiếng Việt bằng WriteConsoleW, không cần trang mã UTF-8).
  const chcp = legacy ? '' : 'chcp 65001 >nul & ';
  const title = args.includes('--browse') ? 'Luot Facebook (Chromium) - AZ Bot KPI Fanpage' : 'Dang nhap Facebook - AZ Bot KPI Fanpage';
  const cmdArgs = `/c "${chcp}title ${title} & ${sets}"${node}" "${login}" ${args.join(' ')} & pause"`;
  return [
    '$ErrorActionPreference = "Stop"',
    // Người đang đăng nhập = chủ tiến trình explorer.exe (RDP hoặc màn hình chính). Nhiều người -> lấy phiên mới nhất.
    '$owners = @(Get-CimInstance Win32_Process -Filter "Name=\'explorer.exe\'" | Sort-Object CreationDate -Descending | ForEach-Object {',
    '  $o = Invoke-CimMethod -InputObject $_ -MethodName GetOwner',
    '  if ($o.ReturnValue -eq 0 -and $o.User) { if ($o.Domain) { "$($o.Domain)\\$($o.User)" } else { $o.User } }',
    '})',
    'if (-not $owners.Count) { Write-Output "NO_USER"; exit 0 }',
    '$user = $owners[0]',
    `$a = New-ScheduledTaskAction -Execute "cmd.exe" -Argument ${psQuote(cmdArgs)} -WorkingDirectory ${psQuote(ROOT)}`,
    '$p = New-ScheduledTaskPrincipal -UserId $user -LogonType Interactive -RunLevel Highest',
    '$s = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Hours 4) -MultipleInstances IgnoreNew',
    `Register-ScheduledTask -TaskName ${psQuote(LOGIN_TASK)} -Action $a -Principal $p -Settings $s -Force | Out-Null`,
    `Start-ScheduledTask -TaskName ${psQuote(LOGIN_TASK)}`,
    'Write-Output "USER:$user"',
  ].join('\n');
}

/** Chạy trên Windows (bản Production). Trả { user } hoặc ném lỗi dễ hiểu. */
export function launchLoginInUserSession(opts, { run = runPowerShell } = {}) {
  return run(buildLaunchScript(loginArgs(opts))).then((out) => {
    if (/NO_USER/.test(out))
      throw new Error('Không thấy ai đang đăng nhập máy này (RDP / màn hình). Đăng nhập VPS qua RDP rồi bấm lại - cửa sổ Chromium sẽ hiện trên màn hình RDP.');
    const m = /USER:(.+)/.exec(out);
    if (!m) throw new Error(`Không mở được cửa sổ: ${out.trim().slice(0, 300) || 'không rõ lỗi'}`);
    return { user: m[1].trim() };
  });
}

function runPowerShell(script) {
  return new Promise((resolve, reject) =>
    execFile('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', script], { timeout: 60000, windowsHide: true }, (err, stdout, stderr) =>
      err ? reject(new Error(`Không mở được cửa sổ Chromium: ${String(stderr || err.message).trim().split('\n')[0].slice(0, 300)}`)) : resolve(String(stdout)),
    ),
  );
}
