import { MigrationInterface, QueryRunner, TableColumn } from 'typeorm';

/**
 * PLAN_USER_SETTINGS_V2 - GĐ C (+ cột dùng ở GĐ D): mở rộng `user_preferences`:
 *   - `font_size`     TINYINT UNSIGNED NULL     : cỡ chữ cơ sở 13 | 14 | 15 | 16 | 18 (NULL = 14 mặc định).
 *   - `density`       VARCHAR(12) 'comfortable' : mật độ hiển thị 'comfortable' (thoải mái) | 'compact' (gọn).
 *   - `sidebar_theme` VARCHAR(10) 'dark'        : kiểu Sidebar 'dark' | 'light' | 'primary' (GĐ D - thêm sẵn để 1 migration).
 * Dòng cũ nhận mặc định = giao diện hiện tại (không ai bị đổi gì). Idempotent (hasColumn). down() xoá 3 cột.
 */
export class ExtendUserPreferencesDisplay1786525000000 implements MigrationInterface {
  name = 'ExtendUserPreferencesDisplay1786525000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    if (!(await queryRunner.hasTable('user_preferences'))) return;
    if (!(await queryRunner.hasColumn('user_preferences', 'font_size'))) {
      await queryRunner.addColumn('user_preferences', new TableColumn({ name: 'font_size', type: 'tinyint', unsigned: true, isNullable: true }));
    }
    if (!(await queryRunner.hasColumn('user_preferences', 'density'))) {
      await queryRunner.addColumn(
        'user_preferences',
        new TableColumn({ name: 'density', type: 'varchar', length: '12', isNullable: false, default: "'comfortable'" }),
      );
    }
    if (!(await queryRunner.hasColumn('user_preferences', 'sidebar_theme'))) {
      await queryRunner.addColumn(
        'user_preferences',
        new TableColumn({ name: 'sidebar_theme', type: 'varchar', length: '10', isNullable: false, default: "'dark'" }),
      );
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    if (!(await queryRunner.hasTable('user_preferences'))) return;
    for (const col of ['sidebar_theme', 'density', 'font_size']) {
      if (await queryRunner.hasColumn('user_preferences', col)) await queryRunner.dropColumn('user_preferences', col);
    }
  }
}
