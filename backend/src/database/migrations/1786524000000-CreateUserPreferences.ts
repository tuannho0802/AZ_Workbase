import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Cài đặt hiển thị riêng của từng user (trang "Cài đặt"):
 *   - `user_preferences`: 1 dòng / user - chế độ sáng/tối, màu chủ đạo, font chữ, cấu hình Sidebar (JSON: thứ tự
 *     mục menu, bật/tắt nhóm, các nhóm tuỳ chỉnh). Chưa có dòng = mặc định hệ thống (sáng, màu xanh, font mặc định,
 *     sidebar như cũ, nhóm TẮT).
 *   - `user_custom_fonts`: font chữ user tự upload (woff2/woff/ttf/otf, ≤ 2MB, ≤ 5 file/user) lưu MEDIUMBLOB.
 * Không thêm permission: ai đăng nhập cũng chỉnh được cài đặt CỦA CHÍNH MÌNH. Idempotent. down() xoá 2 bảng.
 */
export class CreateUserPreferences1786524000000 implements MigrationInterface {
  name = 'CreateUserPreferences1786524000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    if (!(await queryRunner.hasTable('user_preferences'))) {
      await queryRunner.query(`
        CREATE TABLE \`user_preferences\` (
          \`id\` INT NOT NULL AUTO_INCREMENT,
          \`user_id\` INT NOT NULL,
          \`theme_mode\` VARCHAR(10) NOT NULL DEFAULT 'light',
          \`primary_color\` VARCHAR(9) NULL,
          \`font_family\` VARCHAR(60) NOT NULL DEFAULT 'default',
          \`sidebar_config\` JSON NULL,
          \`created_at\` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
          \`updated_at\` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
          PRIMARY KEY (\`id\`),
          UNIQUE KEY \`UQ_user_preferences_user\` (\`user_id\`),
          CONSTRAINT \`FK_user_preferences_user\` FOREIGN KEY (\`user_id\`) REFERENCES \`users\` (\`id\`) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
      `);
    }
    if (!(await queryRunner.hasTable('user_custom_fonts'))) {
      await queryRunner.query(`
        CREATE TABLE \`user_custom_fonts\` (
          \`id\` INT NOT NULL AUTO_INCREMENT,
          \`user_id\` INT NOT NULL,
          \`name\` VARCHAR(100) NOT NULL,
          \`file_name\` VARCHAR(255) NOT NULL,
          \`format\` VARCHAR(10) NOT NULL,
          \`size_bytes\` INT NOT NULL,
          \`data\` MEDIUMBLOB NOT NULL,
          \`created_at\` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
          PRIMARY KEY (\`id\`),
          KEY \`IDX_user_custom_fonts_user\` (\`user_id\`),
          CONSTRAINT \`FK_user_custom_fonts_user\` FOREIGN KEY (\`user_id\`) REFERENCES \`users\` (\`id\`) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
      `);
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE IF EXISTS `user_custom_fonts`');
    await queryRunner.query('DROP TABLE IF EXISTS `user_preferences`');
  }
}
