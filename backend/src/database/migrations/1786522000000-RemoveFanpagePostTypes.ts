import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Bỏ hẳn tính năng "Loại bài" của Fanpage (bài đăng giờ CHỈ XEM, do bot quét Facebook tạo -> không ai phân loại nữa):
 *   - gỡ FK `FK_fanpage_posts_post_type` + cột `fanpage_posts.post_type_id`;
 *   - xoá bảng `fanpage_post_types`;
 *   - gỡ quyền `fanpage_post_types.manage` (role_permissions + permissions).
 * Idempotent. down() tạo lại bảng / cột / FK / quyền (admin, assistant) nhưng KHÔNG khôi phục được dữ liệu loại bài đã xoá.
 */
export class RemoveFanpagePostTypes1786522000000 implements MigrationInterface {
  name = 'RemoveFanpagePostTypes1786522000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const posts = await queryRunner.getTable('fanpage_posts');
    const fk = posts?.foreignKeys.find((f) => f.columnNames.includes('post_type_id'));
    if (fk) await queryRunner.query(`ALTER TABLE \`fanpage_posts\` DROP FOREIGN KEY \`${fk.name}\``);
    const idx = posts?.indices.filter((i) => i.columnNames.length === 1 && i.columnNames[0] === 'post_type_id') ?? [];
    for (const i of idx) await queryRunner.query(`ALTER TABLE \`fanpage_posts\` DROP INDEX \`${i.name}\``);
    if (posts?.findColumnByName('post_type_id')) {
      await queryRunner.query('ALTER TABLE `fanpage_posts` DROP COLUMN `post_type_id`');
    }
    if (await queryRunner.hasTable('fanpage_post_types')) await queryRunner.query('DROP TABLE `fanpage_post_types`');

    await queryRunner.query(
      "DELETE rp FROM role_permissions rp JOIN permissions p ON p.id = rp.permission_id WHERE p.`key` = 'fanpage_post_types.manage'",
    );
    await queryRunner.query("DELETE FROM permissions WHERE `key` = 'fanpage_post_types.manage'");
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    if (!(await queryRunner.hasTable('fanpage_post_types'))) {
      await queryRunner.query(`
        CREATE TABLE \`fanpage_post_types\` (
          \`id\` INT NOT NULL AUTO_INCREMENT,
          \`name\` VARCHAR(50) NOT NULL,
          \`color\` VARCHAR(20) NOT NULL DEFAULT '#1677ff',
          \`is_locked\` TINYINT NOT NULL DEFAULT 0,
          \`sort_order\` INT NOT NULL DEFAULT 0,
          \`created_at\` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
          \`updated_at\` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
          PRIMARY KEY (\`id\`),
          UNIQUE KEY \`UQ_fanpage_post_types_name\` (\`name\`)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
      `);
    }
    const posts = await queryRunner.getTable('fanpage_posts');
    if (posts && !posts.findColumnByName('post_type_id')) {
      await queryRunner.query('ALTER TABLE `fanpage_posts` ADD COLUMN `post_type_id` INT NULL DEFAULT NULL');
      await queryRunner.query(
        'ALTER TABLE `fanpage_posts` ADD CONSTRAINT `FK_fanpage_posts_post_type` FOREIGN KEY (`post_type_id`) REFERENCES `fanpage_post_types` (`id`) ON DELETE SET NULL',
      );
    }
    await queryRunner.query(`
      INSERT INTO permissions (\`key\`, resource, action, supports_scope, description) VALUES
      ('fanpage_post_types.manage', 'fanpage_post_types', 'manage', FALSE, 'Thêm/sửa/khoá-mở danh mục Loại bài đăng Fanpage')
      ON DUPLICATE KEY UPDATE \`key\` = \`key\`;
    `);
    for (const role of ['admin', 'assistant']) {
      await queryRunner.query(
        `
        INSERT INTO role_permissions (role_id, permission_id, scope, department_id)
        SELECT r.id, p.id, NULL, NULL
        FROM roles r, permissions p
        WHERE r.code = ? AND p.\`key\` = 'fanpage_post_types.manage'
          AND NOT EXISTS (
            SELECT 1 FROM role_permissions x
            WHERE x.role_id = r.id AND x.permission_id = p.id
              AND x.department_id IS NULL AND x.position_id IS NULL
          );
        `,
        [role],
      );
    }
  }
}
