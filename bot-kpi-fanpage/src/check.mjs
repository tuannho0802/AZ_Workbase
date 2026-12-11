// Kiểm tra toàn bộ đường nối bot -> backend trước khi chạy thật:  npm run check
//   1) File .env đủ biến   2) Gọi được backend + đúng secret   3) Lấy được danh sách Page (DB đã migrate)
//   4) Đã tải Chromium     5) (tuỳ chọn --fb) Facebook còn đăng nhập trong trình duyệt của bot
// Mỗi bước sai đều in ra CÁCH SỬA cụ thể. Thoát mã 1 nếu có bước lỗi.
import './safe-console.mjs';
import { createApi, normalizeApiUrl } from './api.mjs';
import { checkBackendContract } from './backend-contract.mjs';
import { browserInfo, hasSession, openBrowser, SESSION_FILE } from './browser.mjs';
import { checkFacebookSession } from './facebook.mjs';
import { config, ENV_FILE, HOST, VERSION } from './common.mjs';
import { HOW_TO_EDIT_CONFIG, HOW_TO_LOGIN, IS_INSTALLED, IS_LEGACY_WINDOWS } from './paths.mjs';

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
console.log(`1. Cấu hình (${ENV_FILE})`);
const { base, warning } = normalizeApiUrl(config.apiUrl);
if (!config.apiUrl) bad(`Thiếu AZ_API_URL (địa chỉ BACKEND + /api). Sửa: ${HOW_TO_EDIT_CONFIG}.`);
else ok(`AZ_API_URL = ${base}`);
if (warning) warn(warning);
if (!config.secret) bad(`Thiếu FANPAGE_KPI_BOT_SECRET (giống hệt giá trị đặt ở backend). Sửa: ${HOW_TO_EDIT_CONFIG}.`);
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
      await api.heartbeat({ status: 'idle', host: HOST, version: VERSION, pollSeconds: config.pollSeconds, message: 'Đang kiểm tra kết nối', claim: false });
      ok('Gửi heartbeat được -> trang Báo cáo KPI Fanpage sẽ hiện bot Online (nút "Quét ngay" dùng được khi chạy agent)');
    } catch (e) {
      if (e.status === 404) warn('Backend chưa có API heartbeat (bản cũ) -> chưa dùng được nút "Quét ngay" trên web. Deploy backend mới nhất.');
      else bad(e.message);
    }
    // v1.1.5: đủ các API bot dùng khi quét (chỉ đọc / gửi dữ liệu cố ý sai để backend từ chối - KHÔNG ghi gì vào DB).
    console.log('\n3b. API bot dùng khi quét (không ghi dữ liệu)');
    try {
      for (const r of await checkBackendContract(api, { startHour: config.startHour })) (r.level === 'ok' ? ok : r.level === 'warn' ? warn : bad)(`${r.name}: ${r.msg}`);
    } catch (e) {
      bad(e.message);
    }
  }
}

// 4) Trình duyệt
console.log(`\n4. Trình duyệt của bot${IS_LEGACY_WINDOWS ? ' (Windows cũ: dùng Chromium 109)' : ''}`);
try {
  const b = await browserInfo();
  if (b.installed) ok(`Có trình duyệt: ${b.executable}`);
  else bad(`Chưa có trình duyệt (${b.executable || 'không tìm thấy'}). ${IS_INSTALLED ? 'Cài lại bằng bộ cài.' : 'Chạy: npm run setup'}`);
} catch (e) {
  bad(String(e.message).split('\n')[0]);
}

// 5) Facebook
console.log('\n5. Đăng nhập Facebook');
if (!hasSession()) bad(`Chưa đăng nhập Facebook trên máy này. Làm: ${HOW_TO_LOGIN}.`);
else if (!args.has('--fb')) ok(`Đã có phiên đăng nhập (${SESSION_FILE}). Thêm --fb để mở Facebook kiểm tra phiên còn sống.`);
else {
  try {
    const { page, close } = await openBrowser({ headless: true });
    try {
      const chk = await checkFacebookSession(page);
      if (chk.status === 'ok') ok(`Facebook vẫn đăng nhập${chk.accountId ? ` (tài khoản …${String(chk.accountId).slice(-4)})` : ''}`);
      else if (chk.status === 'checkpoint') bad(`Facebook đang BẮT XÁC MINH tài khoản (${chk.detail}). Mở Chromium (nút "Mở Chromium" / "Đăng nhập lại từ đầu" trong giao diện bot) để xác minh, hoặc đổi phiên dự phòng.`);
      else if (chk.status === 'logged_out') bad(`Facebook đã ĐĂNG XUẤT. Đăng nhập lại: ${HOW_TO_LOGIN}.`);
      else bad(chk.detail);
    } finally {
      await close();
    }
  } catch (e) {
    bad(`Không mở được trình duyệt: ${String(e.message).split('\n')[0]}`);
  }
}

console.log(failed ? `\n=> Có ${failed} lỗi cần sửa (xem cách sửa ở trên).\n` : IS_INSTALLED ? '\n=> Tất cả OK. Bot đang chạy nền (tác vụ "AZ Bot KPI Fanpage").\n' : '\n=> Tất cả OK. Chạy bot: npm run agent (hoặc bấm đúp chay-bot.cmd).\n');
process.exit(failed ? 1 : 0);
