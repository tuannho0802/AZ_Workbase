import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Báo cáo KPI Fanpage: bảng `fanpage_kpi_backups` - sao lưu số liệu (Page, ngày) trước khi bị bot ghi đè, để khôi phục
 * khi quét lại sai (sự cố 07/12/2026: Facebook đăng xuất, bot ghi 0 đè số liệu ngày 01/12). Chỉ tạo bảng mới, idempotent.
 */
export class CreateFanpageKpiBackups1786532000000 implements MigrationInterface {
  name = 'CreateFanpageKpiBackups1786532000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    if (await queryRunner.hasTable('fanpage_kpi_backups')) return;
    await queryRunner.query(`
      CREATE TABLE \`fanpage_kpi_backups\` (
        \`id\` INT NOT NULL AUTO_INCREMENT,
        \`fanpage_id\` INT NOT NULL,
        \`report_date\` DATE NOT NULL,
        \`reason\` VARCHAR(20) NOT NULL,
        \`run_id\` VARCHAR(32) NULL DEFAULT NULL,
        \`daily\` TEXT NOT NULL,
        \`clips\` LONGTEXT NOT NULL,
        \`created_at\` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
        PRIMARY KEY (\`id\`),
        INDEX \`IDX_fanpage_kpi_backups_date_page\` (\`report_date\`, \`fanpage_id\`),
        INDEX \`IDX_fanpage_kpi_backups_created\` (\`created_at\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE IF EXISTS `fanpage_kpi_backups`');
  }
}
