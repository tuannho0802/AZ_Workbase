import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Báo cáo KPI Fanpage - bot v1.1.9 chạy trên NHIỀU máy (VPS):
 *  - `fanpage_kpi_bot_agents`: mỗi máy chạy Tool 1 dòng (mã máy do Tool tự sinh, TÊN tự đặt vd "A4" / "A12" - sửa được ở web
 *    và ở Tool), máy, phiên bản, lần liên lạc gần nhất.
 *  - `fanpage_kpi_bot_page_agents`: Page được GÁN TAY cho 1 máy (không có dòng = chia tự động).
 *  - `fanpage_kpi_bot_runs.agent_id`: lượt quét của máy nào (Lịch sử chạy hiện tên máy).
 * Bảng riêng (không thêm cột vào `fanpages`). Idempotent.
 */
export class CreateFanpageKpiBotAgents1786541000000 implements MigrationInterface {
  name = 'CreateFanpageKpiBotAgents1786541000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    if (!(await queryRunner.hasTable('fanpage_kpi_bot_agents')))
      await queryRunner.query(`
        CREATE TABLE \`fanpage_kpi_bot_agents\` (
          \`agent_id\` VARCHAR(40) NOT NULL,
          \`name\` VARCHAR(40) NULL DEFAULT NULL,
          \`name_updated_at\` DATETIME(6) NULL DEFAULT NULL,
          \`host\` VARCHAR(100) NULL DEFAULT NULL,
          \`version\` VARCHAR(20) NULL DEFAULT NULL,
          \`last_seen_at\` DATETIME(6) NULL DEFAULT NULL,
          \`created_at\` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
          \`updated_at\` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
          PRIMARY KEY (\`agent_id\`)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
      `);
    if (!(await queryRunner.hasTable('fanpage_kpi_bot_page_agents')))
      await queryRunner.query(`
        CREATE TABLE \`fanpage_kpi_bot_page_agents\` (
          \`fanpage_id\` INT NOT NULL,
          \`agent_id\` VARCHAR(40) NOT NULL,
          \`created_at\` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
          \`updated_at\` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
          PRIMARY KEY (\`fanpage_id\`),
          KEY \`IDX_fanpage_kpi_bot_page_agents_agent\` (\`agent_id\`),
          CONSTRAINT \`FK_fanpage_kpi_bot_page_agents_fanpage\` FOREIGN KEY (\`fanpage_id\`) REFERENCES \`fanpages\` (\`id\`) ON DELETE CASCADE,
          CONSTRAINT \`FK_fanpage_kpi_bot_page_agents_agent\` FOREIGN KEY (\`agent_id\`) REFERENCES \`fanpage_kpi_bot_agents\` (\`agent_id\`) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
      `);
    if ((await queryRunner.hasTable('fanpage_kpi_bot_runs')) && !(await queryRunner.hasColumn('fanpage_kpi_bot_runs', 'agent_id')))
      await queryRunner.query('ALTER TABLE `fanpage_kpi_bot_runs` ADD `agent_id` VARCHAR(40) NULL DEFAULT NULL');
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    if ((await queryRunner.hasTable('fanpage_kpi_bot_runs')) && (await queryRunner.hasColumn('fanpage_kpi_bot_runs', 'agent_id')))
      await queryRunner.query('ALTER TABLE `fanpage_kpi_bot_runs` DROP COLUMN `agent_id`');
    await queryRunner.query('DROP TABLE IF EXISTS `fanpage_kpi_bot_page_agents`');
    await queryRunner.query('DROP TABLE IF EXISTS `fanpage_kpi_bot_agents`');
  }
}
