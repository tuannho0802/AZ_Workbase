import { MigrationInterface, QueryRunner } from 'typeorm';
/**
 * Tách quyền XOÁ VĨNH VIỄN nhân viên khỏi `users.delete`.
 * - `users.delete` (giữ nguyên key): xoá mềm (chuyển vào thùng rác) + khôi phục + xem tab "Đã xoá".
 * - `users.hard_delete` (MỚI): CHỈ xoá vĩnh viễn tài khoản đang nằm trong thùng rác (không thể hoàn tác).
 * Mặc định CHỈ role `admin` (supports_scope=FALSE -> scope NULL). Role khác đang có `users.delete` KHÔNG tự được
 * cấp quyền mới — Admin cấp thêm ở trang Phân quyền nếu cần. Idempotent: ON DUPLICATE KEY + NOT EXISTS.
 */
export class AddUsersHardDeletePermission1786533000000 implements MigrationInterface {
    name = 'AddUsersHardDeletePermission1786533000000';

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`
      INSERT INTO permissions (\`key\`, resource, action, supports_scope, description) VALUES
      ('users.hard_delete', 'users', 'hard_delete', FALSE, 'Xoá vĩnh viễn tài khoản nhân viên trong thùng rác (không thể hoàn tác) - cần kèm quyền delete để thấy thùng rác')
      ON DUPLICATE KEY UPDATE \`key\` = \`key\`;
    `);
        await queryRunner.query(`
      UPDATE permissions SET description = 'Xoá mềm (chuyển vào thùng rác), khôi phục tài khoản nhân viên'
      WHERE \`key\` = 'users.delete';
    `);
        await queryRunner.query(`
      INSERT INTO role_permissions (role_id, permission_id, scope)
      SELECT r.id, p.id, NULL
      FROM roles r, permissions p
      WHERE r.code = 'admin' AND p.key = 'users.hard_delete'
        AND NOT EXISTS (SELECT 1 FROM role_permissions rp WHERE rp.role_id = r.id AND rp.permission_id = p.id AND rp.department_id IS NULL);
    `);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`
      DELETE rp FROM role_permissions rp JOIN permissions p ON p.id = rp.permission_id WHERE p.key = 'users.hard_delete';
    `);
        await queryRunner.query(`DELETE FROM permissions WHERE \`key\` = 'users.hard_delete'`);
        await queryRunner.query(`
      UPDATE permissions SET description = 'Khoá/Xoá tài khoản nhân viên' WHERE \`key\` = 'users.delete';
    `);
    }
}
