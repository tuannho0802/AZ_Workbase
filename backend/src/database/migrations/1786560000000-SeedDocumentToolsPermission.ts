import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Trang "Công cụ tài liệu" (`/cong-cu-tai-lieu`): gộp/tách/xoay PDF, chuyển đổi PDF/Word/Excel/ảnh, OCR.
 * Toàn bộ xử lý chạy trong TRÌNH DUYỆT của người dùng - không có API, không bảng dữ liệu, file không lên server.
 *
 * Permission `document_tools.use` chỉ để Admin bật/tắt trang theo role ở `/phan-quyen` (gate menu + route guard FE,
 * giống `periodic_task_statuses.view`). Seed mặc định cho MỌI role hiện có (kể cả role tuỳ chỉnh) = ai cũng dùng được.
 * Không có scope (supports_scope = FALSE).
 */
export class SeedDocumentToolsPermission1786560000000 implements MigrationInterface {
  name = 'SeedDocumentToolsPermission1786560000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`
      INSERT INTO permissions (\`key\`, resource, action, supports_scope, description) VALUES
      ('document_tools.use', 'document_tools', 'use', FALSE, 'Dùng Công cụ tài liệu (gộp/tách/chuyển đổi PDF, Word, Excel, OCR - xử lý trên máy người dùng)')
      ON DUPLICATE KEY UPDATE \`key\` = \`key\`
    `);
    await q.query(`
      INSERT INTO role_permissions (role_id, permission_id, scope)
      SELECT r.id, p.id, NULL FROM roles r, permissions p
      WHERE p.key = 'document_tools.use'
        AND NOT EXISTS (SELECT 1 FROM role_permissions rp WHERE rp.role_id = r.id AND rp.permission_id = p.id
                        AND rp.department_id IS NULL AND rp.position_id IS NULL)
    `);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(
      `DELETE rp FROM role_permissions rp JOIN permissions p ON p.id = rp.permission_id WHERE p.key = 'document_tools.use'`,
    );
    await q.query(
      `DELETE FROM permissions WHERE \`key\` = 'document_tools.use'`,
    );
  }
}
