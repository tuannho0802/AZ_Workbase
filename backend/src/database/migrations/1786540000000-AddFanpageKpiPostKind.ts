import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Báo cáo KPI Fanpage - bot v1.1.1 quét thêm BÀI VIẾT (Post). Phân biệt với clip:
 *  - `fanpage_kpi_clips.kind` ('clip' mặc định | 'post');
 *  - `fanpage_kpi_daily.post_count` (số bài viết; `clip_count` chỉ còn đếm clip).
 * Dữ liệu cũ: bot v1.1.1 (chưa gửi `kind`) đã ghi bài viết như clip, link /posts/<id> hoặc permalink.php -> gắn lại
 * kind = 'post' rồi tính lại clip_count / post_count / total_views của các ngày bị ảnh hưởng. Idempotent.
 */
export class AddFanpageKpiPostKind1786540000000 implements MigrationInterface {
  name = 'AddFanpageKpiPostKind1786540000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    if (!(await queryRunner.hasTable('fanpage_kpi_clips')) || !(await queryRunner.hasTable('fanpage_kpi_daily'))) return;
    if (!(await queryRunner.hasColumn('fanpage_kpi_clips', 'kind')))
      await queryRunner.query("ALTER TABLE `fanpage_kpi_clips` ADD `kind` VARCHAR(10) NOT NULL DEFAULT 'clip'");
    if (!(await queryRunner.hasColumn('fanpage_kpi_daily', 'post_count')))
      await queryRunner.query('ALTER TABLE `fanpage_kpi_daily` ADD `post_count` INT UNSIGNED NOT NULL DEFAULT 0');

    // Gắn lại bài viết bot v1.1.1 đã ghi như clip (link không phải reel/video).
    await queryRunner.query(
      "UPDATE `fanpage_kpi_clips` SET `kind` = 'post' WHERE `kind` = 'clip' AND (`url` LIKE '%/posts/%' OR `url` LIKE '%permalink.php%')",
    );
    // Tính lại số đếm / tổng view của các ngày có bài viết (chỉ ngày bị ảnh hưởng).
    await queryRunner.query(
      "UPDATE `fanpage_kpi_daily` d SET " +
        "d.`clip_count` = (SELECT COUNT(*) FROM `fanpage_kpi_clips` c WHERE c.`daily_id` = d.`id` AND c.`kind` = 'clip'), " +
        "d.`post_count` = (SELECT COUNT(*) FROM `fanpage_kpi_clips` c WHERE c.`daily_id` = d.`id` AND c.`kind` = 'post'), " +
        "d.`total_views` = (SELECT COALESCE(SUM(c.`views`), 0) FROM `fanpage_kpi_clips` c WHERE c.`daily_id` = d.`id` AND c.`kind` = 'clip') " +
        "WHERE d.`id` IN (SELECT DISTINCT `daily_id` FROM `fanpage_kpi_clips` WHERE `kind` = 'post')",
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Trả bài viết về clip để clip_count đúng như trước khi có cột (rồi mới bỏ cột).
    if (await queryRunner.hasColumn('fanpage_kpi_daily', 'post_count'))
      await queryRunner.query('UPDATE `fanpage_kpi_daily` SET `clip_count` = `clip_count` + `post_count`, `post_count` = 0');
    if (await queryRunner.hasColumn('fanpage_kpi_daily', 'post_count'))
      await queryRunner.query('ALTER TABLE `fanpage_kpi_daily` DROP COLUMN `post_count`');
    if (await queryRunner.hasColumn('fanpage_kpi_clips', 'kind'))
      await queryRunner.query('ALTER TABLE `fanpage_kpi_clips` DROP COLUMN `kind`');
  }
}
