import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Cột "TÌNH TRẠNG" cấu hình theo từng Trạng thái công việc định kỳ.
 *
 * - `state_label`: chữ hiển thị ở cột Tình trạng (vd "Đang xem xét"). NULL = TỰ ĐỘNG theo
 *   deadline (Trong hạn / Quá deadline / Quá hạn N ngày) - chỉ dành cho vài trạng thái đặc biệt.
 * - `state_color`: màu Tag tình trạng (hex). NULL = dùng màu của trạng thái.
 *
 * Backfill mặc định (chỉ điền khi đang NULL - không ghi đè cấu hình Admin):
 * - Trạng thái "Tính là hoàn thành"      -> "Đã xong" (xanh lá)
 * - `not_completed`                       -> "Không hoàn thành" (đỏ)
 * - `in_review` / tên chứa "xem xét"/"review" -> "Đang xem xét" (màu của trạng thái)
 * - Trạng thái "Loại khỏi % rollup" (vd Đã huỷ) -> chính tên trạng thái (xám)
 * - Còn lại (vd Chưa hoàn thành, Đang làm) -> giữ NULL = tự động theo deadline.
 */
export class AddStateLabelToPeriodicTaskStatuses1786516000000 implements MigrationInterface {
  name = 'AddStateLabelToPeriodicTaskStatuses1786516000000';

  private async hasColumn(q: QueryRunner, col: string): Promise<boolean> {
    const rows: unknown[] = await q.query(
      `SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'periodic_task_statuses' AND COLUMN_NAME = ?`,
      [col],
    );
    return rows.length > 0;
  }

  public async up(q: QueryRunner): Promise<void> {
    if (!(await this.hasColumn(q, 'state_label'))) {
      await q.query(
        `ALTER TABLE periodic_task_statuses ADD state_label VARCHAR(100) NULL COMMENT 'Tình trạng hiển thị kèm trạng thái - NULL = tự động theo deadline'`,
      );
    }
    if (!(await this.hasColumn(q, 'state_color'))) {
      await q.query(
        `ALTER TABLE periodic_task_statuses ADD state_color VARCHAR(20) NULL COMMENT 'Màu Tag tình trạng (hex) - NULL = màu trạng thái'`,
      );
    }

    await q.query(
      `UPDATE periodic_task_statuses SET state_label = 'Đã xong', state_color = '#52c41a'
        WHERE state_label IS NULL AND is_done_state = 1`,
    );
    await q.query(
      `UPDATE periodic_task_statuses SET state_label = 'Không hoàn thành', state_color = '#f5222d'
        WHERE state_label IS NULL AND code = 'not_completed'`,
    );
    await q.query(
      `UPDATE periodic_task_statuses SET state_label = 'Đang xem xét', state_color = NULL
        WHERE state_label IS NULL
          AND (code = 'in_review' OR code LIKE '%review%' OR name LIKE '%xem xét%' OR name LIKE '%review%')`,
    );
    await q.query(
      `UPDATE periodic_task_statuses SET state_label = name, state_color = '#8c8c8c'
        WHERE state_label IS NULL AND is_excluded_from_rollup = 1`,
    );
  }

  public async down(q: QueryRunner): Promise<void> {
    if (await this.hasColumn(q, 'state_color'))
      await q.query(
        `ALTER TABLE periodic_task_statuses DROP COLUMN state_color`,
      );
    if (await this.hasColumn(q, 'state_label'))
      await q.query(
        `ALTER TABLE periodic_task_statuses DROP COLUMN state_label`,
      );
  }
}
