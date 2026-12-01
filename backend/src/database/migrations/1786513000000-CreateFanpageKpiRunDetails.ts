import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Báo cáo KPI Fanpage: bảng `fanpage_kpi_run_details` lưu CHI TIẾT từng lượt bot quét (từng Page, số liệu trước/sau,
 * nhật ký từng bước) để web có nút "Chi tiết" ở Lịch sử chạy. Chỉ tạo bảng mới, idempotent; down() xoá đúng bảng này.
 */
export class CreateFanpageKpiRunDetails1786513000000 implements MigrationInterface {
  name = 'CreateFanpageKpiRunDetails1786513000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    if (await queryRunner.hasTable('fanpage_kpi_run_details')) return;
    await queryRunner.query(`
      CREATE TABLE \`fanpage_kpi_run_details\` (
        \`run_id\` VARCHAR(32) NOT NULL,
        \`details\` LONGTEXT NOT NULL,
        \`created_at\` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
        \`updated_at\` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
        PRIMARY KEY (\`run_id\`),
        INDEX \`IDX_fanpage_kpi_run_details_created\` (\`created_at\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE IF EXISTS `fanpage_kpi_run_details`');
  }
}
