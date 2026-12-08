import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Báo cáo KPI Fanpage: phát hiện Page "Nghi bị ẩn / đổi link" - Page có clip gần đây mà bot (phiên tốt) không thấy video nào
 * nhiều lượt liên tiếp. Thêm `empty_streak` (số lượt liên tiếp không thấy video) + `suspect_hidden_at` vào
 * `fanpage_kpi_page_states`. Idempotent.
 */
export class AddFanpageKpiPageSuspectHidden1786536000000 implements MigrationInterface {
  name = 'AddFanpageKpiPageSuspectHidden1786536000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    if (!(await queryRunner.hasTable('fanpage_kpi_page_states'))) return;
    if (!(await queryRunner.hasColumn('fanpage_kpi_page_states', 'empty_streak')))
      await queryRunner.query('ALTER TABLE `fanpage_kpi_page_states` ADD `empty_streak` INT NOT NULL DEFAULT 0');
    if (!(await queryRunner.hasColumn('fanpage_kpi_page_states', 'suspect_hidden_at')))
      await queryRunner.query('ALTER TABLE `fanpage_kpi_page_states` ADD `suspect_hidden_at` DATETIME(6) NULL DEFAULT NULL');
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    if (await queryRunner.hasColumn('fanpage_kpi_page_states', 'suspect_hidden_at'))
      await queryRunner.query('ALTER TABLE `fanpage_kpi_page_states` DROP COLUMN `suspect_hidden_at`');
    if (await queryRunner.hasColumn('fanpage_kpi_page_states', 'empty_streak'))
      await queryRunner.query('ALTER TABLE `fanpage_kpi_page_states` DROP COLUMN `empty_streak`');
  }
}
