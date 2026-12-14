import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Module Tin tức thị trường: bảng `market_news_items` (RSS vn.investing.com) + `economic_calendar_events` (Forex
 * Factory) + 2 quyền:
 *  - `market_news.view` (nhị phân): MẶC ĐỊNH MỞ cho MỌI role đang có, TRỪ phòng ban Media - mỗi phòng ban có tên chứa
 *    "media" (không phân biệt hoa thường) nhận dòng override `scope='none'` (từ chối tường minh) cho mọi role trừ admin.
 *    Phòng ban Media tạo SAU migration này không tự bị chặn - Admin chỉnh ở trang Phân quyền > Override phòng ban.
 *  - `market_news.sync` (nhị phân): đồng bộ tin thủ công - mặc định CHỈ admin.
 * Idempotent (IF NOT EXISTS / ON DUPLICATE KEY / NOT EXISTS).
 */
export class CreateMarketNews1786544000000 implements MigrationInterface {
  name = 'CreateMarketNews1786544000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE IF NOT EXISTS \`market_news_items\` (
        \`id\` INT NOT NULL AUTO_INCREMENT,
        \`link_hash\` CHAR(40) NOT NULL,
        \`title\` VARCHAR(500) NOT NULL,
        \`link\` VARCHAR(1000) NOT NULL,
        \`image_url\` VARCHAR(1000) NULL DEFAULT NULL,
        \`author\` VARCHAR(120) NULL DEFAULT NULL,
        \`categories\` VARCHAR(200) NOT NULL,
        \`source\` VARCHAR(30) NOT NULL DEFAULT 'investing_vn',
        \`published_at\` DATETIME NOT NULL,
        \`fetched_at\` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
        PRIMARY KEY (\`id\`),
        UNIQUE INDEX \`UQ_market_news_link_hash\` (\`link_hash\`),
        INDEX \`IDX_market_news_published\` (\`published_at\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);
    await q.query(`
      CREATE TABLE IF NOT EXISTS \`economic_calendar_events\` (
        \`id\` INT NOT NULL AUTO_INCREMENT,
        \`event_at\` DATETIME NOT NULL,
        \`all_day\` TINYINT NOT NULL DEFAULT 0,
        \`currency\` VARCHAR(10) NOT NULL,
        \`impact\` VARCHAR(10) NOT NULL,
        \`title\` VARCHAR(255) NOT NULL,
        \`title_vi\` VARCHAR(255) NULL DEFAULT NULL,
        \`forecast\` VARCHAR(50) NULL DEFAULT NULL,
        \`previous\` VARCHAR(50) NULL DEFAULT NULL,
        \`actual\` VARCHAR(50) NULL DEFAULT NULL,
        \`source\` VARCHAR(30) NOT NULL DEFAULT 'forexfactory',
        \`fetched_at\` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
        PRIMARY KEY (\`id\`),
        INDEX \`IDX_economic_calendar_event_at\` (\`event_at\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    await q.query(`
      INSERT INTO permissions (\`key\`, resource, action, supports_scope, description) VALUES
      ('market_news.view', 'market_news', 'view', FALSE, 'Xem Tin tức thị trường, Lịch kinh tế và Biểu đồ'),
      ('market_news.sync', 'market_news', 'sync', FALSE, 'Đồng bộ tin tức / lịch kinh tế thủ công (lấy ngay từ nguồn)')
      ON DUPLICATE KEY UPDATE \`key\` = \`key\`
    `);
    // view: mọi role (toàn cục)
    await q.query(`
      INSERT INTO role_permissions (role_id, permission_id, scope)
      SELECT r.id, p.id, NULL FROM roles r, permissions p
      WHERE p.key = 'market_news.view'
        AND NOT EXISTS (SELECT 1 FROM role_permissions rp WHERE rp.role_id = r.id AND rp.permission_id = p.id
                        AND rp.department_id IS NULL AND rp.position_id IS NULL)
    `);
    // view: TỪ CHỐI tường minh ở phòng ban Media (mọi role trừ admin)
    await q.query(`
      INSERT INTO role_permissions (role_id, permission_id, scope, department_id)
      SELECT r.id, p.id, 'none', d.id FROM roles r, permissions p, departments d
      WHERE p.key = 'market_news.view' AND r.code <> 'admin' AND LOWER(d.name) LIKE '%media%'
        AND NOT EXISTS (SELECT 1 FROM role_permissions rp WHERE rp.role_id = r.id AND rp.permission_id = p.id
                        AND rp.department_id = d.id AND rp.position_id IS NULL)
    `);
    // sync: chỉ admin
    await q.query(`
      INSERT INTO role_permissions (role_id, permission_id, scope)
      SELECT r.id, p.id, NULL FROM roles r, permissions p
      WHERE r.code = 'admin' AND p.key = 'market_news.sync'
        AND NOT EXISTS (SELECT 1 FROM role_permissions rp WHERE rp.role_id = r.id AND rp.permission_id = p.id
                        AND rp.department_id IS NULL AND rp.position_id IS NULL)
    `);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DELETE rp FROM role_permissions rp JOIN permissions p ON p.id = rp.permission_id WHERE p.key IN ('market_news.view', 'market_news.sync')`);
    await q.query(`DELETE FROM permissions WHERE \`key\` IN ('market_news.view', 'market_news.sync')`);
    await q.query('DROP TABLE IF EXISTS `economic_calendar_events`');
    await q.query('DROP TABLE IF EXISTS `market_news_items`');
  }
}
