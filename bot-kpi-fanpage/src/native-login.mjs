// v1.2.2 - ĐĂNG NHẬP / LƯỚT FACEBOOK BẰNG CHROMIUM THƯỜNG (không điều khiển tự động).
//
// Vì sao: cửa sổ "Mở Chromium" cũ do Playwright điều khiển (thanh "Chrome đang được phần mềm kiểm thử tự động điều khiển",
// navigator.webdriver = true) và chạy trong NGỮ CẢNH TẠM (như ẩn danh: không hồ sơ, đóng là mất). Bước xác minh 2 lớp / checkpoint
// của Facebook giữ trạng thái giữa các bước -> trong cửa sổ đó hay báo "Invalid request - We could not validate your request,
// please try starting the flow from beginning" (ảnh 11/12), còn Chromium mở tay thì đăng nhập bình thường.
//
// Cách làm: mở chính chrome.exe của bot như mở tay - KHÔNG qua Playwright, KHÔNG cổng điều khiển - với 1 HỒ SƠ RIÊNG lưu lại
// trên máy (data/chrome-profiles/...), nên giống hệt trình duyệt thường (không phải ẩn danh, lần sau vẫn còn đăng nhập).
// Người dùng đăng nhập / xác minh / lướt như bình thường rồi ĐÓNG cửa sổ; lúc đó bot mới mở hồ sơ (chạy ẩn) đọc cookie và lưu
// thành phiên đang dùng / dự phòng cho bot quét. Mở lại lần sau: hồ sơ vẫn còn, không phải đăng nhập lại.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR } from './paths.mjs';
import { loadPlaywright } from './browser.mjs';
import { accountIdOf, isLoggedInState } from './fb-sessions.mjs';

export const PROFILES_DIR = path.join(DATA_DIR, 'chrome-profiles');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Thư mục hồ sơ Chromium cho 1 phiên ('active' = phiên đang dùng, id phiên dự phòng, hoặc tên tạm khi đăng nhập tài khoản mới). */
export function profileDirFor(key, base = PROFILES_DIR) {
  const safe = String(key).replace(/[^a-z0-9_-]/gi, '').slice(0, 60) || 'active';
  return path.join(base, safe);
}

/** Tham số mở chrome.exe như người dùng mở tay (hồ sơ riêng, bỏ màn hình chào lần đầu). */
export function nativeArgs(profileDir, url = 'https://www.facebook.com/') {
  return [`--user-data-dir=${profileDir}`, '--no-first-run', '--no-default-browser-check', '--lang=vi', '--new-window', url];
}

/** Tuỳ chọn mở hồ sơ ẨN (chỉ để đọc / chép cookie) - cùng kiểu chạy ẩn với bot (Chromium 109: --headless=new). */
export function hiddenOpts(pw) {
  if (pw.legacy) return { headless: false, args: ['--headless=new'], ...(pw.executablePath ? { executablePath: pw.executablePath } : {}) };
  return pw.executablePath ? { headless: true, executablePath: pw.executablePath } : { headless: true, channel: 'chromium' };
}

/** Cookie Facebook của hồ sơ (mở ẩn bằng Playwright, chỉ đọc). Hồ sơ đang mở ở cửa sổ khác -> ném lỗi "đang dùng". */
export async function readProfileState(profileDir, pwIn) {
  const pw = pwIn?.chromium ? pwIn : await loadPlaywright();
  const ctx = await pw.chromium.launchPersistentContext(profileDir, hiddenOpts(pw));
  try {
    return await ctx.storageState();
  } finally {
    await ctx.close().catch(() => {});
  }
}

/**
 * Hồ sơ chưa đăng nhập đúng tài khoản của phiên -> chép cookie của phiên vào hồ sơ trước khi mở (mở "phiên đang dùng" là thấy
 * Facebook đã đăng nhập sẵn). Hồ sơ đã đúng tài khoản -> giữ nguyên (cookie trong hồ sơ thường mới hơn).
 */
export async function seedProfile(profileDir, state, pwIn) {
  if (!state?.cookies?.length) return false;
  const pw = pwIn?.chromium ? pwIn : await loadPlaywright();
  fs.mkdirSync(profileDir, { recursive: true });
  const ctx = await pw.chromium.launchPersistentContext(profileDir, hiddenOpts(pw));
  try {
    const cur = await ctx.storageState();
    if (accountIdOf(cur) && accountIdOf(cur) === accountIdOf(state)) return false;
    await ctx.clearCookies();
    await ctx.addCookies(state.cookies.filter((c) => String(c.domain).includes('facebook')));
    return true;
  } finally {
    await ctx.close().catch(() => {});
  }
}

/** Mở chrome.exe (thường) và chờ người dùng đóng cửa sổ. Trả khi tiến trình thoát. */
export function runNativeChrome(exe, args, { spawnFn = spawn } = {}) {
  return new Promise((resolve, reject) => {
    let child;
    try {
      child = spawnFn(exe, args, { stdio: 'ignore', windowsHide: false });
    } catch (e) {
      reject(e);
      return;
    }
    child.once('error', reject);
    child.once('exit', (code) => resolve(code));
  });
}

/**
 * Sau khi cửa sổ đóng: đọc cookie từ hồ sơ. Chromium còn giữ hồ sơ vài giây (hoặc người dùng mở thêm cửa sổ khác cùng hồ sơ) ->
 * thử lại mỗi 5 giây, tối đa `waitMs`. `onWait` báo tiến độ (ghi đánh dấu "cửa sổ dùng tay còn mở").
 */
export async function exportWhenClosed(profileDir, { read = readProfileState, waitMs = 3 * 3600_000, stepMs = 5000, onWait = () => {}, now = () => Date.now() } = {}) {
  const until = now() + waitMs;
  let lastErr;
  for (;;) {
    try {
      return await read(profileDir);
    } catch (e) {
      lastErr = e;
      if (now() >= until) throw lastErr;
      onWait(e);
      await sleep(stepMs);
    }
  }
}

/**
 * Cả luồng: (chép phiên vào hồ sơ) -> mở Chromium thường -> chờ đóng -> đọc cookie -> trả state (null nếu chưa đăng nhập).
 * deps cho test: { loadPw, spawnFn, read, seed }.
 */
export async function nativeSession({ profileDir, seedState, url, say = () => {}, onWait = () => {}, deps = {} }) {
  const pw = deps.loadPw ? await deps.loadPw() : await loadPlaywright();
  const exe = pw.executablePath || pw.chromium.executablePath();
  if (!exe || !fs.existsSync(exe)) throw new Error(`Không thấy Chromium của bot (${exe || 'chưa cài'})`);
  fs.mkdirSync(profileDir, { recursive: true });
  if (seedState) {
    const seeded = await (deps.seed ?? seedProfile)(profileDir, seedState, pw);
    if (seeded) say('Đã chép phiên đăng nhập hiện tại vào hồ sơ Chromium (mở ra là đã đăng nhập sẵn).');
  }
  const t0 = Date.now();
  await runNativeChrome(exe, nativeArgs(profileDir, url), { spawnFn: deps.spawnFn });
  // Tiến trình thoát quá nhanh = cửa sổ được giao cho Chromium đang mở sẵn cùng hồ sơ -> chờ tới khi hồ sơ được trả.
  if (Date.now() - t0 < 5000) say('Chromium với hồ sơ này đang mở sẵn - dùng cửa sổ đó, đóng khi xong để bot lưu phiên.');
  const state = await exportWhenClosed(profileDir, { read: (d) => (deps.read ?? readProfileState)(d, pw), onWait });
  return isLoggedInState(state) ? state : null;
}
