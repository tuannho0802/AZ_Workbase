// v1.2.0 - CỬA SỔ CHROMIUM DÙNG TAY (đăng nhập / xác minh / lướt Facebook) đang mở trên máy bot.
// login.mjs chạy ở tiến trình riêng (thường bằng tài khoản RDP) nên báo cho agent qua 1 file nhỏ, ghi lại mỗi ~20 giây.
// Agent thấy file còn mới (< 90 giây) -> TẠM HOÃN tự quét / kiểm tra phiên (đỡ RAM, không dùng cùng phiên Facebook 2 nơi
// cùng lúc), không nhận lệnh "Quét" từ web; đóng cửa sổ là bot chạy tiếp như thường.
import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR } from './paths.mjs';

export const MANUAL_FILE = path.join(DATA_DIR, 'manual-browser.json');
export const MANUAL_STALE_MS = 90_000;

export function markManualWindow({ mode, startedAt, pid = process.pid, file = MANUAL_FILE, now = new Date() } = {}) {
  try {
    fs.writeFileSync(file, JSON.stringify({ at: now.toISOString(), pid, mode: mode ?? 'login', startedAt: startedAt ?? now.toISOString() }));
  } catch {}
}

export function clearManualWindow({ pid = process.pid, file = MANUAL_FILE } = {}) {
  try {
    const cur = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (cur.pid === pid) fs.rmSync(file, { force: true });
  } catch {}
}

/** { mode, startedAt, at } khi cửa sổ dùng tay đang mở, null nếu không (file cũ quá 90 giây = cửa sổ đã đóng / sập). */
export function manualWindowInfo({ file = MANUAL_FILE, now = Date.now() } = {}) {
  try {
    const cur = JSON.parse(fs.readFileSync(file, 'utf8'));
    return now - new Date(cur.at).getTime() <= MANUAL_STALE_MS ? cur : null;
  } catch {
    return null;
  }
}
