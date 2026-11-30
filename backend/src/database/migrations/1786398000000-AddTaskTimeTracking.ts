import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Theo dõi giờ/phút cho Công việc định kỳ:
 *  1. `periodic_tasks.period_end_time` (TIME NULL) - giờ Deadline trong ngày `period_end_date`. NULL = chưa đặt
 *     (BE tự coi là 23:59). Backfill các Task cũ về 23:59:00 để hiển thị đồng nhất.
 *  2. `periodic_task_statuses.is_time_tracked` (TINYINT(1) DEFAULT 0) - bật thì mỗi lần Task CHUYỂN SANG trạng thái
 *     này sẽ được ghi 1 dòng log (ngày + giờ + phút + người đổi).
 *  3. Bảng `periodic_task_status_logs` - nhật ký chuyển trạng thái của các status có `is_time_tracked = 1`.
 * Chỉ CỘNG THÊM (cột nullable/có default + bảng mới) -> code cũ vẫn chạy. MySQL không có `ADD COLUMN IF NOT EXISTS`
 * -> kiểm tra bằng getTable()/findColumnByName() (mẫu AddProductLinkToPeriodicTasks).
 */
export class AddTaskTimeTracking1786398000000 implements MigrationInterface {
  name = 'AddTaskTimeTracking1786398000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const tasks = await queryRunner.getTable('periodic_tasks');
    if (!tasks?.findColumnByName('period_end_time')) {
      await queryRunner.query(
        "ALTER TABLE `periodic_tasks` ADD COLUMN `period_end_time` TIME NULL COMMENT 'Giờ Deadline trong ngày period_end_date; NULL = 23:59' AFTER `period_end_date`",
      );
      await queryRunner.query("UPDATE `periodic_tasks` SET `period_end_time` = '23:59:00' WHERE `period_end_time` IS NULL");
    }

    const statuses = await queryRunner.getTable('periodic_task_statuses');
    if (!statuses?.findColumnByName('is_time_tracked')) {
      await queryRunner.query(
        "ALTER TABLE `periodic_task_statuses` ADD COLUMN `is_time_tracked` TINYINT(1) NOT NULL DEFAULT 0 COMMENT 'Bật = ghi log giờ/phút mỗi lần Task chuyển SANG trạng thái này' AFTER `is_excluded_from_rollup`",
      );
    }

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS periodic_task_status_logs (
        id INT PRIMARY KEY AUTO_INCREMENT,
        task_id INT NOT NULL,
        from_status_id INT NULL,
        to_status_id INT NOT NULL,
        changed_by_id INT NULL,
        changed_at DATETIME NOT NULL,
        INDEX idx_ptsl_task_changed (task_id, changed_at),
        INDEX idx_ptsl_to_status (to_status_id),
        CONSTRAINT fk_ptsl_task FOREIGN KEY (task_id) REFERENCES periodic_tasks(id) ON DELETE CASCADE,
        CONSTRAINT fk_ptsl_from_status FOREIGN KEY (from_status_id) REFERENCES periodic_task_statuses(id) ON DELETE SET NULL,
        CONSTRAINT fk_ptsl_to_status FOREIGN KEY (to_status_id) REFERENCES periodic_task_statuses(id) ON DELETE CASCADE,
        CONSTRAINT fk_ptsl_user FOREIGN KEY (changed_by_id) REFERENCES users(id) ON DELETE SET NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE IF EXISTS periodic_task_status_logs');
    const statuses = await queryRunner.getTable('periodic_task_statuses');
    if (statuses?.findColumnByName('is_time_tracked')) {
      await queryRunner.query('ALTER TABLE `periodic_task_statuses` DROP COLUMN `is_time_tracked`');
    }
    const tasks = await queryRunner.getTable('periodic_tasks');
    if (tasks?.findColumnByName('period_end_time')) {
      await queryRunner.query('ALTER TABLE `periodic_tasks` DROP COLUMN `period_end_time`');
    }
  }
}
