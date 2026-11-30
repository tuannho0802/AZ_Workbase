import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Liên kết Báo cáo KPI Fanpage (bot) với module Fanpage:
 *  1. Bảng `fanpage_activity_logs`: nhật ký cập nhật từng Page (thủ công / bot), giống nhật ký của Công việc định kỳ.
 *  2. `fanpage_posts.source` ('manual'|'bot') + `external_id` (reel id): bot tạo bài đăng từ clip quét được, nhận ra bài đã có.
 *  3. `fanpage_metric_snapshots.source`: follower do bot ghi; người dùng sửa tay thì bot không ghi đè.
 * Dữ liệu cũ mặc định 'manual'. Idempotent (kiểm tra trước khi thêm). down() bỏ đúng các phần này.
 */
export class AddFanpageActivityLogsAndBotSync1786511000000 implements MigrationInterface {
  name = 'AddFanpageActivityLogsAndBotSync1786511000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    if (!(await queryRunner.hasTable('fanpage_activity_logs'))) {
      await queryRunner.query(`
        CREATE TABLE \`fanpage_activity_logs\` (
          \`id\` INT NOT NULL AUTO_INCREMENT,
          \`fanpage_id\` INT NOT NULL,
          \`source\` VARCHAR(10) NOT NULL DEFAULT 'manual',
          \`action\` VARCHAR(50) NOT NULL,
          \`user_id\` INT NULL DEFAULT NULL,
          \`summary\` VARCHAR(500) NOT NULL,
          \`data\` JSON NULL,
          \`created_at\` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
          PRIMARY KEY (\`id\`),
          INDEX \`IDX_fanpage_activity_page_time\` (\`fanpage_id\`, \`created_at\`),
          CONSTRAINT \`FK_fanpage_activity_fanpage\` FOREIGN KEY (\`fanpage_id\`) REFERENCES \`fanpages\` (\`id\`) ON DELETE CASCADE,
          CONSTRAINT \`FK_fanpage_activity_user\` FOREIGN KEY (\`user_id\`) REFERENCES \`users\` (\`id\`) ON DELETE SET NULL
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
      `);
    }
    if (!(await queryRunner.hasColumn('fanpage_posts', 'source'))) {
      await queryRunner.query(`ALTER TABLE \`fanpage_posts\` ADD \`source\` VARCHAR(10) NOT NULL DEFAULT 'manual'`);
    }
    if (!(await queryRunner.hasColumn('fanpage_posts', 'external_id'))) {
      await queryRunner.query(`ALTER TABLE \`fanpage_posts\` ADD \`external_id\` VARCHAR(64) NULL DEFAULT NULL`);
      await queryRunner.query(`CREATE INDEX \`IDX_fanpage_posts_page_external\` ON \`fanpage_posts\` (\`fanpage_id\`, \`external_id\`)`);
    }
    if (!(await queryRunner.hasColumn('fanpage_metric_snapshots', 'source'))) {
      await queryRunner.query(`ALTER TABLE \`fanpage_metric_snapshots\` ADD \`source\` VARCHAR(10) NOT NULL DEFAULT 'manual'`);
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    if (await queryRunner.hasColumn('fanpage_metric_snapshots', 'source')) {
      await queryRunner.query('ALTER TABLE `fanpage_metric_snapshots` DROP COLUMN `source`');
    }
    if (await queryRunner.hasColumn('fanpage_posts', 'external_id')) {
      await queryRunner.query('DROP INDEX `IDX_fanpage_posts_page_external` ON `fanpage_posts`');
      await queryRunner.query('ALTER TABLE `fanpage_posts` DROP COLUMN `external_id`');
    }
    if (await queryRunner.hasColumn('fanpage_posts', 'source')) {
      await queryRunner.query('ALTER TABLE `fanpage_posts` DROP COLUMN `source`');
    }
    if (await queryRunner.hasTable('fanpage_activity_logs')) await queryRunner.query('DROP TABLE `fanpage_activity_logs`');
  }
}
