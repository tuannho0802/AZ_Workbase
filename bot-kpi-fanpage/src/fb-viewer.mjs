// "TRÌNH DUYỆT FACEBOOK CỦA BOT" (v1.0.3) - xem và thao tác Facebook NGAY TRONG GIAO DIỆN BOT, kể cả bản Production.
//
// Vì sao: bản VPS chạy nền bằng tài khoản SYSTEM (không có màn hình) nên KHÔNG mở được cửa sổ Chromium cho người dùng.
// Cách làm: agent mở Chromium ẨN bằng đúng phiên đăng nhập / IP / user-agent của bot, giao diện bot (http://127.0.0.1:<cổng>)
// hiện ẢNH CHỤP màn hình trang và chuyển cú bấm chuột / phím gõ của bạn vào trang. Dùng để:
//  - xem Facebook đang hiện gì với bot (trang chủ, tab Reels của 1 Page, trang xác minh...),
//  - tự đăng nhập lại / làm bước xác minh (checkpoint, mã 2 lớp) -> lưu thành phiên đang dùng,
//  - đăng nhập 1 tài khoản Facebook KHÁC -> lưu thành phiên dự phòng.
// Mật khẩu / mã bạn gõ đi thẳng vào trang Facebook trong trình duyệt của bot (chỉ qua 127.0.0.1), bot KHÔNG lưu lại.
// Chỉ 1 trình duyệt xem cùng lúc; không thao tác 15 phút thì tự đóng (lưu cookie mới nhất của phiên đã mở).
import { openBrowser } from './browser.mjs';
import { sessionStateOf } from './facebook.mjs';
import { accountIdOf, ACTIVE_ID, isLoggedInState, saveBackup, writeActiveState } from './fb-sessions.mjs';

export const VIEW_W = 1280;
export const VIEW_H = 900;
const IDLE_MS = 15 * 60 * 1000;
const KEYS = new Set(['Enter', 'Backspace', 'Tab', 'Escape', 'Delete', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End', 'PageUp', 'PageDown']);

let v = null; // { b, sessionId, startedAt, lastActive, timer }

export const viewerOpen = () => !!v;
export function viewerInfo() {
  return v ? { open: true, sessionId: v.sessionId, startedAt: v.startedAt, lastActive: new Date(v.lastActive).toISOString() } : { open: false };
}

const touch = () => {
  if (!v) return;
  v.lastActive = Date.now();
  clearTimeout(v.timer);
  v.timer = setTimeout(() => void stopViewer({ reason: 'không thao tác 15 phút' }), IDLE_MS);
};

/** Mở trình duyệt xem. `sessionId`: 'active' | id phiên dự phòng | null (trình duyệt trống để đăng nhập tài khoản mới). */
export async function startViewer({ sessionId = ACTIVE_ID, url = 'https://www.facebook.com/', log = () => {}, deps = { openBrowser } } = {}) {
  if (v) await stopViewer({ reason: 'mở lại' });
  const b = await deps.openBrowser({ headless: true, sessionId });
  await b.page.setViewportSize?.({ width: VIEW_W, height: VIEW_H }).catch(() => {});
  v = { b, sessionId, startedAt: new Date().toISOString(), lastActive: Date.now(), timer: null };
  touch();
  log(`Mở "Trình duyệt Facebook của bot" (${sessionId === ACTIVE_ID ? 'phiên đang dùng' : sessionId ? `phiên dự phòng ${sessionId}` : 'trình duyệt trống - đăng nhập tài khoản mới'}).`);
  await b.page.goto(safeUrl(url), { waitUntil: 'domcontentloaded', timeout: 60000 }).catch(() => {});
  return viewerInfo();
}

/** Chỉ cho mở trang Facebook (giao diện bot không phải trình duyệt đa năng). */
export function safeUrl(u) {
  const s = String(u || '').trim();
  if (!s) return 'https://www.facebook.com/';
  const withProto = /^https?:\/\//i.test(s) ? s : `https://${s}`;
  let parsed;
  try {
    parsed = new URL(withProto);
  } catch {
    throw new Error('Địa chỉ không hợp lệ');
  }
  if (!/(^|\.)(facebook\.com|fb\.com|fb\.me|messenger\.com)$/i.test(parsed.hostname)) throw new Error('Chỉ mở được trang Facebook (facebook.com).');
  parsed.protocol = 'https:';
  return parsed.toString();
}

const need = () => {
  if (!v) throw new Error('Trình duyệt Facebook của bot chưa mở.');
  return v.b.page;
};

/** Ảnh chụp hiện tại (JPEG base64) + địa chỉ + trạng thái phiên đọc từ trang. */
export async function viewerFrame() {
  const page = need();
  const [buf, st] = await Promise.all([page.screenshot({ type: 'jpeg', quality: 60 }), sessionStateOf(page)]);
  const cookies = await page.context().cookies('https://www.facebook.com').catch(() => []);
  return {
    image: `data:image/jpeg;base64,${buf.toString('base64')}`,
    width: VIEW_W,
    height: VIEW_H,
    url: page.url(),
    title: await page.title().catch(() => ''),
    session: { status: st.status, detail: st.detail, accountId: cookies.find((c) => c.name === 'c_user')?.value ?? null },
  };
}

/** Thao tác: click {x,y} (toạ độ theo khung 1280x900), text {text}, key {key}, scroll {dy}, goto {url}, back, reload. */
export async function viewerInput(evt = {}) {
  const page = need();
  touch();
  const n = (x, max) => Math.max(0, Math.min(max, Number(x) || 0));
  switch (evt.type) {
    case 'click':
      await page.mouse.click(n(evt.x, VIEW_W), n(evt.y, VIEW_H));
      break;
    case 'text':
      await page.keyboard.type(String(evt.text ?? '').slice(0, 500), { delay: 30 });
      break;
    case 'key':
      if (!KEYS.has(evt.key)) throw new Error('Phím không hỗ trợ');
      await page.keyboard.press(evt.key);
      break;
    case 'scroll':
      await page.mouse.wheel(0, Math.max(-3000, Math.min(3000, Number(evt.dy) || 0)));
      break;
    case 'goto':
      await page.goto(safeUrl(evt.url), { waitUntil: 'domcontentloaded', timeout: 60000 });
      break;
    case 'back':
      await page.goBack({ timeout: 30000 }).catch(() => {});
      break;
    case 'reload':
      await page.reload({ waitUntil: 'domcontentloaded', timeout: 60000 }).catch(() => {});
      break;
    default:
      throw new Error('Thao tác không hợp lệ');
  }
  await new Promise((r) => setTimeout(r, evt.type === 'text' ? 150 : 700));
  return { ok: true };
}

/**
 * Lưu phiên đang đăng nhập trong trình duyệt xem: `as` = 'active' (làm phiên đang dùng) | 'backup' (phiên dự phòng).
 * Chỉ lưu khi Facebook đã vào được (không còn ở trang đăng nhập / xác minh).
 */
export async function viewerSave({ as = 'active', label = '', max = 3 } = {}) {
  const page = need();
  touch();
  const st = await sessionStateOf(page);
  const state = await page.context().storageState();
  if (!isLoggedInState(state) || st.status !== 'ok')
    throw new Error(st.status === 'checkpoint' ? 'Facebook vẫn đang bắt xác minh - làm xong bước xác minh rồi lưu.' : 'Chưa đăng nhập xong Facebook trong trình duyệt này.');
  const check = { status: 'ok', detail: 'Đăng nhập thủ công qua giao diện bot', at: new Date().toISOString(), accountId: accountIdOf(state) };
  if (as === 'backup') {
    const id = saveBackup(state, { label, max, check });
    return { saved: 'backup', id, accountId: accountIdOf(state) };
  }
  writeActiveState(state, { label: label || undefined, check });
  if (v) v.sessionId = ACTIVE_ID; // từ giờ đóng trình duyệt sẽ lưu cookie vào phiên đang dùng
  return { saved: 'active', accountId: accountIdOf(state) };
}

export async function stopViewer({ reason = '', log = () => {} } = {}) {
  if (!v) return { open: false };
  const cur = v;
  v = null;
  clearTimeout(cur.timer);
  // close() lưu cookie mới nhất vào đúng phiên đã mở (trình duyệt trống thì không lưu gì).
  await cur.b.close().catch(() => {});
  if (reason) log(`Đóng "Trình duyệt Facebook của bot" (${reason}).`);
  return { open: false };
}
