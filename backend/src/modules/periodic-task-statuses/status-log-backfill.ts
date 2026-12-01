import { EntityManager } from 'typeorm';

/** Khoảng lệch (giây) coi như CÙNG 1 lần chuyển trạng thái - tránh chèn trùng dòng code đã ghi sẵn. */
export const STATUS_LOG_DEDUPE_SECONDS = 120;

/**
 * SQL tự điền `periodic_task_status_logs` từ LỊCH SỬ AUDIT của Task (`periodic_task_audit_logs`):
 *  - `status_changed`: mỗi lần chuyển SANG 1 trạng thái đang bật ghi log -> 1 dòng (from = trạng thái cũ,
 *    người đổi = người thao tác, giờ = lúc ghi audit).
 *  - `created`: Task tạo thẳng ở trạng thái đang bật ghi log -> 1 dòng (from = NULL).
 * Chỉ chèn khi CHƯA có dòng cùng Task + cùng trạng thái đích trong ±STATUS_LOG_DEDUPE_SECONDS giây
 * => chạy lại bao nhiêu lần cũng an toàn. Dùng chung cho migration và khi Admin vừa BẬT "Ghi log thời gian".
 *
 * `statusFilter`: chuỗi điều kiện trên alias `s` (trạng thái đích), vd `s.id IN (?)`.
 */
export function buildStatusLogBackfillSql(action: 'status_changed' | 'created', statusFilter: string): string {
  const fromCols =
    action === 'status_changed'
      ? `LEFT JOIN periodic_task_statuses fs
           ON fs.id = JSON_EXTRACT(a.old_data, '$.status.id')`
      : '';
  return `
    INSERT INTO periodic_task_status_logs (task_id, from_status_id, to_status_id, changed_by_id, changed_at)
    SELECT a.task_id, ${action === 'status_changed' ? 'fs.id' : 'NULL'}, s.id, a.user_id, a.created_at
      FROM periodic_task_audit_logs a
      JOIN periodic_tasks t ON t.id = a.task_id
      JOIN periodic_task_statuses s
        ON s.id = JSON_EXTRACT(a.new_data, '$.status.id')
      ${fromCols}
     WHERE a.action = '${action}'
       AND ${statusFilter}
       AND NOT EXISTS (
         SELECT 1 FROM periodic_task_status_logs l
          WHERE l.task_id = a.task_id
            AND l.to_status_id = s.id
            AND ABS(TIMESTAMPDIFF(SECOND, l.changed_at, a.created_at)) <= ${STATUS_LOG_DEDUPE_SECONDS}
       )`;
}

/** Số dòng MySQL báo đã chèn (mysql2 trả `{ affectedRows }` hoặc `[ResultSetHeader, ...]`). */
function affected(res: unknown): number {
  const r = (Array.isArray(res) ? res[0] : res) as { affectedRows?: number } | undefined;
  return Number(r?.affectedRows ?? 0) || 0;
}

/** Điền log giờ từ lịch sử audit cho các trạng thái `statusIds`. Trả về số dòng đã bổ sung. */
export async function backfillStatusLogsFromAudit(manager: EntityManager, statusIds: number[]): Promise<number> {
  if (!statusIds.length) return 0;
  let total = 0;
  for (const action of ['status_changed', 'created'] as const) {
    total += affected(await manager.query(buildStatusLogBackfillSql(action, 's.id IN (?)'), [statusIds]));
  }
  return total;
}
