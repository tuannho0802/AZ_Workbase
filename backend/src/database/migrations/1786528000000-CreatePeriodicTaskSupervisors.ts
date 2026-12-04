import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * NGƯỜI GIÁM SÁT Công việc định kỳ:
 *   - Bảng `periodic_task_supervisors` (mỗi người 1 cấu hình): phạm vi 'all' | 'departments' (department_ids) |
 *     'users' (watched_user_ids), bật/tạm dừng, ghi chú.
 *   - Quyền `periodic_task_supervisors.manage` (nhị phân) - mặc định CHỈ role admin được phân người giám sát.
 * Idempotent. down(): xoá quyền + bảng.
 */
export class CreatePeriodicTaskSupervisors1786528000000 implements MigrationInterface {
  name = 'CreatePeriodicTaskSupervisors1786528000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    if (!(await queryRunner.hasTable('periodic_task_supervisors'))) {
      await queryRunner.query(`
        CREATE TABLE \`periodic_task_supervisors\` (
          \`id\` INT NOT NULL AUTO_INCREMENT,
          \`user_id\` INT NOT NULL,
          \`scope\` VARCHAR(12) NOT NULL DEFAULT 'all',
          \`department_ids\` JSON NULL,
          \`watched_user_ids\` JSON NULL,
          \`is_active\` TINYINT(1) NOT NULL DEFAULT 1,
          \`note\` VARCHAR(255) NULL,
          \`created_by\` INT NULL,
          \`updated_by\` INT NULL,
          \`created_at\` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
          \`updated_at\` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
          PRIMARY KEY (\`id\`),
          UNIQUE KEY \`UQ_periodic_task_supervisors_user\` (\`user_id\`),
          CONSTRAINT \`FK_periodic_task_supervisors_user\` FOREIGN KEY (\`user_id\`) REFERENCES \`users\` (\`id\`) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
      `);
    }
    await queryRunner.query(`
      INSERT INTO permissions (\`key\`, resource, action, supports_scope, description) VALUES
      ('periodic_task_supervisors.manage', 'periodic_task_supervisors', 'manage', FALSE,
       'Phân Người giám sát Công việc định kỳ (nhận thông báo thay đổi của Task theo toàn hệ thống / phòng ban / người)')
      ON DUPLICATE KEY UPDATE \`key\` = \`key\`;
    `);
    await queryRunner.query(`
      INSERT INTO role_permissions (role_id, permission_id, scope, department_id)
      SELECT r.id, p.id, NULL, NULL
      FROM roles r, permissions p
      WHERE r.code = 'admin' AND p.\`key\` = 'periodic_task_supervisors.manage'
        AND NOT EXISTS (
          SELECT 1 FROM role_permissions x
          WHERE x.role_id = r.id AND x.permission_id = p.id
            AND x.department_id IS NULL AND x.position_id IS NULL
        );
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      "DELETE rp FROM role_permissions rp JOIN permissions p ON p.id = rp.permission_id WHERE p.`key` = 'periodic_task_supervisors.manage'",
    );
    await queryRunner.query("DELETE FROM permissions WHERE `key` = 'periodic_task_supervisors.manage'");
    if (await queryRunner.hasTable('periodic_task_supervisors')) await queryRunner.query('DROP TABLE `periodic_task_supervisors`');
  }
}
