/**
 * Audit 14/12/2026 (PAGE-LIMIT-01): chuẩn hoá `page`/`limit` lấy thô từ query
 * string ở các route chưa dùng DTO có class-validator.
 *
 * Trước đây `?page=-1` -> OFFSET âm -> lỗi SQL 500, `?page=abc` -> NaN -> 500,
 * và `limit` không có trần. Giá trị không hợp lệ giờ quay về mặc định thay vì
 * làm hỏng request (không ném 400 để không phá link/bookmark cũ của FE).
 */
export function safePage(value: unknown, fallback = 1): number {
  const n = typeof value === 'number' ? value : Number.parseInt(String(value ?? ''), 10);
  return Number.isInteger(n) && n >= 1 ? n : fallback;
}

export function safeLimit(value: unknown, fallback = 20, max = 100): number {
  const n = typeof value === 'number' ? value : Number.parseInt(String(value ?? ''), 10);
  if (!Number.isInteger(n) || n < 1) return fallback;
  return Math.min(n, max);
}

/** `asc`/`desc` (không phân biệt hoa thường) -> `ASC`/`DESC`; giá trị khác -> mặc định. */
export function safeSortOrder(value: unknown, fallback: 'ASC' | 'DESC' = 'DESC'): 'ASC' | 'DESC' {
  const v = String(value ?? '').trim().toUpperCase();
  return v === 'ASC' || v === 'DESC' ? v : fallback;
}
