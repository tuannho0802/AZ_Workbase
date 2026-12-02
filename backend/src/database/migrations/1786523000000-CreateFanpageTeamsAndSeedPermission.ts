import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Team nhân sự của Fanpage (Team A, B, C...):
 *   - `fanpage_teams`: danh mục team (tên duy nhất, màu, thứ tự).
 *   - `fanpage_team_members`: nhân sự của team. MỖI NGƯỜI CHỈ Ở 1 TEAM (UNIQUE user_id) -> so sánh giữa các team không
 *     bị đếm trùng. Mỗi team cần ít nhất 1 người (kiểm ở service khi lưu).
 *   - Page thuộc team của NGƯỜI PHỤ TRÁCH CHÍNH (`fanpages.owner_id`) - không thêm cột vào `fanpages`.
 *   - Seed sẵn Team A, Team B, Team C (chưa có người - Admin phân người ở nút "Team").
 *   - Quyền `fanpage_teams.manage` (nhị phân): phân team / thêm / sửa / xoá team. Mặc định CHỈ role admin.
 * Idempotent. down() xoá 2 bảng + quyền.
 */
export class CreateFanpageTeamsAndSeedPermission1786523000000 implements MigrationInterface {
  name = 'CreateFanpageTeamsAndSeedPermission1786523000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    if (!(await queryRunner.hasTable('fanpage_teams'))) {
      await queryRunner.query(`
        CREATE TABLE \`fanpage_teams\` (
          \`id\` INT NOT NULL AUTO_INCREMENT,
          \`name\` VARCHAR(50) NOT NULL,
          \`color\` VARCHAR(20) NOT NULL DEFAULT '#1677ff',
          \`sort_order\` INT NOT NULL DEFAULT 0,
          \`created_at\` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
          \`updated_at\` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
          PRIMARY KEY (\`id\`),
          UNIQUE KEY \`UQ_fanpage_teams_name\` (\`name\`)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
      `);
    }
    if (!(await queryRunner.hasTable('fanpage_team_members'))) {
      await queryRunner.query(`
        CREATE TABLE \`fanpage_team_members\` (
          \`team_id\` INT NOT NULL,
          \`user_id\` INT NOT NULL,
          \`created_at\` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
          PRIMARY KEY (\`team_id\`, \`user_id\`),
          UNIQUE KEY \`UQ_fanpage_team_members_user\` (\`user_id\`),
          CONSTRAINT \`FK_fanpage_team_members_team\` FOREIGN KEY (\`team_id\`) REFERENCES \`fanpage_teams\` (\`id\`) ON DELETE CASCADE,
          CONSTRAINT \`FK_fanpage_team_members_user\` FOREIGN KEY (\`user_id\`) REFERENCES \`users\` (\`id\`) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
      `);
    }
    await queryRunner.query(`
      INSERT INTO fanpage_teams (name, color, sort_order) VALUES
      ('Team A', '#1677ff', 1), ('Team B', '#52c41a', 2), ('Team C', '#fa8c16', 3)
      ON DUPLICATE KEY UPDATE name = name;
    `);

    await queryRunner.query(`
      INSERT INTO permissions (\`key\`, resource, action, supports_scope, description) VALUES
      ('fanpage_teams.manage', 'fanpage_teams', 'manage', FALSE, 'Phân nhân sự vào Team Fanpage (Team A, B, C...), thêm / sửa / xoá team')
      ON DUPLICATE KEY UPDATE \`key\` = \`key\`;
    `);
    await queryRunner.query(`
      INSERT INTO role_permissions (role_id, permission_id, scope, department_id)
      SELECT r.id, p.id, NULL, NULL
      FROM roles r, permissions p
      WHERE r.code = 'admin' AND p.\`key\` = 'fanpage_teams.manage'
        AND NOT EXISTS (
          SELECT 1 FROM role_permissions x
          WHERE x.role_id = r.id AND x.permission_id = p.id
            AND x.department_id IS NULL AND x.position_id IS NULL
        );
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      "DELETE rp FROM role_permissions rp JOIN permissions p ON p.id = rp.permission_id WHERE p.`key` = 'fanpage_teams.manage'",
    );
    await queryRunner.query(
      "DELETE FROM permissions WHERE `key` = 'fanpage_teams.manage'",
    );
    if (await queryRunner.hasTable('fanpage_team_members'))
      await queryRunner.query('DROP TABLE `fanpage_team_members`');
    if (await queryRunner.hasTable('fanpage_teams'))
      await queryRunner.query('DROP TABLE `fanpage_teams`');
  }
}
