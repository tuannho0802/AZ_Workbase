import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Báo cáo KPI Fanpage chuyển từ "hardcode chỉ role admin" (AdminRoleGuard) sang bảng Phân quyền:
 *   fanpage_kpi.view    nhị phân  Xem trang Báo cáo KPI Fanpage + thẻ "Bot quét" ở trang Fanpage
 *   fanpage_kpi.manage  nhị phân  Cài đặt KPI + bấm "Quét ngay" / huỷ yêu cầu quét
 * Mặc định CHỈ role admin (giữ đúng hành vi cũ); Root Admin cấp thêm cho role khác ở trang Phân quyền khi cần.
 * Seed Toàn cục (`department_id IS NULL AND position_id IS NULL`). Idempotent. down() xoá theo key.
 */
export class SeedFanpageKpiPermissions1786510000000 implements MigrationInterface {
  name = 'SeedFanpageKpiPermissions1786510000000';

  private static readonly KEYS = ['fanpage_kpi.view', 'fanpage_kpi.manage'];

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      INSERT INTO permissions (\`key\`, resource, action, supports_scope, description) VALUES
      ('fanpage_kpi.view', 'fanpage_kpi', 'view', FALSE, 'Xem trang Báo cáo KPI Fanpage (số clip/view/like/bình luận do bot quét) và lần chạy cuối của bot ở trang Fanpage'),
      ('fanpage_kpi.manage', 'fanpage_kpi', 'manage', FALSE, 'Cài đặt KPI Fanpage và ra lệnh bot "Quét ngay" / huỷ yêu cầu quét')
      ON DUPLICATE KEY UPDATE \`key\` = \`key\`;
    `);
    for (const key of SeedFanpageKpiPermissions1786510000000.KEYS) {
      await queryRunner.query(
        `
        INSERT INTO role_permissions (role_id, permission_id, scope, department_id)
        SELECT r.id, p.id, NULL, NULL
        FROM roles r, permissions p
        WHERE r.code = 'admin' AND p.\`key\` = ?
          AND NOT EXISTS (
            SELECT 1 FROM role_permissions x
            WHERE x.role_id = r.id AND x.permission_id = p.id
              AND x.department_id IS NULL AND x.position_id IS NULL
          );
        `,
        [key],
      );
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    const keys = SeedFanpageKpiPermissions1786510000000.KEYS;
    const ph = keys.map(() => '?').join(',');
    await queryRunner.query(
      `DELETE rp FROM role_permissions rp JOIN permissions p ON p.id = rp.permission_id WHERE p.\`key\` IN (${ph})`,
      keys,
    );
    await queryRunner.query(`DELETE FROM permissions WHERE \`key\` IN (${ph})`, keys);
  }
}
