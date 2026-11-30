// Đường dẫn + chế độ chạy. Dùng chung cho mọi file, KHÔNG import module nào khác của bot (tránh vòng lặp import).
//
// 2 chế độ:
//  - Chạy tay / dev (npm run agent, chay-bot.cmd): dữ liệu ở bot-kpi-fanpage/data, cấu hình ở bot-kpi-fanpage/.env
//  - Cài bằng bộ cài (VPS, tác vụ SYSTEM): run-agent.cmd đặt
//      AZ_BOT_SERVICE=1, AZ_BOT_DATA=C:\ProgramData\AZBotKpiFanpage, AZ_BOT_ENV_FILE=...\bot.env
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const DATA_DIR = process.env.AZ_BOT_DATA || path.join(ROOT, 'data');
export const ENV_FILE = process.env.AZ_BOT_ENV_FILE || path.join(ROOT, '.env');
/** Phiên đăng nhập Facebook (cookie + localStorage, định dạng storageState của Playwright). */
export const SESSION_FILE = path.join(DATA_DIR, 'fb-session.json');
/** Hồ sơ trình duyệt kiểu cũ (bản bot <= 1.1 lưu đăng nhập ở đây) - chỉ dùng để tự chuyển sang SESSION_FILE. */
export const LEGACY_PROFILE_DIR = path.join(ROOT, 'profile');
/** Chạy nền bằng tác vụ SYSTEM (không có màn hình): mặc định trình duyệt chạy ẩn. */
export const IS_SERVICE = process.env.AZ_BOT_SERVICE === '1';

/**
 * Windows 7/8/8.1, Server 2008 R2/2012/2012 R2 (os.release() = 6.x): Chromium mới (>= 110) không chạy được,
 * phải dùng Chromium 109 (bản cuối hỗ trợ) qua playwright-core 1.29. AZ_BOT_FORCE_LEGACY=1 để thử nhánh này trên máy mới (CI).
 */
export const IS_LEGACY_WINDOWS =
  process.env.AZ_BOT_FORCE_LEGACY === '1' || (process.platform === 'win32' && /^6\./.test(os.release()));

/** Cài bằng bộ cài (có file cấu hình riêng ở ProgramData) -> hướng dẫn trỏ tới shortcut Start Menu thay vì lệnh npm. */
export const IS_INSTALLED = !!process.env.AZ_BOT_ENV_FILE;
export const HOW_TO_LOGIN = IS_INSTALLED
  ? 'Start Menu > AZ Bot KPI Fanpage > "Dang nhap Facebook" (làm qua RDP trên chính VPS)'
  : 'npm run login';
export const HOW_TO_EDIT_CONFIG = IS_INSTALLED ? 'Start Menu > AZ Bot KPI Fanpage > "Sua cau hinh"' : `mở file ${ENV_FILE}`;
