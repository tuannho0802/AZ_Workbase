// Mở CHROMIUM THẬT (cửa sổ) của bot để BẠN tự đăng nhập / xác minh tài khoản Facebook (bot không bao giờ hỏi hay lưu mật khẩu).
//
//   node src/login.mjs                         phiên đang dùng (xem Facebook đang hiện gì, làm bước xác minh)
//   node src/login.mjs --fresh                 trình duyệt TRỐNG (bỏ cookie cũ) -> đăng nhập lại từ đầu, lưu làm phiên đang dùng
//   node src/login.mjs --fresh --backup        trình duyệt trống -> đăng nhập tài khoản KHÁC, lưu làm phiên dự phòng
//   node src/login.mjs --session <id>          mở 1 phiên dự phòng (đăng nhập / xác minh lại nó)
//   node src/login.mjs --browse                v1.2.0: phiên đang dùng, để BẠN LƯỚT FACEBOOK BẰNG TAY (giữ tối đa 3 giờ, lưu cookie mới định kỳ)
//   --label "Nick phụ 1"                       nhãn cho phiên khi lưu
//
// Khi Facebook vào được (không còn ở trang đăng nhập / xác minh) bot LƯU PHIÊN, cửa sổ VẪN MỞ để bạn xem tiếp (vd mở tab Reels
// của 1 Page); đóng cửa sổ khi xong, bot lưu lần cuối. Còn ở trang xác minh / "Invalid request" thì KHÔNG lưu.
// Trên VPS: bấm nút "Mở Chromium (cửa sổ)" trong giao diện bot (bot mở cửa sổ này trong phiên RDP đang đăng nhập), hoặc
// Start Menu > AZ Bot KPI Fanpage > "Dang nhap Facebook".
import './safe-console.mjs';
import { openBrowser, SESSION_FILE } from './browser.mjs';
import { sessionStateOf } from './facebook.mjs';
import { accountIdOf, ACTIVE_ID, isLoggedInState, markManualLogin, saveBackup, writeActiveState, writeBackupState } from './fb-sessions.mjs';
import { config, log } from './common.mjs';
import { clearManualWindow, markManualWindow } from './manual-window.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const argv = process.argv.slice(2);
const opt = (name) => {
  const i = argv.indexOf(name);
  return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : undefined;
};
const fresh = argv.includes('--fresh');
const browse = argv.includes('--browse') && !fresh;
// Lướt tay: giữ cửa sổ lâu hơn; đăng nhập / xác minh: 30 phút như cũ.
const TIMEOUT_MIN = browse ? 180 : 30;
const SAVE_EVERY_MS = browse ? 120_000 : 30_000;
// v1.2.0: mọi thông báo vừa in ra cửa sổ, vừa ghi vào nhật ký bot (giao diện bot > Nhật ký) - console lỗi vẫn xem được.
const say = (msg) => log(`[Chromium${browse ? ' - lướt tay' : ''}] ${msg}`);
const asBackup = argv.includes('--backup');
const label = (opt('--label') ?? '').slice(0, 60);
const sessionArg = opt('--session');
const sessionId = fresh ? null : sessionArg && sessionArg !== ACTIVE_ID ? sessionArg : ACTIVE_ID;

const startedAt = new Date().toISOString();
const mark = () => markManualWindow({ mode: browse ? 'browse' : fresh ? 'fresh' : 'login', startedAt });
mark();
process.on('exit', () => clearManualWindow());
let opened;
try {
  opened = await openBrowser({ headless: false, sessionId });
} catch (e) {
  // Không mở được trình duyệt: báo rõ (cửa sổ console + nhật ký bot) thay vì lỗi Node khó đọc.
  say(`KHÔNG mở được Chromium: ${String(e?.message ?? e).split('\n')[0].slice(0, 300)}`);
  say('Thử lại sau vài giây. Vẫn lỗi: giao diện bot > "Kiểm tra toàn bộ" để xem trình duyệt của bot còn đủ không.');
  clearManualWindow();
  process.exit(1);
}
const { browser, ctx, page, close } = opened;
let closedByUser = false;
browser.on('disconnected', () => (closedByUser = true));
await page.goto('https://www.facebook.com/', { waitUntil: 'domcontentloaded', timeout: 60000 }).catch(() => {});
if (browse) {
  say('Đã mở Chromium bằng phiên đang dùng để bạn LƯỚT FACEBOOK BẰNG TAY (xem bảng tin, reel, thả cảm xúc... như bình thường).');
  say(`Bot TẠM HOÃN tự quét trong lúc cửa sổ mở, cookie mới được lưu mỗi 2 phút. Đóng cửa sổ Chromium khi xong (tự đóng sau ${TIMEOUT_MIN / 60} giờ).`);
} else {
  say(
    fresh
      ? 'Đã mở Chromium TRỐNG (không dùng cookie cũ). Đăng nhập tài khoản Facebook trong cửa sổ vừa mở (kể cả bước xác minh nếu có).'
      : `Đã mở Chromium bằng ${sessionId === ACTIVE_ID ? 'phiên đang dùng' : `phiên dự phòng ${sessionId}`}. Xem Facebook đang hiện gì, đăng nhập / xác minh nếu được hỏi.`,
  );
  say('Gặp "Invalid request / please try starting the flow from beginning": đóng cửa sổ, mở lại bằng nút "Đăng nhập lại từ đầu".');
  say(`Vào được Facebook bot tự lưu phiên, cửa sổ vẫn mở để bạn xem tiếp. Đóng cửa sổ khi xong (tự đóng sau ${TIMEOUT_MIN} phút).`);
}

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
let lastMarkAt = Date.now();
const deadline = Date.now() + TIMEOUT_MIN * 60 * 1000;
while (!closedByUser && Date.now() < deadline) {
  if (Date.now() - lastMarkAt > 20_000) {
    mark();
    lastMarkAt = Date.now();
  }
  try {
    const st = await sessionStateOf(page);
    const cookies = await ctx.cookies('https://www.facebook.com');
    const ok = st.status === 'ok' && cookies.some((c) => c.name === 'c_user');
    const now = ok ? 'ok' : st.status;
    if (now !== lastStatus) {
      lastStatus = now;
      if (!ok) say(st.status === 'checkpoint' ? `Facebook đang bắt xác minh: ${st.detail}. Làm theo hướng dẫn trên cửa sổ.` : 'Chưa đăng nhập Facebook.');
    }
    // Lưu khi vừa vào được, rồi cứ 30 giây (lướt tay: 2 phút) lưu lại cookie mới nhất phòng khi bạn đóng cửa sổ.
    if (ok && Date.now() - lastSaveAt > SAVE_EVERY_MS) {
      await sleep(3000); // cho Facebook ghi nốt cookie
      const r = await save();
      lastSaveAt = Date.now();
      if (r) markManualLogin();
      if (r && !savedAs) say(`ĐÃ LƯU ${r}. ${browse ? 'Cứ lướt tiếp, đóng cửa sổ khi xong.' : 'Có thể xem tiếp (vd mở tab Reels của 1 Page) rồi đóng cửa sổ.'}`);
      savedAs = r ?? savedAs;
    }
  } catch {
    if (closedByUser) break;
  }
  await sleep(2000);
}

if (!closedByUser) await close().catch(() => {});
clearManualWindow();
if (savedAs) {
  say(`XONG: đã lưu ${savedAs}. Bot tự kiểm tra lại phiên và quét tiếp như thường.`);
} else {
  say('CHƯA lưu phiên nào (Facebook chưa vào được: còn ở trang đăng nhập / xác minh, hoặc cửa sổ bị đóng sớm). Mở lại để làm tiếp.');
  process.exitCode = 1;
}
