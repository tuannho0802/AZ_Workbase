// TỰ CẬP NHẬT bot từ GitHub Releases của repo (mặc định tuannho0802/AZ_Workbase, đổi bằng UPDATE_REPO).
//   1. Hỏi API GitHub danh sách release, lấy release có tag bot-v<x.y.z> CAO NHẤT (bỏ bản nháp / pre-release).
//   2. Cao hơn bản đang chạy -> tải AZBotKpiFanpage-Setup.exe vào <dữ liệu>\updates, kiểm kích thước + SHA256
//      (theo SHA256SUMS.txt cùng release) để không cài file tải dở / hỏng.
//   3. Cài đè IM LẶNG, giữ nguyên cấu hình (bot.env), đăng nhập Facebook, cổng giao diện, lựa chọn tự chạy:
//      - prod (VPS, chạy bằng SYSTEM): chạy bộ cài qua 1 tác vụ Windows RIÊNG ("AZ Bot KPI Fanpage Update") - bộ cài
//        sẽ dừng tác vụ chính để chép đè, nếu chạy bộ cài làm tiến trình con của agent thì nó bị dừng theo giữa chừng.
//      - local (máy cá nhân): mở bộ cài bằng quyền Administrator (hiện hộp thoại UAC) -> chỉ làm khi bấm "Cập nhật ngay".
//   Bộ cài xong tự bật lại bot; lần chạy sau agent xoá tác vụ cập nhật và ghi kết quả vào nhật ký.
import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { UPDATE_TASK_NAME } from './paths.mjs';

export const SETUP_ASSET = 'AZBotKpiFanpage-Setup.exe';
export const SUMS_ASSET = 'SHA256SUMS.txt';
const TAG_RE = /^bot-v(\d+)\.(\d+)\.(\d+)$/;

/** So sánh "1.2.3": >0 nếu a mới hơn b. */
export function compareVersions(a, b) {
  const pa = String(a).split('.').map(Number);
  const pb = String(b).split('.').map(Number);
  for (let i = 0; i < 3; i++) {
    const d = (pa[i] || 0) - (pb[i] || 0);
    if (d) return d;
  }
  return 0;
}

/** Release bot mới nhất (tag bot-vX.Y.Z cao nhất, không nháp/pre-release, có file bộ cài). null nếu không có. */
export function pickLatestRelease(releases) {
  let best = null;
  for (const r of Array.isArray(releases) ? releases : []) {
    const m = TAG_RE.exec(r?.tag_name || '');
    if (!m || r.draft || r.prerelease) continue;
    const setup = (r.assets || []).find((a) => a.name === SETUP_ASSET);
    if (!setup) continue;
    const version = `${m[1]}.${m[2]}.${m[3]}`;
    if (best && compareVersions(version, best.version) <= 0) continue;
    const sums = (r.assets || []).find((a) => a.name === SUMS_ASSET);
    best = {
      version,
      tag: r.tag_name,
      name: r.name || r.tag_name,
      publishedAt: r.published_at || null,
      htmlUrl: r.html_url || null,
      setupUrl: setup.browser_download_url,
      setupSize: setup.size ?? null,
      sumsUrl: sums?.browser_download_url ?? null,
    };
  }
  return best;
}

/** Tìm SHA256 của 1 file trong nội dung SHA256SUMS.txt ("<hash>  <tên file>"). */
export function sha256From(sumsText, fileName) {
  for (const line of String(sumsText || '').split(/\r?\n/)) {
    const m = /^([a-f0-9]{64})\s+\*?(.+)$/i.exec(line.trim());
    if (m && m[2].trim() === fileName) return m[1].toLowerCase();
  }
  return null;
}

const ghHeaders = (userAgent) => ({ accept: 'application/vnd.github+json', 'user-agent': userAgent, 'x-github-api-version': '2022-11-28' });

/** Hỏi GitHub: { current, latest (null nếu repo chưa có release bot), newer, checkedAt }. */
export async function checkForUpdate({ repo, current, userAgent = 'az-bot-kpi-fanpage', fetchImpl = fetch }) {
  const url = `https://api.github.com/repos/${repo}/releases?per_page=50`;
  let res;
  try {
    res = await fetchImpl(url, { headers: ghHeaders(userAgent), signal: AbortSignal.timeout(30_000) });
  } catch (e) {
    throw new Error(`Không gọi được GitHub (${e?.cause?.code || e.message}). Máy bot có ra được Internet không?`);
  }
  if (res.status === 404) throw new Error(`Không thấy repo ${repo} trên GitHub (sai tên, hoặc repo riêng tư).`);
  if (res.status === 429 || (res.status === 403 && res.headers.get('x-ratelimit-remaining') === '0'))
    throw new Error('GitHub tạm giới hạn số lần hỏi (rate limit), lần kiểm tra sau sẽ thử lại.');
  if (res.status === 403) throw new Error('GitHub từ chối truy cập (403): mạng/proxy của máy bot chặn api.github.com, hoặc repo riêng tư.');
  if (!res.ok) throw new Error(`GitHub trả lỗi ${res.status}`);
  const latest = pickLatestRelease(await res.json());
  return { current, latest, newer: !!latest && compareVersions(latest.version, current) > 0, checkedAt: new Date().toISOString() };
}

const sha256File = (file) =>
  new Promise((resolve, reject) => {
    const h = crypto.createHash('sha256');
    fs.createReadStream(file)
      .on('data', (d) => h.update(d))
      .on('end', () => resolve(h.digest('hex')))
      .on('error', reject);
  });

/** Tải bộ cài của `latest` vào `dir` và kiểm tra. Trả đường dẫn file. Đã tải đúng file trước đó thì dùng lại. */
export async function downloadUpdate(latest, dir, { userAgent = 'az-bot-kpi-fanpage', log = () => {}, fetchImpl = fetch } = {}) {
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `AZBotKpiFanpage-Setup-${latest.version}.exe`);
  let expected = null;
  if (latest.sumsUrl) {
    const r = await fetchImpl(latest.sumsUrl, { headers: { 'user-agent': userAgent }, signal: AbortSignal.timeout(60_000) });
    if (!r.ok) throw new Error(`Không tải được ${SUMS_ASSET} (${r.status})`);
    expected = sha256From(await r.text(), SETUP_ASSET);
    if (!expected) throw new Error(`${SUMS_ASSET} không có mã SHA256 của ${SETUP_ASSET}`);
  }
  if (fs.existsSync(file) && expected && (await sha256File(file)) === expected) {
    log(`Bộ cài v${latest.version} đã tải sẵn trước đó, dùng lại.`);
    return file;
  }
  // Xoá bộ cài cũ đã tải (giữ thư mục gọn).
  for (const f of fs.readdirSync(dir)) if (/^AZBotKpiFanpage-Setup-.*\.exe(\.part)?$/.test(f)) fs.rmSync(path.join(dir, f), { force: true });
  log(`Đang tải bộ cài v${latest.version}${latest.setupSize ? ` (${Math.round(latest.setupSize / 1048576)} MB)` : ''}...`);
  const res = await fetchImpl(latest.setupUrl, { headers: { 'user-agent': userAgent }, signal: AbortSignal.timeout(45 * 60_000) });
  if (!res.ok || !res.body) throw new Error(`Tải bộ cài lỗi ${res.status}`);
  const part = `${file}.part`;
  await pipeline(Readable.fromWeb(res.body), fs.createWriteStream(part));
  const size = fs.statSync(part).size;
  if (latest.setupSize && size !== latest.setupSize) {
    fs.rmSync(part, { force: true });
    throw new Error(`Bộ cài tải về không đủ (${size}/${latest.setupSize} byte), sẽ thử lại lần sau.`);
  }
  if (expected) {
    const got = await sha256File(part);
    if (got !== expected) {
      fs.rmSync(part, { force: true });
      throw new Error('Mã SHA256 của bộ cài không khớp SHA256SUMS.txt, đã huỷ để an toàn.');
    }
  }
  fs.renameSync(part, file);
  return file;
}

const run = (cmd, args, timeout = 60_000) =>
  new Promise((resolve) => {
    execFile(cmd, args, { timeout, windowsHide: true }, (err, stdout, stderr) =>
      resolve({ ok: !err, out: String(stdout || '').trim(), err: String(stderr || err?.message || '').trim() }),
    );
  });

/** Lệnh cài im lặng (giữ cấu hình đã lưu; không truyền MODE/APIURL/SECRET = dùng giá trị cũ). */
export function silentArgs(logFile) {
  return ['/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART', `/LOG=${logFile}`];
}

/**
 * Chạy bộ cài đè. `service` = agent chạy bằng SYSTEM (prod): qua tác vụ Windows riêng. Ngược lại: UAC (có người bấm).
 * Trả lời nhắn mô tả việc đã làm.
 */
export async function launchInstaller(file, { service, logFile }) {
  if (process.platform !== 'win32') throw new Error('Chỉ cài đè được trên Windows (bản cài bằng bộ cài).');
  const args = silentArgs(logFile);
  if (service) {
    const tr = `"${file}" ${args.map((a) => (a.includes(' ') ? `"${a}"` : a)).join(' ')}`;
    if (tr.length > 261) throw new Error('Đường dẫn bộ cài quá dài cho tác vụ Windows.');
    const created = await run('schtasks.exe', ['/Create', '/TN', UPDATE_TASK_NAME, '/TR', tr, '/SC', 'ONCE', '/ST', '23:59', '/RU', 'SYSTEM', '/RL', 'HIGHEST', '/F']);
    if (!created.ok) throw new Error(`Không tạo được tác vụ cập nhật: ${created.err || created.out}`);
    const started = await run('schtasks.exe', ['/Run', '/TN', UPDATE_TASK_NAME]);
    if (!started.ok) throw new Error(`Không chạy được tác vụ cập nhật: ${started.err || started.out}`);
    return 'Đã chạy bộ cài đè (tác vụ Windows riêng). Bot sẽ tự tắt rồi bật lại bản mới trong 1-3 phút.';
  }
  const psArgs = args.map((a) => `'${a.replace(/'/g, "''")}'`).join(',');
  const r = await run(
    'powershell.exe',
    ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', `Start-Process -FilePath '${file.replace(/'/g, "''")}' -Verb RunAs -ArgumentList ${psArgs}`],
    120_000,
  );
  if (!r.ok) throw new Error('Chưa chạy được bộ cài (hộp thoại xin quyền Administrator bị từ chối hoặc lỗi).');
  return 'Đã mở bộ cài bằng quyền Administrator. Bot sẽ tự tắt rồi bật lại bản mới trong 1-3 phút.';
}

/** Xoá tác vụ cập nhật một lần (nếu còn) - gọi lúc agent khởi động. */
export async function cleanupUpdateTask() {
  if (process.platform !== 'win32') return;
  await run('schtasks.exe', ['/Delete', '/TN', UPDATE_TASK_NAME, '/F'], 30_000);
}
