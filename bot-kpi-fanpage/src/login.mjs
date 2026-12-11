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
import { accountIdOf, ACTIVE_ID, isLoggedInState, markManualLogin, readSessionState, saveBackup, writeActiveState, writeBackupState } from './fb-sessions.mjs';
import { config, log } from './common.mjs';
import { clearManualWindow, markManualWindow } from './manual-window.mjs';
import { nativeSession, profileDirFor } from './native-login.mjs';
import fs from 'node:fs';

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

/** Lưu 1 phiên (state Playwright) đúng chỗ. Trả { desc, id? } hoặc null nếu chưa đăng nhập. */
function saveState(state, how = 'Chromium (cửa sổ)') {
  if (!isLoggedInState(state)) return null;
  const check = { status: 'ok', detail: `Đăng nhập thủ công bằng ${how}`, at: new Date().toISOString(), accountId: accountIdOf(state) };
  if (asBackup) {
    const id = saveBackup(state, { label, max: Math.max(1, config.fbBackupMax), check });
    return { desc: `phiên DỰ PHÒNG ${id}`, id };
  }
  if (sessionId && sessionId !== ACTIVE_ID) return writeBackupState(sessionId, state) ? { desc: `phiên dự phòng ${sessionId}`, id: sessionId } : null;
  writeActiveState(state, { label: label || undefined, check });
  return { desc: `phiên ĐANG DÙNG (${SESSION_FILE})`, id: ACTIVE_ID };
}

// v1.2.2 - MẶC ĐỊNH: CHROMIUM THƯỜNG (không điều khiển tự động, có hồ sơ lưu lại - không phải ẩn danh). Cửa sổ do Playwright
// điều khiển hay bị Facebook báo "Invalid request" ở bước xác minh. Thêm `--automated` (hoặc LOGIN_NATIVE=0) = cách cũ.
if (!argv.includes('--automated') && process.env.LOGIN_NATIVE !== '0') {
  const key = asBackup ? `new-${Date.now()}` : fresh ? `fresh-${Date.now()}` : sessionId;
  const dir = profileDirFor(key);
  say(
    browse
      ? 'Mở Chromium THƯỜNG (như mở tay, hồ sơ riêng của bot - không phải ẩn danh) bằng phiên đang dùng để bạn LƯỚT FACEBOOK. Bot tạm hoãn quét trong lúc cửa sổ mở.'
      : fresh || asBackup
        ? 'Mở Chromium THƯỜNG, TRỐNG (hồ sơ mới) - đăng nhập tài khoản Facebook, làm cả bước xác minh nếu được hỏi.'
        : `Mở Chromium THƯỜNG bằng ${sessionId === ACTIVE_ID ? 'phiên đang dùng' : `phiên dự phòng ${sessionId}`} - xem Facebook, đăng nhập / xác minh nếu được hỏi.`,
  );
  say('XONG thì ĐÓNG cửa sổ Chromium: lúc đó bot mới lưu phiên. Giữ cửa sổ đen này mở tới khi báo XONG.');
  const timer = setInterval(mark, 20_000);
  try {
    const state = await nativeSession({
      profileDir: dir,
      seedState: fresh || asBackup ? null : readSessionState(sessionId),
      say,
      onWait: mark,
    });
    clearInterval(timer);
    const r = state ? saveState(state, 'Chromium thường') : null;
    if (r) {
      // Hồ sơ đăng nhập mới -> thành hồ sơ của đúng phiên đó (lần sau mở là còn đăng nhập).
      const target = profileDirFor(r.id);
      if (target !== dir) {
        fs.rmSync(target, { recursive: true, force: true });
        try {
          fs.renameSync(dir, target);
        } catch {}
      }
      markManualLogin();
      say(`XONG: đã lưu ${r.desc}. Bot tự kiểm tra lại phiên và quét tiếp như thường.`);
    } else {
      if (fresh || asBackup) fs.rmSync(dir, { recursive: true, force: true });
      say('CHƯA lưu phiên nào: Facebook chưa vào được (còn ở trang đăng nhập / xác minh). Mở lại để làm tiếp.');
      process.exitCode = 1;
    }
    clearManualWindow();
    process.exit();
  } catch (e) {
    clearInterval(timer);
    say(`Không mở được Chromium thường (${String(e?.message ?? e).split('\n')[0].slice(0, 200)}) -> dùng cửa sổ Chromium kiểu cũ.`);
  }
}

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

/** Lưu phiên đúng chỗ (cửa sổ kiểu cũ). Trả mô tả hoặc null nếu chưa lưu được. */
async function save() {
  const r = saveState(await ctx.storageState());
  return r ? r.desc : null;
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
