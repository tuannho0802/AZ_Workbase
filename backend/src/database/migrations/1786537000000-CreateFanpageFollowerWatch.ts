import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Fanpage: bảng `fanpage_follower_watch` - ngày tạo Page + cờ NGHI NGỜ follower đột biến (sự cố 08/12/2026: 0 -> 1.600).
 * Chỉ tạo bảng mới, idempotent. Chưa chạy migration: các tính năng khác vẫn chạy, chỉ không có cờ.
 */
export class CreateFanpageFollowerWatch1786537000000 implements MigrationInterface {
  name = 'CreateFanpageFollowerWatch1786537000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    if (await queryRunner.hasTable('fanpage_follower_watch')) return;
    await queryRunner.query(`
      CREATE TABLE \`fanpage_follower_watch\` (
        \`fanpage_id\` INT NOT NULL,
        \`page_created_date\` DATE NULL DEFAULT NULL,
        \`checked_at\` DATETIME(6) NULL DEFAULT NULL,
        \`flag\` VARCHAR(10) NULL DEFAULT NULL,
        \`flag_from\` INT UNSIGNED NULL DEFAULT NULL,
        \`flag_to\` INT UNSIGNED NULL DEFAULT NULL,
        \`flagged_at\` DATETIME(6) NULL DEFAULT NULL,
        \`confirmed_at\` DATETIME(6) NULL DEFAULT NULL,
        \`dismissed_followers\` INT UNSIGNED NULL DEFAULT NULL,
        \`dismissed_by_id\` INT NULL DEFAULT NULL,
        PRIMARY KEY (\`fanpage_id\`),
        CONSTRAINT \`FK_fanpage_follower_watch_fanpage\` FOREIGN KEY (\`fanpage_id\`) REFERENCES \`fanpages\` (\`id\`) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE IF EXISTS `fanpage_follower_watch`');
  }
}
