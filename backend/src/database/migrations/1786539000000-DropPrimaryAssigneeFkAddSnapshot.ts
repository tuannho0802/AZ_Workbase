import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Giữ Công việc định kỳ của User đã bị xoá CỨNG:
 * 1. Thêm `periodic_tasks.primary_assignee_name_snapshot` (tên chụp lại lúc xoá cứng; `hardDeleteUser` ghi).
 * 2. Bỏ FK `primary_assignee_id -> users.id` (trước là RESTRICT nên xoá cứng User có Task sẽ bị DB chặn).
 *    Cột giữ NOT NULL + giữ id cũ (AUTO_INCREMENT không tái dùng id) -> Task vẫn gom đúng theo người, FE hiện tên snapshot + Tag "Đã xoá".
 * Xoá MỀM không bị ảnh hưởng (dòng User còn nguyên, API JOIN `.withDeleted()` lấy tên).
 * Tên FK do TypeORM tự sinh -> tra trong INFORMATION_SCHEMA, không đoán. MySQL không có `ADD COLUMN IF NOT EXISTS` -> kiểm tra bằng getTable().
 */
export class DropPrimaryAssigneeFkAddSnapshot1786539000000 implements MigrationInterface {
  name = 'DropPrimaryAssigneeFkAddSnapshot1786539000000';

  private async findFkNames(queryRunner: QueryRunner): Promise<string[]> {
    const rows: Array<{ CONSTRAINT_NAME: string }> = await queryRunner.query(
      `SELECT CONSTRAINT_NAME FROM INFORMATION_SCHEMA.KEY_COLUMN_USAGE
        WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'periodic_tasks'
          AND COLUMN_NAME = 'primary_assignee_id' AND REFERENCED_TABLE_NAME = 'users'`,
    );
    return rows.map((r) => r.CONSTRAINT_NAME);
  }

  public async up(queryRunner: QueryRunner): Promise<void> {
    const table = await queryRunner.getTable('periodic_tasks');
    if (!table?.findColumnByName('primary_assignee_name_snapshot')) {
      await queryRunner.query(
        "ALTER TABLE `periodic_tasks` ADD COLUMN `primary_assignee_name_snapshot` VARCHAR(100) NULL COMMENT 'Tên người phụ trách chính chụp lúc User bị xoá cứng' AFTER `primary_assignee_id`",
      );
    }
    for (const fk of await this.findFkNames(queryRunner)) {
      await queryRunner.query(`ALTER TABLE \`periodic_tasks\` DROP FOREIGN KEY \`${fk}\``);
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Khôi phục FK RESTRICT. Sẽ LỖI nếu còn Task trỏ tới User đã xoá cứng -> phải xử lý dữ liệu đó trước khi revert.
    if ((await this.findFkNames(queryRunner)).length === 0) {
      await queryRunner.query(
        'ALTER TABLE `periodic_tasks` ADD CONSTRAINT `FK_periodic_tasks_primary_assignee` FOREIGN KEY (`primary_assignee_id`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION',
      );
    }
    const table = await queryRunner.getTable('periodic_tasks');
    if (table?.findColumnByName('primary_assignee_name_snapshot')) {
      await queryRunner.query('ALTER TABLE `periodic_tasks` DROP COLUMN `primary_assignee_name_snapshot`');
    }
  }
}
