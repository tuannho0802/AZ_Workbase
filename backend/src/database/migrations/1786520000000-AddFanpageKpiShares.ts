import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Báo cáo KPI Fanpage - bot đọc đủ 3 thành phần tương tác của 1 reel: cảm xúc (`likes`), bình luận, CHIA SẺ.
 *   - `fanpage_kpi_clips.shares` (NULL = chưa quét được số chia sẻ -> web báo "thiếu số liệu", có nút Quét bù).
 *   - `fanpage_kpi_daily.total_shares`.
 *   - `fanpage_posts.likes/comments/shares`: cột cũ (C4) vẫn còn trong DB, dùng lại cho số bot quét; thiếu thì tạo.
 * Idempotent. down() chỉ bỏ 2 cột mới của bảng KPI (cột bài đăng thuộc migration CreateFanpageMetrics).
 */
export class AddFanpageKpiShares1786520000000 implements MigrationInterface {
  name = 'AddFanpageKpiShares1786520000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const clips = await queryRunner.getTable('fanpage_kpi_clips');
    if (clips && !clips.findColumnByName('shares')) {
      await queryRunner.query(
        'ALTER TABLE `fanpage_kpi_clips` ADD COLUMN `shares` INT UNSIGNED NULL DEFAULT NULL AFTER `comments`',
      );
    }
    const daily = await queryRunner.getTable('fanpage_kpi_daily');
    if (daily && !daily.findColumnByName('total_shares')) {
      await queryRunner.query(
        'ALTER TABLE `fanpage_kpi_daily` ADD COLUMN `total_shares` INT UNSIGNED NOT NULL DEFAULT 0 AFTER `total_comments`',
      );
    }
    const posts = await queryRunner.getTable('fanpage_posts');
    if (posts) {
      for (const col of ['likes', 'comments', 'shares']) {
        if (!posts.findColumnByName(col)) {
          await queryRunner.query(
            `ALTER TABLE \`fanpage_posts\` ADD COLUMN \`${col}\` INT UNSIGNED NULL DEFAULT NULL`,
          );
        }
      }
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    const clips = await queryRunner.getTable('fanpage_kpi_clips');
    if (clips?.findColumnByName('shares'))
      await queryRunner.query(
        'ALTER TABLE `fanpage_kpi_clips` DROP COLUMN `shares`',
      );
    const daily = await queryRunner.getTable('fanpage_kpi_daily');
    if (daily?.findColumnByName('total_shares'))
      await queryRunner.query(
        'ALTER TABLE `fanpage_kpi_daily` DROP COLUMN `total_shares`',
      );
  }
}
