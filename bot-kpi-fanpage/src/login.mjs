// Mở CHROMIUM THẬT (cửa sổ) của bot để BẠN tự đăng nhập / xác minh tài khoản Facebook (bot không bao giờ hỏi hay lưu mật khẩu).
//
//   node src/login.mjs                         phiên đang dùng (xem Facebook đang hiện gì, làm bước xác minh)
//   node src/login.mjs --fresh                 trình duyệt TRỐNG (bỏ cookie cũ) -> đăng nhập lại từ đầu, lưu làm phiên đang dùng
//   node src/login.mjs --fresh --backup        trình duyệt trống -> đăng nhập tài khoản KHÁC, lưu làm phiên dự phòng
//   node src/login.mjs --session <id>          mở 1 phiên dự phòng (đăng nhập / xác minh lại nó)
//   --label "Nick phụ 1"                       nhãn cho phiên khi lưu
//
// Khi Facebook vào được (không còn ở trang đăng nhập / xác minh) bot LƯU PHIÊN, cửa sổ VẪN MỞ để bạn xem tiếp (vd mở tab Reels
// của 1 Page); đóng cửa sổ khi xong, bot lưu lần cuối. Còn ở trang xác minh / "Invalid request" thì KHÔNG lưu.
// Trên VPS: bấm nút "Mở Chromium (cửa sổ)" trong giao diện bot (bot mở cửa sổ này trong phiên RDP đang đăng nhập), hoặc
// Start Menu > AZ Bot KPI Fanpage > "Dang nhap Facebook".
import { openBrowser, SESSION_FILE } from './browser.mjs';
import { sessionStateOf } from './facebook.mjs';
import { accountIdOf, ACTIVE_ID, isLoggedInState, markManualLogin, saveBackup, writeActiveState, writeBackupState } from './fb-sessions.mjs';
import { config } from './common.mjs';

const TIMEOUT_MIN = 30;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const argv = process.argv.slice(2);
const opt = (name) => {
  const i = argv.indexOf(name);
  return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : undefined;
};
const fresh = argv.includes('--fresh');
const asBackup = argv.includes('--backup');
const label = (opt('--label') ?? '').slice(0, 60);
const sessionArg = opt('--session');
const sessionId = fresh ? null : sessionArg && sessionArg !== ACTIVE_ID ? sessionArg : ACTIVE_ID;

const { browser, ctx, page, close } = await openBrowser({ headless: false, sessionId });
let closedByUser = false;
browser.on('disconnected', () => (closedByUser = true));
await page.goto('https://www.facebook.com/', { waitUntil: 'domcontentloaded', timeout: 60000 }).catch(() => {});
console.log(
  fresh
    ? 'Đã mở Chromium TRỐNG (không dùng cookie cũ). Đăng nhập tài khoản Facebook trong cửa sổ vừa mở (kể cả bước xác minh nếu có).'
    : `Đã mở Chromium bằng ${sessionId === ACTIVE_ID ? 'phiên đang dùng' : `phiên dự phòng ${sessionId}`}. Xem Facebook đang hiện gì, đăng nhập / xác minh nếu được hỏi.`,
);
console.log('Gặp "Invalid request / please try starting the flow from beginning": đóng cửa sổ, mở lại bằng nút "Đăng nhập lại từ đầu".');
console.log(`Vào được Facebook bot tự lưu phiên, cửa sổ vẫn mở để bạn xem tiếp. Đóng cửa sổ khi xong (tự đóng sau ${TIMEOUT_MIN} phút).`);

/** Lưu phiên đúng chỗ. Trả mô tả hoặc null nếu chưa lưu được. */
async function save() {
  const state = await ctx.storageState();
  if (!isLoggedInState(state)) return null;
  const check = { status: 'ok', detail: 'Đăng nhập thủ công bằng Chromium (cửa sổ)', at: new Date().toISOString(), accountId: accountIdOf(state) };
  if (asBackup) {
    const id = saveBackup(state, { label, max: Math.max(1, config.fbBackupMax), check });
    return `phiên DỰ PHÒNG ${id}`;
  }
  if (sessionId && sessionId !== ACTIVE_ID) return writeBackupState(sessionId, state) ? `phiên dự phòng ${sessionId}` : null;
  writeActiveState(state, { label: label || undefined, check });
  return `phiên ĐANG DÙNG (${SESSION_FILE})`;
}

let savedAs = null;
let lastSaveAt = 0;
let lastStatus = '';
const deadline = Date.now() + TIMEOUT_MIN * 60 * 1000;
while (!closedByUser && Date.now() < deadline) {
  try {
    const st = await sessionStateOf(page);
    const cookies = await ctx.cookies('https://www.facebook.com');
    const ok = st.status === 'ok' && cookies.some((c) => c.name === 'c_user');
    const now = ok ? 'ok' : st.status;
    if (now !== lastStatus) {
      lastStatus = now;
      if (!ok) console.log(st.status === 'checkpoint' ? `Facebook đang bắt xác minh: ${st.detail}. Làm theo hướng dẫn trên cửa sổ.` : 'Chưa đăng nhập Facebook.');
    }
    // Lưu khi vừa vào được, rồi cứ 30 giây lưu lại (cookie mới nhất) phòng khi bạn đóng cửa sổ.
    if (ok && Date.now() - lastSaveAt > 30_000) {
      await sleep(3000); // cho Facebook ghi nốt cookie
      const r = await save();
      lastSaveAt = Date.now();
      if (r) markManualLogin();
      if (r && !savedAs) console.log(`\nĐÃ LƯU ${r}. Có thể xem tiếp (vd mở tab Reels của 1 Page) rồi đóng cửa sổ.`);
      savedAs = r ?? savedAs;
    }
  } catch {
    if (closedByUser) break;
  }
  await sleep(2000);
}

if (!closedByUser) await close().catch(() => {});
if (savedAs) {
  console.log(`\nXONG: đã lưu ${savedAs}.`);
  console.log('Bot sẽ tự kiểm tra lại phiên và dùng ở lượt quét kế tiếp. Không cần làm gì thêm.');
} else {
  console.log('\nCHƯA lưu phiên nào (Facebook chưa vào được: còn ở trang đăng nhập / xác minh, hoặc cửa sổ bị đóng sớm). Mở lại để làm tiếp.');
  process.exitCode = 1;
}
