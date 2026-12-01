import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Vá mốc giờ cho các Task ĐANG ở trạng thái "đã xong" (`is_done_state = 1`) nhưng thiếu dữ liệu track time - các case:
 *  - Tạo thẳng ở trạng thái "Hoàn thành" (không có audit `status_changed` nên backfill 1786399000000 bỏ qua).
 *  - Vừa tạo xong bấm "Hoàn thành" ngay khi status đó chưa bật `is_time_tracked` (không có dòng log giờ).
 * Bước 1: `completed_at IS NULL` -> lấy lần đổi trạng thái cuối trong audit; không có -> thời điểm cập nhật GẦN NHẤT
 *         (`updated_at`), cuối cùng `created_at`. KHÔNG ghi đè `completed_at` đã có.
 * Bước 2: Task đã xong mà CHƯA có dòng `periodic_task_status_logs` nào vào status "đã xong" -> chèn 1 dòng
 *         (from = NULL, to = status hiện tại, changed_at = completed_at, người đổi = updated_by ?? created_by).
 * Chỉ thêm dữ liệu, không đổi schema; chạy lại an toàn (đều có điều kiện "chưa có").
 */
export class BackfillDoneTaskTimeLogs1786512000000 implements MigrationInterface {
  name = 'BackfillDoneTaskTimeLogs1786512000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      UPDATE periodic_tasks t
      JOIN periodic_task_statuses s ON s.id = t.status_id AND s.is_done_state = 1
      LEFT JOIN (
        SELECT task_id, MAX(created_at) AS last_changed_at
        FROM periodic_task_audit_logs
        WHERE action = 'status_changed'
        GROUP BY task_id
      ) a ON a.task_id = t.id
      SET t.completed_at = COALESCE(a.last_changed_at, t.updated_at, t.created_at)
      WHERE t.completed_at IS NULL
    `);

    await queryRunner.query(`
      INSERT INTO periodic_task_status_logs (task_id, from_status_id, to_status_id, changed_by_id, changed_at)
      SELECT t.id, NULL, t.status_id, COALESCE(t.updated_by_id, t.created_by_id), t.completed_at
      FROM periodic_tasks t
      JOIN periodic_task_statuses s ON s.id = t.status_id AND s.is_done_state = 1
      WHERE t.completed_at IS NOT NULL
        AND NOT EXISTS (
          SELECT 1
          FROM periodic_task_status_logs l
          JOIN periodic_task_statuses ls ON ls.id = l.to_status_id AND ls.is_done_state = 1
          WHERE l.task_id = t.id
        )
    `);
  }

  public async down(): Promise<void> {
    // Không phân biệt được dữ liệu backfill với dữ liệu code ghi -> không hoàn tác (no-op có chủ đích).
  }
}
