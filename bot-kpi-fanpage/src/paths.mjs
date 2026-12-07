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
 * Chế độ cài: 'prod' (VPS, tác vụ SYSTEM lúc khởi động máy), 'local' (máy cá nhân để thử: chạy bằng tài khoản đang đăng nhập,
 * hiện cửa sổ trình duyệt) hoặc 'dev' (chạy tay bằng npm / chay-bot.cmd, không qua bộ cài). run-agent.cmd đặt AZ_BOT_MODE.
 */
export const MODE = ['prod', 'local'].includes(process.env.AZ_BOT_MODE) ? process.env.AZ_BOT_MODE : 'dev';
export const TASK_NAME = 'AZ Bot KPI Fanpage';
/** Thư mục MỌI người dùng trên máy đọc được (chỉ chứa số cổng giao diện) - thư mục dữ liệu chính thì chỉ SYSTEM/Admin đọc được. */
export const PUBLIC_DIR = process.env.AZ_BOT_PUBLIC || DATA_DIR;
export const UI_PORT_FILE = path.join(PUBLIC_DIR, 'ui-port.txt');
/**
 * Cờ "đã TẮT bằng nút nguồn": có file này thì run-agent.cmd KHÔNG bật lại agent (kể cả khi khởi động máy) cho tới khi
 * bật lại bằng Start Menu > AZ Bot KPI Fanpage > Bat bot (xoá cờ + chạy tác vụ). Đặt ở thư mục công khai để shortcut
 * "Mo giao dien" (tài khoản thường) đọc được và báo đúng "bot đang tắt".
 */
export const STOP_FLAG_FILE = path.join(PUBLIC_DIR, 'stopped.flag');
/** Tác vụ Windows MỘT LẦN dùng để cài đè bản mới (chạy bộ cài tách khỏi tác vụ chính, không bị dừng giữa chừng). */
export const UPDATE_TASK_NAME = 'AZ Bot KPI Fanpage Update';
export const DEFAULT_UI_PORT = 47890;

/**
 * Windows 7/8/8.1, Server 2008 R2/2012/2012 R2 (os.release() = 6.x): Chromium mới (>= 110) không chạy được,
 * phải dùng Chromium 109 (bản cuối hỗ trợ) qua playwright-core 1.29. AZ_BOT_FORCE_LEGACY=1 để thử nhánh này trên máy mới (CI).
 */
export const IS_LEGACY_WINDOWS =
  process.env.AZ_BOT_FORCE_LEGACY === '1' || (process.platform === 'win32' && /^6\./.test(os.release()));

/** Cài bằng bộ cài (có file cấu hình riêng ở ProgramData) -> hướng dẫn trỏ tới shortcut Start Menu thay vì lệnh npm. */
export const IS_INSTALLED = !!process.env.AZ_BOT_ENV_FILE;
export const HOW_TO_LOGIN = IS_SERVICE
  ? 'đăng nhập VPS qua RDP, mở giao diện bot > "Mở Chromium - phiên đang dùng" (hoặc "Đăng nhập lại từ đầu"), cửa sổ Chromium hiện trên màn hình RDP; hoặc Start Menu > AZ Bot KPI Fanpage > "Dang nhap Facebook"'
  : IS_INSTALLED
    ? 'bấm "Đăng nhập Facebook" trong giao diện bot (hoặc Start Menu > AZ Bot KPI Fanpage > Dang nhap Facebook)'
    : 'bấm "Đăng nhập Facebook" trong giao diện bot, hoặc chạy npm run login';
export const HOW_TO_EDIT_CONFIG = IS_INSTALLED ? 'giao diện bot (Start Menu > AZ Bot KPI Fanpage > Mo giao dien quan ly)' : `giao diện bot (npm run agent) hoặc file ${ENV_FILE}`;
