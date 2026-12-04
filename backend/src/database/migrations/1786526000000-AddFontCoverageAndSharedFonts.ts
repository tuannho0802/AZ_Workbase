import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * PLAN_USER_SETTINGS_V2 - GĐ E:
 *   - #12 Kiểm tra đủ dấu tiếng Việt: `user_custom_fonts` thêm `vi_coverage` (0-100, NULL = font cũ chưa kiểm tra) và
 *     `vi_missing` (ký tự thiếu, ≤ 255).
 *   - #10 Font dùng chung: bảng `shared_fonts` (file trong DB như font cá nhân) + quyền `shared_fonts.manage` (nhị phân,
 *     mặc định CHỈ role admin). Ai đăng nhập cũng xem/chọn được font chung (không cần quyền).
 * Idempotent. down(): người đang dùng font chung về font mặc định, xoá quyền, bảng, 2 cột.
 */
export class AddFontCoverageAndSharedFonts1786526000000 implements MigrationInterface {
  name = 'AddFontCoverageAndSharedFonts1786526000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    if (!(await queryRunner.hasColumn('user_custom_fonts', 'vi_coverage'))) {
      await queryRunner.query('ALTER TABLE `user_custom_fonts` ADD `vi_coverage` TINYINT UNSIGNED NULL AFTER `size_bytes`');
    }
    if (!(await queryRunner.hasColumn('user_custom_fonts', 'vi_missing'))) {
      await queryRunner.query('ALTER TABLE `user_custom_fonts` ADD `vi_missing` VARCHAR(255) NULL AFTER `vi_coverage`');
    }
    if (!(await queryRunner.hasTable('shared_fonts'))) {
      await queryRunner.query(`
        CREATE TABLE \`shared_fonts\` (
          \`id\` INT NOT NULL AUTO_INCREMENT,
          \`name\` VARCHAR(100) NOT NULL,
          \`file_name\` VARCHAR(255) NOT NULL,
          \`format\` VARCHAR(10) NOT NULL,
          \`size_bytes\` INT NOT NULL,
          \`data\` MEDIUMBLOB NOT NULL,
          \`vi_coverage\` TINYINT UNSIGNED NULL,
          \`vi_missing\` VARCHAR(255) NULL,
          \`created_by\` INT NULL,
          \`created_at\` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
          PRIMARY KEY (\`id\`),
          UNIQUE KEY \`UQ_shared_fonts_name\` (\`name\`),
          CONSTRAINT \`FK_shared_fonts_created_by\` FOREIGN KEY (\`created_by\`) REFERENCES \`users\` (\`id\`) ON DELETE SET NULL
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
      `);
    }
    await queryRunner.query(`
      INSERT INTO permissions (\`key\`, resource, action, supports_scope, description) VALUES
      ('shared_fonts.manage', 'shared_fonts', 'manage', FALSE, 'Upload / đổi tên / xoá Font dùng chung của công ty (Cài đặt > Font chữ)')
      ON DUPLICATE KEY UPDATE \`key\` = \`key\`;
    `);
    await queryRunner.query(`
      INSERT INTO role_permissions (role_id, permission_id, scope, department_id)
      SELECT r.id, p.id, NULL, NULL
      FROM roles r, permissions p
      WHERE r.code = 'admin' AND p.\`key\` = 'shared_fonts.manage'
        AND NOT EXISTS (
          SELECT 1 FROM role_permissions x
          WHERE x.role_id = r.id AND x.permission_id = p.id
            AND x.department_id IS NULL AND x.position_id IS NULL
        );
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query("UPDATE user_preferences SET font_family = 'default' WHERE font_family LIKE 'shared:%'");
    await queryRunner.query(
      "DELETE rp FROM role_permissions rp JOIN permissions p ON p.id = rp.permission_id WHERE p.`key` = 'shared_fonts.manage'",
    );
    await queryRunner.query("DELETE FROM permissions WHERE `key` = 'shared_fonts.manage'");
    if (await queryRunner.hasTable('shared_fonts')) await queryRunner.query('DROP TABLE `shared_fonts`');
    if (await queryRunner.hasColumn('user_custom_fonts', 'vi_missing')) await queryRunner.query('ALTER TABLE `user_custom_fonts` DROP COLUMN `vi_missing`');
    if (await queryRunner.hasColumn('user_custom_fonts', 'vi_coverage')) await queryRunner.query('ALTER TABLE `user_custom_fonts` DROP COLUMN `vi_coverage`');
  }
}
