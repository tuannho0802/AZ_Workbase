// Mở trình duyệt của bot để BẠN tự đăng nhập tài khoản FB A (bot không bao giờ hỏi hay lưu mật khẩu).
// Đăng nhập xong thì đóng cửa sổ trình duyệt. Phiên đăng nhập được giữ trong thư mục profile/.
import { openBrowser } from './browser.mjs';

const { ctx, page } = await openBrowser({ headless: false });
await page.goto('https://www.facebook.com/');
console.log('Đã mở Facebook. Hãy đăng nhập tài khoản FB A trong cửa sổ vừa mở, xong thì ĐÓNG cửa sổ đó.');
await new Promise((resolve) => ctx.on('close', resolve));
console.log('Đã lưu phiên đăng nhập. Từ giờ bot dùng phiên này để quét.');
