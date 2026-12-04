import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Thông báo đẩy (Web Push) - PLAN_PUSH_NOTIFICATIONS mục 4:
 *   - `push_subscriptions`: mỗi thiết bị/trình duyệt đã bật 1 dòng (endpoint + khoá mã hoá), UNIQUE theo hash endpoint.
 *   - `push_settings`: cài đặt đẩy của từng người (công tắc tổng, nội dung, khoá tắt, giờ yên lặng, gửi bù).
 * Không cần quyền mới (mỗi người chỉ quản lý thiết bị / cài đặt của chính mình). Idempotent; down() xoá 2 bảng.
 */
export class CreatePushNotifications1786530000000 implements MigrationInterface {
  name = 'CreatePushNotifications1786530000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    if (!(await queryRunner.hasTable('push_subscriptions'))) {
      await queryRunner.query(`
        CREATE TABLE \`push_subscriptions\` (
          \`id\` INT NOT NULL AUTO_INCREMENT,
          \`user_id\` INT NOT NULL,
          \`endpoint\` TEXT NOT NULL,
          \`endpoint_hash\` CHAR(64) NOT NULL,
          \`p256dh\` VARCHAR(255) NOT NULL,
          \`auth\` VARCHAR(255) NOT NULL,
          \`device_label\` VARCHAR(100) NOT NULL,
          \`platform\` VARCHAR(20) NOT NULL,
          \`user_agent\` VARCHAR(255) NULL,
          \`is_active\` TINYINT(1) NOT NULL DEFAULT 1,
          \`created_at\` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
          \`last_seen_at\` DATETIME NULL,
          \`last_success_at\` DATETIME NULL,
          \`fail_count\` SMALLINT NOT NULL DEFAULT 0,
          PRIMARY KEY (\`id\`),
          UNIQUE KEY \`UQ_push_subscriptions_endpoint_hash\` (\`endpoint_hash\`),
          KEY \`IDX_push_subscriptions_user\` (\`user_id\`),
          CONSTRAINT \`FK_push_subscriptions_user\` FOREIGN KEY (\`user_id\`) REFERENCES \`users\` (\`id\`) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
      `);
    }
    if (!(await queryRunner.hasTable('push_settings'))) {
      await queryRunner.query(`
        CREATE TABLE \`push_settings\` (
          \`user_id\` INT NOT NULL,
          \`enabled\` TINYINT(1) NOT NULL DEFAULT 1,
          \`content_mode\` VARCHAR(10) NOT NULL DEFAULT 'detailed',
          \`disabled_keys\` JSON NULL,
          \`quiet_enabled\` TINYINT(1) NOT NULL DEFAULT 0,
          \`quiet_start\` CHAR(5) NOT NULL DEFAULT '22:00',
          \`quiet_end\` CHAR(5) NOT NULL DEFAULT '07:00',
          \`quiet_days\` JSON NULL,
          \`timezone\` VARCHAR(40) NOT NULL DEFAULT 'Asia/Ho_Chi_Minh',
          \`catchup_mode\` VARCHAR(10) NOT NULL DEFAULT 'summary',
          \`last_catchup_at\` DATETIME NULL,
          \`updated_at\` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
          PRIMARY KEY (\`user_id\`),
          CONSTRAINT \`FK_push_settings_user\` FOREIGN KEY (\`user_id\`) REFERENCES \`users\` (\`id\`) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
      `);
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    if (await queryRunner.hasTable('push_settings'))
      await queryRunner.query('DROP TABLE `push_settings`');
    if (await queryRunner.hasTable('push_subscriptions'))
      await queryRunner.query('DROP TABLE `push_subscriptions`');
  }
}
