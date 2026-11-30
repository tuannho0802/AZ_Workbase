// Đóng gói bộ cài: tạo release/az-bot-kpi-fanpage (CHẠY TRÊN WINDOWS x64 để node.exe + Chromium đúng nền tảng).
//   node scripts/pack.mjs               gói đầy đủ (node.exe, thư viện, Chromium mới + Chromium 109 cho Server 2012 R2)
//   node scripts/pack.mjs --no-browsers bỏ bước tải trình duyệt (thử nhanh)
// Sau đó: ISCC /DMyAppVersion=<version> installer\az-bot-kpi.iss
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const BOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(BOT, 'release', 'az-bot-kpi-fanpage');
const args = new Set(process.argv.slice(2));
const LEGACY_PLAYWRIGHT = 'playwright-legacy@npm:playwright-core@1.29.2'; // Chromium 109.0.5414 = bản cuối chạy được trên Server 2012 R2
// Playwright 1.29 trỏ CDN cũ (playwright.azureedge.net, đã ngừng) -> thử các mirror hiện tại.
// (CI 30/11/2026: chỉ https://cdn.playwright.dev còn bản build 1041 = Chromium 109.)
const LEGACY_HOSTS = [
  'https://cdn.playwright.dev',
  'https://cdn.playwright.dev/dbazure/download/playwright',
  'https://playwright.download.prss.microsoft.com/dbazure/download/playwright',
];

const run = (cmd, env = {}) => {
  console.log(`> ${cmd}`);
  execSync(cmd, { cwd: OUT, stdio: 'inherit', env: { ...process.env, PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD: '1', ...env } });
};
const copy = (from, to) => fs.cpSync(path.join(BOT, from), path.join(OUT, to), { recursive: true });

fs.rmSync(path.join(BOT, 'release'), { recursive: true, force: true });
fs.mkdirSync(path.join(OUT, 'scripts'), { recursive: true });

fs.cpSync(path.join(BOT, 'src'), path.join(OUT, 'src'), { recursive: true, filter: (p) => !p.endsWith('.test.mjs') });
for (const f of ['package.json', 'package-lock.json', 'README.md']) copy(f, f);
copy('installer/bot.env.example', 'bot.env.example');
for (const f of fs.readdirSync(path.join(BOT, 'installer', 'files'))) copy(`installer/files/${f}`, f);
for (const f of fs.readdirSync(path.join(BOT, 'installer', 'scripts'))) copy(`installer/scripts/${f}`, `scripts/${f}`);
copy('scripts/smoke-browser.mjs', 'scripts/smoke-browser.mjs');
copy('scripts/test-connection.mjs', 'scripts/test-connection.mjs');
copy('ui', 'ui');

const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
run(`${npm} ci --omit=dev --no-audit --no-fund`);
run(`${npm} install --no-save --omit=dev --no-audit --no-fund ${LEGACY_PLAYWRIGHT}`);
if (!fs.existsSync(path.join(OUT, 'node_modules', 'playwright-legacy', 'cli.js'))) throw new Error('Thiếu playwright-legacy');

const node = `"${process.execPath}"`;
if (!args.has('--no-browsers')) {
  run(`${node} node_modules/playwright/cli.js install chromium --no-shell`, {
    PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD: '',
    PLAYWRIGHT_BROWSERS_PATH: path.join(OUT, 'browsers'),
  });
  let ok = false;
  for (const host of LEGACY_HOSTS) {
    try {
      run(`${node} node_modules/playwright-legacy/cli.js install chromium`, {
        PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD: '',
        PLAYWRIGHT_BROWSERS_PATH: path.join(OUT, 'browsers-legacy'),
        PLAYWRIGHT_DOWNLOAD_HOST: host,
      });
      ok = true;
      break;
    } catch {
      console.warn(`Không tải được Chromium 109 từ ${host}, thử mirror khác...`);
    }
  }
  if (!ok) throw new Error('Không tải được Chromium 109 (cho Server 2012 R2) từ mirror nào.');
  const legacyDirs = fs.readdirSync(path.join(OUT, 'browsers-legacy')).filter((d) => d.startsWith('chromium-'));
  console.log('Chromium cho Windows cũ:', legacyDirs.join(', '));
}

if (process.platform === 'win32') fs.copyFileSync(process.execPath, path.join(OUT, 'node.exe'));
else console.warn('Cảnh báo: không phải Windows nên không kèm node.exe (gói chỉ để thử).');
const version = JSON.parse(fs.readFileSync(path.join(BOT, 'package.json'), 'utf8')).version;
fs.writeFileSync(path.join(OUT, 'VERSION.txt'), `AZ Bot KPI Fanpage ${version}\nNode ${process.version}\n`);
console.log('Gói ở', OUT);
