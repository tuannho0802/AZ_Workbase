// Mở trình duyệt cho bot.
//
// Đăng nhập Facebook lưu ở SESSION_FILE (JSON cookie + localStorage, "storageState" của Playwright) thay vì hồ sơ trình duyệt:
// cookie trong hồ sơ Chrome bị Windows mã hoá (DPAPI) theo TỪNG tài khoản Windows, nên hồ sơ do Administrator đăng nhập
// thì tác vụ chạy bằng SYSTEM không đọc được. File JSON thì tài khoản nào cũng dùng được -> đăng nhập 1 lần qua RDP,
// dịch vụ SYSTEM dùng lại. File này chứa phiên đăng nhập nên thư mục dữ liệu chỉ SYSTEM + Administrators đọc được.
//
// Chọn trình duyệt:
//  - Windows 10 / Server 2016 trở lên: Playwright hiện tại + Chromium kèm theo (thư mục browsers/ của bộ cài).
//  - Windows 8.1 / Server 2012 R2: playwright-core 1.29 ("playwright-legacy") + Chromium 109 (thư mục browsers-legacy/).
import fs from 'node:fs';
import path from 'node:path';
import { IS_LEGACY_WINDOWS, IS_SERVICE, LEGACY_PROFILE_DIR, ROOT, SESSION_FILE } from './paths.mjs';
import { ACTIVE_ID, isLoggedInState, readSessionState, writeActiveState, writeBackupState } from './fb-sessions.mjs';

export { ROOT, SESSION_FILE };

function findLegacyChrome() {
  const base = path.join(ROOT, 'browsers-legacy');
  try {
    for (const d of fs.readdirSync(base)) {
      const exe = path.join(base, d, 'chrome-win', 'chrome.exe');
      if (d.startsWith('chromium-') && fs.existsSync(exe)) return exe;
    }
  } catch {}
  return undefined;
}

/** Nạp đúng bản Playwright cho máy này. */
export async function loadPlaywright() {
  if (IS_LEGACY_WINDOWS) {
    let m;
    try {
      m = await import('playwright-legacy');
    } catch {
      throw new Error(
        'Windows này cũ (8.1 / Server 2012 R2) nên cần gói "playwright-legacy" (Chromium 109). Dùng bộ cài AZBotKpiFanpage-Setup.exe, ' +
          'hoặc chạy: npm install --no-save playwright-legacy@npm:playwright-core@1.29.2',
      );
    }
    const chromium = m.chromium ?? m.default?.chromium;
    return { chromium, legacy: true, executablePath: process.env.BROWSER_PATH || findLegacyChrome() };
  }
  // Bộ cài để Chromium cạnh code (browsers/). Phải đặt TRƯỚC khi import playwright.
  const bundled = path.join(ROOT, 'browsers');
  if (!process.env.PLAYWRIGHT_BROWSERS_PATH && fs.existsSync(bundled)) process.env.PLAYWRIGHT_BROWSERS_PATH = bundled;
  const m = await import('playwright');
  return { chromium: m.chromium ?? m.default?.chromium, legacy: false, executablePath: process.env.BROWSER_PATH || undefined };
}

/** Đã có trình duyệt để chạy chưa (cho npm run check). */
export async function browserInfo() {
  const { chromium, legacy, executablePath } = await loadPlaywright();
  const exe = executablePath || chromium.executablePath();
  return { legacy, executable: exe, installed: !!exe && fs.existsSync(exe) };
}

export const hasSession = () => fs.existsSync(SESSION_FILE);

/** Ghi phiên đang dùng (ghi ra file tạm rồi đổi tên để không bao giờ để lại file hỏng). */
const writeSession = (state) => writeActiveState(state);

/** Bản cũ lưu đăng nhập trong profile/ (persistent context). Cùng tài khoản Windows thì đọc được -> chuyển 1 lần sang SESSION_FILE. */
async function migrateLegacyProfile(chromium, launchOpts) {
  if (IS_SERVICE || hasSession() || !fs.existsSync(LEGACY_PROFILE_DIR)) return;
  try {
    const ctx = await chromium.launchPersistentContext(LEGACY_PROFILE_DIR, { ...launchOpts, headless: true, args: [] });
    const state = await ctx.storageState();
    await ctx.close();
    if (isLoggedInState(state)) {
      writeSession(state);
      console.log(`Đã chuyển phiên đăng nhập Facebook từ thư mục profile/ sang ${SESSION_FILE}`);
    }
  } catch {}
}

/**
 * Mở trình duyệt + 1 tab. Trả { browser, ctx, page, saveSession, close }.
 *  - headless: mặc định ẩn khi chạy dịch vụ (IS_SERVICE), hiện cửa sổ khi chạy tay (đổi bằng HEADLESS=true/false).
 *  - sessionId: phiên đăng nhập dùng ('active' = phiên đang dùng, mặc định; id phiên dự phòng; null = trình duyệt trống
 *    để đăng nhập tài khoản mới).
 *  - close(): lưu lại cookie mới nhất (Facebook làm mới cookie định kỳ) vào ĐÚNG phiên đã mở rồi đóng trình duyệt.
 */
export async function openBrowser({ headless, sessionId = ACTIVE_ID } = {}) {
  const { chromium, legacy, executablePath } = await loadPlaywright();
  const wantHeadless = headless ?? (process.env.HEADLESS ? process.env.HEADLESS === 'true' : IS_SERVICE);
  const args = [];
  // Tác vụ SYSTEM: sandbox của Chromium hay lỗi khi chạy bằng LocalSystem.
  if (IS_SERVICE) args.push('--no-sandbox');
  const launchOpts = { executablePath, args };
  if (legacy) {
    // Chromium 109: "--headless=new" giống trình duyệt thật hơn chế độ headless cũ mặc định của Playwright 1.29.
    launchOpts.headless = false;
    if (wantHeadless) args.push('--headless=new');
  } else {
    launchOpts.headless = wantHeadless;
    // Dùng Chromium đầy đủ (headless kiểu mới) thay vì "headless shell" -> không cần tải thêm, khó bị nhận ra là bot.
    if (!executablePath) launchOpts.channel = 'chromium';
  }

  await migrateLegacyProfile(chromium, launchOpts);
  const browser = await chromium.launch(launchOpts);
  const major = String(browser.version()).split('.')[0];
  const state = sessionId ? readSessionState(sessionId) : undefined;
  const ctx = await browser.newContext({
    ...(state ? { storageState: state } : {}),
    viewport: { width: 1280, height: 900 },
    locale: 'vi-VN',
    timezoneId: 'Asia/Ho_Chi_Minh',
    // Chạy ẩn thì user-agent có chữ "HeadlessChrome" -> thay bằng user-agent Chrome thường cùng phiên bản.
    ...(wantHeadless
      ? { userAgent: `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${major}.0.0.0 Safari/537.36` }
      : {}),
  });
  const page = await ctx.newPage();

  /** Lưu cookie hiện tại vào phiên đã mở (trình duyệt trống: không tự lưu - người gọi tự chọn lưu thành phiên nào). */
  async function saveSession() {
    if (!sessionId) return false;
    const s = await ctx.storageState();
    if (!isLoggedInState(s)) return false;
    if (sessionId === ACTIVE_ID) writeSession(s);
    else return writeBackupState(sessionId, s);
    return true;
  }
  async function close() {
    try {
      await saveSession();
    } catch {}
    await browser.close().catch(() => {});
  }
  return { browser, ctx, page, saveSession, close, legacy, version: browser.version(), sessionId };
}
