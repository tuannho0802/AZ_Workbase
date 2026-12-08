import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Báo cáo KPI Fanpage: bảng `fanpage_kpi_page_states` - đánh dấu theo từng Page để bot KHÔNG kéo bù vô nghĩa:
 *  - `no_reels_at`: bot thấy Page (chưa có số liệu nào) CHƯA có reel / video nào -> Page mới tạo, bỏ qua kéo bù và lượt sáng,
 *    lượt tối kiểm tra lại; có reel là tự xoá dấu.
 *  - `first_reel_date`: ngày KPI của reel đầu tiên Page đăng (bot đã cuộn hết danh sách) -> các ngày TRƯỚC ngày này không thể có
 *    số liệu, không tính là "thiếu" và không kéo bù.
 * Chỉ tạo bảng mới, idempotent.
 */
export class CreateFanpageKpiPageStates1786534000000 implements MigrationInterface {
  name = 'CreateFanpageKpiPageStates1786534000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    if (await queryRunner.hasTable('fanpage_kpi_page_states')) return;
    await queryRunner.query(`
      CREATE TABLE \`fanpage_kpi_page_states\` (
        \`fanpage_id\` INT NOT NULL,
        \`no_reels_at\` DATETIME(6) NULL DEFAULT NULL,
        \`first_reel_date\` DATE NULL DEFAULT NULL,
        \`checked_at\` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
        \`created_at\` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
        \`updated_at\` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
        PRIMARY KEY (\`fanpage_id\`),
        CONSTRAINT \`FK_fanpage_kpi_page_states_fanpage\` FOREIGN KEY (\`fanpage_id\`) REFERENCES \`fanpages\` (\`id\`) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE IF EXISTS `fanpage_kpi_page_states`');
  }
}
