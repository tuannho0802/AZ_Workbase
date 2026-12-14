import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * `attendance_logs.owner_deleted_at`: đánh dấu log chấm công của nhân viên đã bị XOÁ CỨNG. Trước đây xoá cứng chỉ set
 * `matched_user_id = NULL`, rồi luồng "khớp lại" (rematch) gán các log đó cho người ĐANG giữ cùng mã máy - máy chấm công
 * hay cấp lại mã cũ cho nhân viên mới -> chấm công của người cũ chạy sang bảng công người mới.
 * Idempotent. Log của người đã xoá cứng TRƯỚC migration không xác định được (matched_user_id đã NULL, không còn dấu vết).
 */
export class AddAttendanceLogsOwnerDeletedAt1786543000000 implements MigrationInterface {
  name = 'AddAttendanceLogsOwnerDeletedAt1786543000000';

  public async up(q: QueryRunner): Promise<void> {
    if (!(await q.hasColumn('attendance_logs', 'owner_deleted_at'))) {
      await q.query('ALTER TABLE `attendance_logs` ADD COLUMN `owner_deleted_at` DATETIME NULL DEFAULT NULL');
    }
  }

  public async down(q: QueryRunner): Promise<void> {
    if (await q.hasColumn('attendance_logs', 'owner_deleted_at')) {
      await q.query('ALTER TABLE `attendance_logs` DROP COLUMN `owner_deleted_at`');
    }
  }
}
