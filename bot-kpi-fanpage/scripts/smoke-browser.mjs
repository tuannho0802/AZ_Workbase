// Thử mở trình duyệt đúng như bot sẽ mở (chạy ẩn), nạp 1 trang và in phiên bản. Dùng trong CI sau khi đóng gói:
//   node scripts/smoke-browser.mjs                       Chromium mới
//   AZ_BOT_FORCE_LEGACY=1 node scripts/smoke-browser.mjs Chromium 109 (nhánh Windows Server 2012 R2)
// Thêm --facebook để mở thử facebook.com (kiểm tra Facebook có chặn trình duyệt này không).
import { openBrowser } from '../src/browser.mjs';

const { page, close, legacy, version } = await openBrowser({ headless: true });
try {
  await page.goto('data:text/html,<title>az-ok</title><h1>AZ</h1>');
  const title = await page.title();
  const ua = await page.evaluate(() => navigator.userAgent);
  console.log(JSON.stringify({ legacy, version, title, ua }));
  if (title !== 'az-ok') throw new Error('Trình duyệt không nạp được trang thử');
  if (/Headless/i.test(ua)) throw new Error('User-agent vẫn lộ HeadlessChrome');
  if (process.argv.includes('--facebook')) {
    await page.goto('https://www.facebook.com/', { waitUntil: 'domcontentloaded', timeout: 60000 });
    const text = (await page.evaluate(() => document.body.innerText)).slice(0, 300).replace(/\s+/g, ' ');
    const unsupported = /not supported|không được hỗ trợ|update your browser|cập nhật trình duyệt/i.test(text);
    console.log(JSON.stringify({ facebook: page.url(), unsupported, text: text.slice(0, 120) }));
  }
} finally {
  await close();
}
