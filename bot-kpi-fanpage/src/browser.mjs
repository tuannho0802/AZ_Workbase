import { chromium } from 'playwright';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
/** Hồ sơ trình duyệt RIÊNG của bot (giữ đăng nhập FB A giữa các lần chạy). Không dùng chung Chrome của bạn. */
export const PROFILE_DIR = path.join(ROOT, 'profile');

export async function openBrowser({ headless = false } = {}) {
  const ctx = await chromium.launchPersistentContext(PROFILE_DIR, {
    headless,
    ...(process.env.BROWSER_PATH ? { executablePath: process.env.BROWSER_PATH } : {}),
    viewport: { width: 1280, height: 900 },
    locale: 'vi-VN',
    timezoneId: 'Asia/Ho_Chi_Minh',
  });
  const page = ctx.pages()[0] || (await ctx.newPage());
  return { ctx, page };
}
