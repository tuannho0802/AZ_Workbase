import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Tự điền log giờ chuyển trạng thái (`periodic_task_status_logs`) từ LỊCH SỬ AUDIT của Task cho mọi
 * trạng thái ĐANG bật "Ghi log thời gian" hoặc "Tính là hoàn thành".
 *
 * Case cần vá: Admin bật ghi log cho "Đang làm"/"Xem xét" SAU khi Task đã chuyển trạng thái (audit có
 * "Đang làm -> Xem xét" lúc 13:23 nhưng bảng log giờ trống => cột Ngày thực hiện không hiện giờ).
 *
 * Mỗi audit `status_changed` (và `created` tạo thẳng ở trạng thái đó) -> 1 dòng log, giờ = lúc ghi audit,
 * người đổi = người thao tác. Bỏ qua nếu đã có dòng cùng Task + cùng trạng thái lệch <= 120 giây
 * (dòng code đã ghi / dòng backfill 1786512000000) => chạy lại an toàn.
 *
 * SQL giữ ĐỒNG BỘ với `modules/periodic-task-statuses/status-log-backfill.ts` (service dùng khi Admin bật
 * ghi log cho 1 trạng thái) - chép lại ở đây để migration không phụ thuộc code ứng dụng.
 */
export class BackfillStatusLogsFromAudit1786517000000 implements MigrationInterface {
  name = 'BackfillStatusLogsFromAudit1786517000000';

  private sql(action: 'status_changed' | 'created'): string {
    const fromJoin =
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
        ${fromJoin}
       WHERE a.action = '${action}'
           AND (s.is_time_tracked = 1 OR s.is_done_state = 1)
         AND NOT EXISTS (
           SELECT 1 FROM periodic_task_status_logs l
            WHERE l.task_id = a.task_id
              AND l.to_status_id = s.id
              AND ABS(TIMESTAMPDIFF(SECOND, l.changed_at, a.created_at)) <= 120
         )`;
  }

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(this.sql('status_changed'));
    await queryRunner.query(this.sql('created'));
  }

  public async down(): Promise<void> {
    // Không phân biệt được dòng backfill với dòng code ghi -> không hoàn tác (no-op có chủ đích).
  }
}
