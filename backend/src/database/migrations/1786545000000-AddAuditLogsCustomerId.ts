import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Tab "Lịch sử cập nhật" trong Chi tiết khách hàng: `audit_logs.customer_id` gắn MỌI log liên quan tới 1 khách
 * (sửa khách, ghi chú, nạp / rút tiền, chia data, nhóm liên kết...) - kể cả log của ghi chú / phiếu nạp / phiếu rút
 * đã bị XOÁ CỨNG (khi đó không còn dòng nào để JOIN ngược về khách).
 *
 * - Cột NULL được (log không thuộc khách nào). Index (customer_id, created_at) cho truy vấn theo 1 khách mới nhất trước.
 * - Backfill log cũ: `entity_type='customer'` lấy `entity_id`; ghi chú / phiếu nạp / phiếu rút / lượt chia data lấy
 *   `customer_id` từ bảng gốc nếu bản ghi còn tồn tại (log của bản ghi đã xoá cứng TRƯỚC migration không truy được).
 * - Code chạy được cả khi CHƯA chạy migration (AuditService tự kiểm tra cột, thiếu thì ghi log như cũ và tab lịch sử
 *   dùng truy vấn JOIN dự phòng). Idempotent.
 */
export class AddAuditLogsCustomerId1786545000000 implements MigrationInterface {
  name = 'AddAuditLogsCustomerId1786545000000';

  public async up(q: QueryRunner): Promise<void> {
    if (!(await q.hasColumn('audit_logs', 'customer_id'))) {
      await q.query('ALTER TABLE `audit_logs` ADD COLUMN `customer_id` INT NULL DEFAULT NULL');
    }
    const idx = await q.query(
      "SELECT 1 FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'audit_logs' AND INDEX_NAME = 'IDX_audit_logs_customer_created' LIMIT 1",
    );
    if (!idx?.length) {
      await q.query('CREATE INDEX `IDX_audit_logs_customer_created` ON `audit_logs` (`customer_id`, `created_at`)');
    }

    await q.query(
      "UPDATE `audit_logs` SET `customer_id` = `entity_id` WHERE `customer_id` IS NULL AND `entity_type` = 'customer' AND `entity_id` > 0",
    );
    const joins: Array<[string, string]> = [
      ['customer_note', 'customer_notes'],
      ['deposit', 'deposits'],
      ['withdrawal', 'withdrawals'],
      ['customer_assignment', 'customer_assignments'],
    ];
    for (const [entityType, table] of joins) {
      await q.query(
        `UPDATE \`audit_logs\` l JOIN \`${table}\` t ON t.id = l.entity_id
            SET l.customer_id = t.customer_id
          WHERE l.customer_id IS NULL AND l.entity_type = ?`,
        [entityType],
      );
    }
  }

  public async down(q: QueryRunner): Promise<void> {
    const idx = await q.query(
      "SELECT 1 FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'audit_logs' AND INDEX_NAME = 'IDX_audit_logs_customer_created' LIMIT 1",
    );
    if (idx?.length) {
      await q.query('DROP INDEX `IDX_audit_logs_customer_created` ON `audit_logs`');
    }
    if (await q.hasColumn('audit_logs', 'customer_id')) {
      await q.query('ALTER TABLE `audit_logs` DROP COLUMN `customer_id`');
    }
  }
}
