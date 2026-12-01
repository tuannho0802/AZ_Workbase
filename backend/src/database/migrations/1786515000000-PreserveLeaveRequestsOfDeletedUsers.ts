import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Giữ lịch sử nghỉ phép của nhân viên đã bị XOÁ (mềm hoặc cứng).
 *
 * Trước đây `leave_requests.requester_id` có FK `ON DELETE CASCADE` -> xoá cứng
 * 1 tài khoản là MẤT LUÔN toàn bộ đơn nghỉ phép của người đó (kể cả đơn đã
 * duyệt nằm trong Lịch sử duyệt). Migration này:
 *  1. Thêm các cột snapshot người gửi / người duyệt (tên, email, phòng ban).
 *  2. Backfill snapshot từ bảng users hiện tại (kể cả user đã xoá mềm).
 *  3. Đổi `requester_id` -> NULL được, FK -> `ON DELETE SET NULL`.
 *
 * ⚠️ Đơn của các tài khoản ĐÃ bị xoá cứng TRƯỚC migration này đã bị DB xoá theo
 * (CASCADE) - không khôi phục được từ đây.
 */
export class PreserveLeaveRequestsOfDeletedUsers1786515000000 implements MigrationInterface {
  name = 'PreserveLeaveRequestsOfDeletedUsers1786515000000';

  private async hasColumn(q: QueryRunner, col: string): Promise<boolean> {
    const rows: unknown[] = await q.query(
      `SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'leave_requests' AND COLUMN_NAME = ?`,
      [col],
    );
    return rows.length > 0;
  }

  /** Tên FK hiện tại của leave_requests.requester_id (không giả định tên cố định). */
  private async requesterFkNames(q: QueryRunner): Promise<string[]> {
    const rows: Array<{ name: string }> = await q.query(
      `SELECT CONSTRAINT_NAME AS name FROM information_schema.KEY_COLUMN_USAGE
        WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'leave_requests'
          AND COLUMN_NAME = 'requester_id' AND REFERENCED_TABLE_NAME = 'users'`,
    );
    return rows.map((r) => r.name);
  }

  public async up(q: QueryRunner): Promise<void> {
    const cols: Array<[string, string]> = [
      ['requester_snapshot_id', 'INT NULL'],
      ['requester_snapshot_name', 'VARCHAR(255) NULL'],
      ['requester_snapshot_email', 'VARCHAR(255) NULL'],
      ['requester_snapshot_department_id', 'INT NULL'],
      ['requester_snapshot_department_name', 'VARCHAR(255) NULL'],
      ['approver_snapshot_name', 'VARCHAR(255) NULL'],
    ];
    for (const [name, def] of cols) {
      if (!(await this.hasColumn(q, name))) {
        await q.query(`ALTER TABLE \`leave_requests\` ADD \`${name}\` ${def}`);
      }
    }

    // Backfill (users.deleted_at không lọc -> lấy cả user đã xoá mềm).
    await q.query(`
      UPDATE \`leave_requests\` l
        JOIN \`users\` u ON u.id = l.requester_id
        LEFT JOIN \`departments\` d ON d.id = u.department_id
         SET l.requester_snapshot_id = u.id,
             l.requester_snapshot_name = u.name,
             l.requester_snapshot_email = u.email,
             l.requester_snapshot_department_id = u.department_id,
             l.requester_snapshot_department_name = d.name`);
    await q.query(`
      UPDATE \`leave_requests\` l
        JOIN \`users\` u ON u.id = l.approver_id
         SET l.approver_snapshot_name = u.name`);

    for (const fk of await this.requesterFkNames(q)) {
      await q.query(
        `ALTER TABLE \`leave_requests\` DROP FOREIGN KEY \`${fk}\``,
      );
    }
    await q.query(
      `ALTER TABLE \`leave_requests\` MODIFY \`requester_id\` INT NULL COMMENT 'Người xin nghỉ (NULL = tài khoản đã bị xoá cứng)'`,
    );
    await q.query(
      `ALTER TABLE \`leave_requests\` ADD CONSTRAINT \`FK_ea1ef783333d525f2a5fd0bfef4\` FOREIGN KEY (\`requester_id\`) REFERENCES \`users\`(\`id\`) ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
  }

  public async down(q: QueryRunner): Promise<void> {
    // Đơn của user đã xoá cứng (requester_id NULL) không thể quay về NOT NULL -> xoá như hành vi CASCADE cũ.
    for (const fk of await this.requesterFkNames(q)) {
      await q.query(
        `ALTER TABLE \`leave_requests\` DROP FOREIGN KEY \`${fk}\``,
      );
    }
    await q.query(
      `DELETE FROM \`leave_requests\` WHERE \`requester_id\` IS NULL`,
    );
    await q.query(
      `ALTER TABLE \`leave_requests\` MODIFY \`requester_id\` INT NOT NULL COMMENT 'Người xin nghỉ'`,
    );
    await q.query(
      `ALTER TABLE \`leave_requests\` ADD CONSTRAINT \`FK_ea1ef783333d525f2a5fd0bfef4\` FOREIGN KEY (\`requester_id\`) REFERENCES \`users\`(\`id\`) ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    for (const name of [
      'approver_snapshot_name',
      'requester_snapshot_department_name',
      'requester_snapshot_department_id',
      'requester_snapshot_email',
      'requester_snapshot_name',
      'requester_snapshot_id',
    ]) {
      if (await this.hasColumn(q, name))
        await q.query(`ALTER TABLE \`leave_requests\` DROP COLUMN \`${name}\``);
    }
  }
}
