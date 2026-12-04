import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Thông báo đẩy GĐ 4 (PLAN_PUSH_NOTIFICATIONS mục 7): tuỳ chọn "Vẫn đẩy thông báo từ quản lý trong giờ yên lặng"
 * (mặc định TẮT). Idempotent; down() xoá cột.
 */
export class AddPushQuietAllowManual1786531000000 implements MigrationInterface {
  name = 'AddPushQuietAllowManual1786531000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    if (!(await queryRunner.hasColumn('push_settings', 'quiet_allow_manual'))) {
      await queryRunner.query(
        'ALTER TABLE `push_settings` ADD `quiet_allow_manual` TINYINT(1) NOT NULL DEFAULT 0 AFTER `quiet_days`',
      );
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    if (await queryRunner.hasColumn('push_settings', 'quiet_allow_manual')) {
      await queryRunner.query(
        'ALTER TABLE `push_settings` DROP COLUMN `quiet_allow_manual`',
      );
    }
  }
}
