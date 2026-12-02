import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Số liệu Fanpage chuyển sang CHỈ XEM cho MỌI người (kể cả Admin): follower, lượt xem kênh và bài đăng (link, lượt xem,
 * cảm xúc, bình luận, chia sẻ) chỉ do bot quét Facebook ghi -> minh bạch, không ai can thiệp. Gỡ các key không còn route:
 *   fanpage_posts.manage   (thêm / dán nhiều link / sửa bài đăng)
 *   fanpage_posts.delete   (xoá bài đăng)
 *   fanpage_metrics.delete (xoá số liệu định kỳ)
 * `fanpage_metrics.manage` GIỮ LẠI nhưng chỉ còn nghĩa "đặt mục tiêu follower theo tháng" (đổi mô tả).
 * Ghi chú tiến trình (`fanpage_notes.*`) không đổi. Dữ liệu cũ (bài / số liệu nhập tay trước đây) giữ nguyên để xem lịch sử.
 * down() seed lại 3 key cho role admin (route đã bỏ trong code nên chỉ để rollback DB đồng bộ).
 */
export class RemoveFanpageManualDataPermissions1786521000000 implements MigrationInterface {
  name = 'RemoveFanpageManualDataPermissions1786521000000';

  private static readonly KEYS = ['fanpage_posts.manage', 'fanpage_posts.delete', 'fanpage_metrics.delete'];

  public async up(queryRunner: QueryRunner): Promise<void> {
    const keys = RemoveFanpageManualDataPermissions1786521000000.KEYS;
    const ph = keys.map(() => '?').join(',');
    await queryRunner.query(
      `DELETE rp FROM role_permissions rp JOIN permissions p ON p.id = rp.permission_id WHERE p.\`key\` IN (${ph})`,
      keys,
    );
    await queryRunner.query(`DELETE FROM permissions WHERE \`key\` IN (${ph})`, keys);
    await queryRunner.query(
      "UPDATE permissions SET description = 'Đặt mục tiêu follower tăng thêm theo tháng cho Page (số liệu follower / lượt xem / bài đăng chỉ xem, do bot quét)' WHERE `key` = 'fanpage_metrics.manage'",
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      INSERT INTO permissions (\`key\`, resource, action, supports_scope, description) VALUES
      ('fanpage_posts.manage', 'fanpage_posts', 'manage', TRUE, 'Thêm/sửa bài đăng của Page'),
      ('fanpage_posts.delete', 'fanpage_posts', 'delete', TRUE, 'Xoá bài đăng của Page'),
      ('fanpage_metrics.delete', 'fanpage_metrics', 'delete', TRUE, 'Xoá số liệu định kỳ của Page')
      ON DUPLICATE KEY UPDATE \`key\` = \`key\`;
    `);
    for (const key of RemoveFanpageManualDataPermissions1786521000000.KEYS) {
      await queryRunner.query(
        `
        INSERT INTO role_permissions (role_id, permission_id, scope, department_id)
        SELECT r.id, p.id, 'all', NULL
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
    await queryRunner.query(
      "UPDATE permissions SET description = 'Nhập/sửa số liệu định kỳ và mục tiêu của Page' WHERE `key` = 'fanpage_metrics.manage'",
    );
  }
}
