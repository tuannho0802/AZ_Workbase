import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Toggle "Tính là hết hạn nếu quá Deadline" cho từng Trạng thái công việc định kỳ.
 *
 * - `is_overdue_tracked` (TINYINT(1) DEFAULT 0): bật = Task ở trạng thái này mà QUÁ DEADLINE (`period_end_date`) thì
 *   bị coi là hết hạn -> cột Tình trạng tự đổi sang "Quá deadline / Quá hạn N ngày" (đè lên `state_label` cấu hình),
 *   cron tự đánh dấu quá hạn, bộ lọc "Chỉ Task quá hạn" có tính Task này.
 *
 * Backfill (chỉ chạm cột vừa tạo, không ghi đè cấu hình khác): `in_progress`, `not_started` = 1 (mặc định theo yêu cầu);
 * mọi trạng thái còn lại = 0 (Admin tự bật ở trang Quản lý trạng thái).
 * Idempotent: chạy lại không lỗi; backfill chỉ chạy lúc VỪA tạo cột để không đè lựa chọn Admin sau này.
 */
export class AddIsOverdueTrackedToPeriodicTaskStatuses1786538000000 implements MigrationInterface {
  name = 'AddIsOverdueTrackedToPeriodicTaskStatuses1786538000000';

  private async hasColumn(q: QueryRunner, col: string): Promise<boolean> {
    const rows: unknown[] = await q.query(
      `SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'periodic_task_statuses' AND COLUMN_NAME = ?`,
      [col],
    );
    return rows.length > 0;
  }

  public async up(q: QueryRunner): Promise<void> {
    if (await this.hasColumn(q, 'is_overdue_tracked')) return;
    await q.query(
      `ALTER TABLE periodic_task_statuses ADD is_overdue_tracked TINYINT(1) NOT NULL DEFAULT 0 COMMENT 'Bật = Task ở trạng thái này quá Deadline thì tính là hết hạn (Quá deadline/Quá hạn)'`,
    );
    await q.query(
      `UPDATE periodic_task_statuses SET is_overdue_tracked = 1 WHERE code IN ('in_progress', 'not_started')`,
    );
  }

  public async down(q: QueryRunner): Promise<void> {
    if (await this.hasColumn(q, 'is_overdue_tracked')) {
      await q.query(
        `ALTER TABLE periodic_task_statuses DROP COLUMN is_overdue_tracked`,
      );
    }
  }
}
