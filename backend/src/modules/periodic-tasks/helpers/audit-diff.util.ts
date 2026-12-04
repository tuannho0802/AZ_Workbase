/**
 * Gọn log "Cập nhật" (`updated`) của Công việc định kỳ - chống trùng + phình DB.
 *
 * Trước đây MỖI lần PATCH ghi 1 dòng `updated` với ẢNH CHỤP ĐẦY ĐỦ Task (14 trường) trước/sau, CỘNG THÊM dòng chuyên biệt
 * `status_changed` / `primary_assignee_changed` nếu đổi trạng thái / người phụ trách -> đổi trạng thái thôi cũng thành
 * 2 dòng giống hệt nhau ở trang "Lịch sử Công việc" ("Cập nhật: Trạng thái To-Do → Đang làm" + "Đổi trạng thái: ...").
 *
 * Quy tắc mới: dòng `updated` CHỈ giữ các trường THẬT SỰ đổi và CHƯA có dòng chuyên biệt ghi lại; không còn trường nào
 * -> không ghi dòng `updated`. Dòng `status_changed` giữ nguyên (báo cáo Hiệu suất + log giờ/phút đọc nó).
 */
export const AUDIT_FIELDS_WITH_OWN_ACTION = {
  status: 'status_changed',
  primaryAssignee: 'primary_assignee_changed',
} as const;

type Snapshot = Record<string, unknown> | null | undefined;

const norm = (v: unknown): string => JSON.stringify(v === undefined ? null : v);

/** Các trường khác nhau giữa 2 ảnh chụp (so theo giá trị JSON). */
export function changedAuditKeys(before: Snapshot, after: Snapshot): string[] {
  const keys = new Set([...Object.keys(before ?? {}), ...Object.keys(after ?? {})]);
  return [...keys].filter((k) => norm(before?.[k]) !== norm(after?.[k]));
}

/**
 * Diff gọn cho dòng `updated`: chỉ các trường đổi, trừ `coveredKeys` (đã có dòng chuyên biệt riêng).
 * Trả `null` khi không còn gì -> KHÔNG ghi dòng `updated`.
 */
export function buildUpdatedAuditDiff(
  before: Snapshot,
  after: Snapshot,
  coveredKeys: Iterable<string> = [],
): { oldData: Record<string, unknown>; newData: Record<string, unknown> } | null {
  const covered = new Set(coveredKeys);
  const keys = changedAuditKeys(before, after).filter((k) => !covered.has(k));
  if (!keys.length) return null;
  const pick = (s: Snapshot) => Object.fromEntries(keys.map((k) => [k, s?.[k] ?? null]));
  return { oldData: pick(before), newData: pick(after) };
}
