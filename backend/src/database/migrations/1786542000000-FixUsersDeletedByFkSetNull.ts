import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Sửa lệch schema: FK `users.deleted_by_id` (ai đã xoá mềm tài khoản) phải là ON DELETE SET NULL như migration
 * AddUserSoftDeleteAndProfilePermissions1779700000000 khai, nhưng DB tạo bằng đồng bộ entity (entity không khai onDelete)
 * lại là NO ACTION -> User từng xoá mềm người khác KHÔNG xoá cứng được (lỗi 500, tái hiện 14/12).
 * Tìm FK hiện có của cột (tên bất kỳ), khác SET NULL thì tạo lại đúng. Idempotent; DB đã đúng thì không làm gì.
 * `UsersService.hardDeleteUser()` cũng đã tự set NULL cột này - migration chỉ để schema đúng thiết kế.
 */
export class FixUsersDeletedByFkSetNull1786542000000 implements MigrationInterface {
  name = 'FixUsersDeletedByFkSetNull1786542000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    if (!(await queryRunner.hasTable('users')) || !(await queryRunner.hasColumn('users', 'deleted_by_id'))) return;
    const fks: Array<{ name: string; rule: string }> = await queryRunner.query(
      `SELECT k.CONSTRAINT_NAME AS name, r.DELETE_RULE AS rule
         FROM information_schema.KEY_COLUMN_USAGE k
         JOIN information_schema.REFERENTIAL_CONSTRAINTS r
           ON r.CONSTRAINT_SCHEMA = k.CONSTRAINT_SCHEMA AND r.CONSTRAINT_NAME = k.CONSTRAINT_NAME AND r.TABLE_NAME = k.TABLE_NAME
        WHERE k.TABLE_SCHEMA = DATABASE() AND k.TABLE_NAME = 'users' AND k.COLUMN_NAME = 'deleted_by_id'
          AND k.REFERENCED_TABLE_NAME = 'users'`,
    );
    if (fks.length === 1 && fks[0].rule === 'SET NULL') return;
    for (const fk of fks) await queryRunner.query(`ALTER TABLE \`users\` DROP FOREIGN KEY \`${fk.name}\``);
    // Dữ liệu mồ côi (trỏ tới user không còn) -> NULL trước khi tạo lại FK.
    await queryRunner.query(
      'UPDATE `users` u LEFT JOIN `users` d ON d.id = u.deleted_by_id SET u.deleted_by_id = NULL WHERE u.deleted_by_id IS NOT NULL AND d.id IS NULL',
    );
    await queryRunner.query(
      'ALTER TABLE `users` ADD CONSTRAINT `FK_users_deleted_by` FOREIGN KEY (`deleted_by_id`) REFERENCES `users` (`id`) ON DELETE SET NULL',
    );
  }

  public async down(): Promise<void> {
    // Không đưa về NO ACTION (đó là trạng thái lỗi). Giữ nguyên.
  }
}
