// Kiểm tra toàn bộ đường nối bot -> backend trước khi chạy thật:  npm run check
//   1) File .env đủ biến   2) Gọi được backend + đúng secret   3) Lấy được danh sách Page (DB đã migrate)
//   4) Đã tải Chromium     5) (tuỳ chọn --fb) Facebook còn đăng nhập trong trình duyệt của bot
// Mỗi bước sai đều in ra CÁCH SỬA cụ thể. Thoát mã 1 nếu có bước lỗi.
import fs from 'node:fs';
import { chromium } from 'playwright';
import { createApi, normalizeApiUrl } from './api.mjs';
import { openBrowser, PROFILE_DIR } from './browser.mjs';
import { config, HOST, VERSION } from './common.mjs';

const args = new Set(process.argv.slice(2));
let failed = 0;
const ok = (m) => console.log(`  [OK]  ${m}`);
const warn = (m) => console.log(`  [!!]  ${m}`);
const bad = (m) => {
  failed++;
  console.log(`  [LỖI] ${m}`);
};

console.log(`\nKiểm tra bot KPI Fanpage v${VERSION} trên máy ${HOST}\n`);

// 1) .env
console.log('1. Cấu hình (.env)');
const { base, warning } = normalizeApiUrl(config.apiUrl);
if (!config.apiUrl) bad('Thiếu AZ_API_URL. Mở file .env, điền địa chỉ BACKEND + /api.');
else ok(`AZ_API_URL = ${base}`);
if (warning) warn(warning);
if (!config.secret) bad('Thiếu FANPAGE_KPI_BOT_SECRET. Điền GIỐNG HỆT giá trị đặt ở backend.');
else if (config.secret.length < 20) warn('FANPAGE_KPI_BOT_SECRET ngắn hơn 20 ký tự, nên đổi chuỗi dài, ngẫu nhiên hơn.');
else ok('FANPAGE_KPI_BOT_SECRET đã có');
if (/localhost|127\.0\.0\.1/.test(base)) warn('Đang trỏ vào backend LOCAL. Chạy thật với web Vercel thì đổi sang domain backend production.');

// 2) + 3) Backend
if (config.apiUrl && config.secret) {
  console.log('\n2. Kết nối backend');
  const api = createApi(config.apiUrl, config.secret);
  let reachable = false;
  try {
    const r = await api.ping();
    reachable = true;
    const skew = Math.abs(Date.now() - new Date(r.serverTime).getTime());
    ok(`Backend trả lời, secret đúng (giờ server lệch ${Math.round(skew / 1000)}s)`);
    if (skew > 5 * 60 * 1000) warn('Đồng hồ máy này lệch giờ server hơn 5 phút - chỉnh lại giờ Windows (tự động đồng bộ).');
  } catch (e) {
    if (e.status === 404) {
      // Backend bản cũ chưa có /ping -> thử thẳng /pages
      warn('Backend chưa có API /fanpage-kpi-bot/ping (bản cũ). Thử API lấy danh sách Page...');
      reachable = true;
    } else bad(e.message);
  }

  if (reachable) {
    console.log('\n3. Dữ liệu (danh sách Page cần quét)');
    try {
      const pages = await api.listPages();
      if (pages.length) ok(`Lấy được ${pages.length} Page Facebook: ${pages.slice(0, 5).map((p) => p.name).join(', ')}${pages.length > 5 ? '...' : ''}`);
      else warn('Kết nối OK nhưng module Fanpage chưa có Page Facebook nào (chưa lưu trữ). Thêm Page trên web trước.');
    } catch (e) {
      bad(e.message);
    }
    try {
      await api.heartbeat({ status: 'idle', host: HOST, version: VERSION, pollSeconds: config.pollSeconds, message: 'Đang chạy npm run check', claim: false });
      ok('Gửi heartbeat được -> trang Báo cáo KPI Fanpage sẽ hiện bot Online (nút "Quét ngay" dùng được khi chạy agent)');
    } catch (e) {
      if (e.status === 404) warn('Backend chưa có API heartbeat (bản cũ) -> chưa dùng được nút "Quét ngay" trên web. Deploy backend mới nhất.');
      else bad(e.message);
    }
  }
}

// 4) Chromium
console.log('\n4. Trình duyệt của bot');
if (process.env.BROWSER_PATH) {
  if (fs.existsSync(process.env.BROWSER_PATH)) ok(`Dùng trình duyệt ở BROWSER_PATH: ${process.env.BROWSER_PATH}`);
  else bad(`BROWSER_PATH không tồn tại: ${process.env.BROWSER_PATH}`);
} else if (fs.existsSync(chromium.executablePath())) ok('Đã tải Chromium của Playwright');
else bad('Chưa tải Chromium. Chạy: npm run setup');

// 5) Facebook
console.log('\n5. Đăng nhập Facebook');
if (!fs.existsSync(PROFILE_DIR)) bad('Chưa đăng nhập lần nào. Chạy: npm run login (đăng nhập tài khoản FB theo dõi các Page, xong đóng cửa sổ).');
else if (!args.has('--fb')) ok('Đã có hồ sơ đăng nhập (thêm --fb để mở Facebook kiểm tra phiên còn sống)');
else {
  try {
    const { ctx, page } = await openBrowser({ headless: true });
    try {
      await page.goto('https://www.facebook.com/', { waitUntil: 'domcontentloaded', timeout: 60000 });
      await page.waitForTimeout(3000);
      const loginForm = await page.$('input[name="pass"]');
      if (loginForm || page.url().includes('/login')) bad('Facebook đã đăng xuất. Chạy: npm run login');
      else ok('Facebook vẫn đăng nhập');
    } finally {
      await ctx.close();
    }
  } catch (e) {
    bad(`Không mở được trình duyệt: ${String(e.message).split('\n')[0]}`);
  }
}

console.log(failed ? `\n=> Có ${failed} lỗi cần sửa (xem cách sửa ở trên).\n` : '\n=> Tất cả OK. Chạy bot: npm run agent (hoặc bấm đúp chay-bot.cmd).\n');
process.exit(failed ? 1 : 0);
