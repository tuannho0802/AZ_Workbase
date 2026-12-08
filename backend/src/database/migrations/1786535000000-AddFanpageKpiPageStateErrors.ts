import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Báo cáo KPI Fanpage: thêm lỗi quét gần nhất của từng Page vào `fanpage_kpi_page_states` (`last_error`, `last_error_at`).
 * Web chỉ gắn nhãn "Kẹt" cho Page thiếu số liệu khi bot BÁO LỖI Page đó trong 24 giờ qua (không đoán theo tuổi Page).
 * Idempotent.
 */
export class AddFanpageKpiPageStateErrors1786535000000 implements MigrationInterface {
  name = 'AddFanpageKpiPageStateErrors1786535000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    if (!(await queryRunner.hasTable('fanpage_kpi_page_states'))) return;
    if (!(await queryRunner.hasColumn('fanpage_kpi_page_states', 'last_error')))
      await queryRunner.query('ALTER TABLE `fanpage_kpi_page_states` ADD `last_error` VARCHAR(300) NULL DEFAULT NULL');
    if (!(await queryRunner.hasColumn('fanpage_kpi_page_states', 'last_error_at')))
      await queryRunner.query('ALTER TABLE `fanpage_kpi_page_states` ADD `last_error_at` DATETIME(6) NULL DEFAULT NULL');
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    if (await queryRunner.hasColumn('fanpage_kpi_page_states', 'last_error_at'))
      await queryRunner.query('ALTER TABLE `fanpage_kpi_page_states` DROP COLUMN `last_error_at`');
    if (await queryRunner.hasColumn('fanpage_kpi_page_states', 'last_error'))
      await queryRunner.query('ALTER TABLE `fanpage_kpi_page_states` DROP COLUMN `last_error`');
  }
}
