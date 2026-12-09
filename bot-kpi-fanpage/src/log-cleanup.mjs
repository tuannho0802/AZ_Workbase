// v1.1.3 - Dọn nhật ký: xoá file .log cũ hơn N ngày (mặc định 7) và xoá toàn bộ nhật ký theo yêu cầu.
// Nhật ký nằm ở <DATA_DIR>/logs/YYYY-MM-DD.log (+ update-<version>.log của bộ cài). THUẦN fs để test dễ.
import fs from 'node:fs';
import path from 'node:path';

const isLog = (f) => /\.log$/i.test(f);

/** Xoá file .log có lần ghi cuối cũ hơn `keepDays` ngày. Trả { removed, kept }. */
export function pruneLogs(dir, keepDays = 7, now = Date.now()) {
  const days = Number.isFinite(keepDays) && keepDays >= 1 ? keepDays : 7;
  const limit = now - days * 86400000;
  let removed = 0;
  let kept = 0;
  let files = [];
  try {
    files = fs.readdirSync(dir).filter(isLog);
  } catch {
    return { removed, kept };
  }
  for (const f of files) {
    const full = path.join(dir, f);
    try {
      if (fs.statSync(full).mtimeMs < limit) {
        fs.rmSync(full, { force: true });
        removed++;
      } else kept++;
    } catch {
      kept++;
    }
  }
  return { removed, kept };
}

/**
 * Xoá TOÀN BỘ nhật ký. File đang ghi (`currentFile`) được làm trống thay vì xoá (tránh lỗi khi đang mở ghi).
 * Trả { removed, bytes }.
 */
export function clearAllLogs(dir, currentFile = null) {
  let removed = 0;
  let bytes = 0;
  let files = [];
  try {
    files = fs.readdirSync(dir).filter(isLog);
  } catch {
    return { removed, bytes };
  }
  for (const f of files) {
    const full = path.join(dir, f);
    try {
      bytes += fs.statSync(full).size;
      if (currentFile && path.resolve(full) === path.resolve(currentFile)) fs.writeFileSync(full, '');
      else fs.rmSync(full, { force: true });
      removed++;
    } catch {}
  }
  return { removed, bytes };
}
