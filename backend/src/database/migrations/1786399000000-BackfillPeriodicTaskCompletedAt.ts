import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Backfill `periodic_tasks.completed_at` (cột đã có từ CreatePeriodicTasks nhưng trước đây KHÔNG được ghi) để FE hiện
 * giờ hoàn thành dưới nhãn "Đã xong".
 * Quy tắc: Task đang ở trạng thái `is_done_state = 1` mà `completed_at IS NULL` -> lấy thời điểm của LẦN ĐỔI TRẠNG THÁI
 * CUỐI trong nhật ký `periodic_task_audit_logs` (action = 'status_changed'). Task không có dòng log nào (vd tạo thẳng ở
 * trạng thái xong) -> giữ NULL (FE không hiện giờ). KHÔNG ghi đè `completed_at` đã có. Không đổi schema.
 * `created_at` của audit là TIMESTAMP (đọc theo timezone session) còn `completed_at` là DATETIME - gán trực tiếp giờ
 * tường (wall-clock) theo session, cùng cách code `new Date()` đang ghi.
 */
export class BackfillPeriodicTaskCompletedAt1786399000000 implements MigrationInterface {
  name = 'BackfillPeriodicTaskCompletedAt1786399000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      UPDATE periodic_tasks t
      JOIN periodic_task_statuses s ON s.id = t.status_id AND s.is_done_state = 1
      JOIN (
        SELECT task_id, MAX(created_at) AS last_changed_at
        FROM periodic_task_audit_logs
        WHERE action = 'status_changed'
        GROUP BY task_id
      ) a ON a.task_id = t.id
      SET t.completed_at = a.last_changed_at
      WHERE t.completed_at IS NULL
    `);
  }

  public async down(): Promise<void> {
    // Không thể phân biệt giá trị backfill với giá trị do code mới ghi -> không hoàn tác dữ liệu (no-op có chủ đích).
  }
}
