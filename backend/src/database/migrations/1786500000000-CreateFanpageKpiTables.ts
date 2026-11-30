import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Báo cáo KPI Fanpage - CHỈ TẠO 2 BẢNG MỚI (`fanpage_kpi_daily`, `fanpage_kpi_clips`), không sửa bảng cũ.
 * Cài đặt KPI lưu ở bảng `settings` có sẵn (key `fanpage_kpi.config`), không cần migration.
 * `down()` xoá đúng 2 bảng này -> hoàn tác sạch.
 */
export class CreateFanpageKpiTables1786500000000 implements MigrationInterface {
  name = 'CreateFanpageKpiTables1786500000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    if (!(await queryRunner.hasTable('fanpage_kpi_daily'))) {
      await queryRunner.query(`
        CREATE TABLE \`fanpage_kpi_daily\` (
          \`id\` INT NOT NULL AUTO_INCREMENT,
          \`fanpage_id\` INT NOT NULL,
          \`report_date\` DATE NOT NULL COMMENT 'Ngày bắt đầu khung KPI 9:00 -> 9:00 hôm sau (giờ VN)',
          \`clip_count\` INT UNSIGNED NOT NULL DEFAULT 0,
          \`total_views\` INT UNSIGNED NOT NULL DEFAULT 0,
          \`total_likes\` INT UNSIGNED NOT NULL DEFAULT 0,
          \`total_comments\` INT UNSIGNED NOT NULL DEFAULT 0,
          \`followers\` INT UNSIGNED NULL DEFAULT NULL,
          \`new_followers\` INT NULL DEFAULT NULL,
          \`is_final\` TINYINT NOT NULL DEFAULT 0,
          \`scanned_at\` DATETIME NOT NULL,
          \`created_at\` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
          \`updated_at\` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
          PRIMARY KEY (\`id\`),
          UNIQUE INDEX \`UQ_fanpage_kpi_daily_page_date\` (\`fanpage_id\`, \`report_date\`),
          INDEX \`IDX_fanpage_kpi_daily_date\` (\`report_date\`),
          CONSTRAINT \`FK_fanpage_kpi_daily_fanpage\` FOREIGN KEY (\`fanpage_id\`) REFERENCES \`fanpages\` (\`id\`) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
      `);
    }
    if (!(await queryRunner.hasTable('fanpage_kpi_clips'))) {
      await queryRunner.query(`
        CREATE TABLE \`fanpage_kpi_clips\` (
          \`id\` INT NOT NULL AUTO_INCREMENT,
          \`daily_id\` INT NOT NULL,
          \`external_id\` VARCHAR(64) NOT NULL,
          \`url\` VARCHAR(500) NULL DEFAULT NULL,
          \`title\` VARCHAR(500) NULL DEFAULT NULL,
          \`published_at\` DATETIME NOT NULL,
          \`views\` INT UNSIGNED NOT NULL DEFAULT 0,
          \`views_text\` VARCHAR(20) NULL DEFAULT NULL,
          \`likes\` INT UNSIGNED NOT NULL DEFAULT 0,
          \`comments\` INT UNSIGNED NOT NULL DEFAULT 0,
          PRIMARY KEY (\`id\`),
          UNIQUE INDEX \`UQ_fanpage_kpi_clips_daily_ext\` (\`daily_id\`, \`external_id\`),
          CONSTRAINT \`FK_fanpage_kpi_clips_daily\` FOREIGN KEY (\`daily_id\`) REFERENCES \`fanpage_kpi_daily\` (\`id\`) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
      `);
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    if (await queryRunner.hasTable('fanpage_kpi_clips'))
      await queryRunner.query('DROP TABLE `fanpage_kpi_clips`');
    if (await queryRunner.hasTable('fanpage_kpi_daily'))
      await queryRunner.query('DROP TABLE `fanpage_kpi_daily`');
  }
}
