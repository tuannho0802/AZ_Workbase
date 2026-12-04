import { AUDIT_FIELDS_WITH_OWN_ACTION, buildUpdatedAuditDiff } from './audit-diff.util';

/**
 * Dọn log "Cập nhật" (`updated`) CŨ của Công việc định kỳ theo đúng quy tắc mới (`audit-diff.util.ts`) - dùng cho
 * migration `CompactPeriodicTaskUpdatedLogs`. Logic thuần (không đụng DB) để test được.
 *
 * Với mỗi dòng `updated`:
 *  - Tìm dòng chuyên biệt CÙNG lần PATCH (cùng task, cùng người, lệch ≤ `windowMs`): `status_changed` -> trường
 *    `status` đã được ghi riêng; `primary_assignee_changed` -> trường `primaryAssignee` đã được ghi riêng.
 *  - Bỏ các trường đó + các trường KHÔNG đổi. Không còn gì -> XOÁ dòng (trùng lặp / PATCH không đổi gì);
 *    còn -> GHI LẠI chỉ các trường đổi (thay ảnh chụp 14 trường).
 */
export interface UpdatedLogRow {
  id: number;
  taskId: number;
  userId: number;
  createdAt: Date;
  oldData: unknown;
  newData: unknown;
}

export interface SiblingLogRow {
  taskId: number;
  userId: number;
  action: string;
  createdAt: Date;
}

export interface CompactionPlan {
  deleteIds: number[];
  updates: { id: number; oldData: Record<string, unknown>; newData: Record<string, unknown> }[];
}

const asObject = (v: unknown): Record<string, unknown> | null => {
  if (v == null) return null;
  if (typeof v === 'string') {
    try {
      const parsed: unknown = JSON.parse(v);
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : null;
    } catch {
      return null;
    }
  }
  return typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
};

export function planUpdatedLogCompaction(rows: UpdatedLogRow[], siblings: SiblingLogRow[], windowMs = 5000): CompactionPlan {
  const plan: CompactionPlan = { deleteIds: [], updates: [] };
  const byKey = new Map<string, SiblingLogRow[]>();
  for (const s of siblings) {
    const k = `${s.taskId}:${s.userId}`;
    const list = byKey.get(k) ?? [];
    list.push(s);
    byKey.set(k, list);
  }
  const ownAction = Object.entries(AUDIT_FIELDS_WITH_OWN_ACTION) as [string, string][];

  for (const r of rows) {
    const oldData = asObject(r.oldData);
    const newData = asObject(r.newData);
    // Dữ liệu không đọc được -> giữ nguyên, không đoán.
    if ((r.oldData != null && !oldData) || (r.newData != null && !newData)) continue;
    const t = new Date(r.createdAt).getTime();
    const near = (byKey.get(`${r.taskId}:${r.userId}`) ?? []).filter((s) => Math.abs(new Date(s.createdAt).getTime() - t) <= windowMs);
    const covered = ownAction.filter(([, action]) => near.some((s) => s.action === action)).map(([field]) => field);
    const diff = buildUpdatedAuditDiff(oldData, newData, covered);
    if (!diff) {
      plan.deleteIds.push(r.id);
      continue;
    }
    // Đã gọn sẵn (chỉ chứa trường đổi) -> không cần ghi lại.
    const sameKeys = (a: Record<string, unknown> | null, b: Record<string, unknown>) =>
      Object.keys(a ?? {}).length === Object.keys(b).length;
    if (sameKeys(oldData, diff.oldData) && sameKeys(newData, diff.newData)) continue;
    plan.updates.push({ id: r.id, ...diff });
  }
  return plan;
}
