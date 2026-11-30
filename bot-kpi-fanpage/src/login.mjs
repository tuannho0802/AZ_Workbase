// Mở trình duyệt của bot để BẠN tự đăng nhập tài khoản Facebook theo dõi các Page (bot không bao giờ hỏi hay lưu mật khẩu).
// Đăng nhập xong bot tự nhận ra, lưu phiên vào fb-session.json rồi tự đóng cửa sổ. Tác vụ nền dùng lại phiên này.
// Trên VPS: chạy bằng shortcut "Dang nhap Facebook" (Start Menu > AZ Bot KPI Fanpage), qua RDP, để Facebook thấy đúng IP của VPS.
import { openBrowser, SESSION_FILE } from './browser.mjs';

const TIMEOUT_MIN = 20;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const { browser, ctx, page, saveSession, close } = await openBrowser({ headless: false });
let closedByUser = false;
browser.on('disconnected', () => (closedByUser = true));
await page.goto('https://www.facebook.com/', { waitUntil: 'domcontentloaded', timeout: 60000 }).catch(() => {});
console.log('Đã mở Facebook. Đăng nhập tài khoản theo dõi các Page trong cửa sổ vừa mở (kể cả bước xác minh 2 lớp nếu có).');
console.log(`Đăng nhập xong bot tự lưu và đóng cửa sổ. Tối đa ${TIMEOUT_MIN} phút.`);

let ok = false;
const deadline = Date.now() + TIMEOUT_MIN * 60 * 1000;
while (!closedByUser && Date.now() < deadline) {
  try {
    const cookies = await ctx.cookies('https://www.facebook.com');
    const loggedIn = cookies.some((c) => c.name === 'c_user');
    // Còn ở trang checkpoint/2FA thì chờ tiếp, chưa coi là xong.
    if (loggedIn && !/checkpoint|two_step|login/.test(page.url())) {
      await sleep(4000); // cho Facebook ghi nốt cookie
      ok = await saveSession();
      if (ok) break;
    }
  } catch {
    break;
  }
  await sleep(2000);
}

if (!closedByUser) await close();
if (ok) {
  console.log(`\nĐÃ LƯU phiên đăng nhập: ${SESSION_FILE}`);
  console.log('Bot (tác vụ nền) sẽ dùng phiên này ở lần quét kế tiếp. Không cần làm gì thêm.');
} else {
  console.log('\nCHƯA lưu được phiên đăng nhập (cửa sổ bị đóng trước khi đăng nhập xong, hoặc quá thời gian). Chạy lại lệnh đăng nhập.');
  process.exitCode = 1;
}
