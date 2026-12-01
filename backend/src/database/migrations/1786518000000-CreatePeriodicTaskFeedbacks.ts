import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Bảng FEEDBACK của Công việc định kỳ (`periodic_task_feedbacks`) - nhận xét của Manager/Mentor
 * (thường khi Task ở "Xem xét"). Bảng Task hiện N feedback gần nhất; Modal Feedback hiện toàn bộ + timeline.
 *
 * - `user_id` SET NULL khi tài khoản bị xoá cứng; `user_name` chụp tên lúc gửi để timeline vẫn đúng.
 * - Xoá Task (cứng) -> xoá feedback theo (CASCADE). Xoá mềm Task không ảnh hưởng.
 * - Quyền: dùng chung `periodic_tasks.view` + phạm vi xem Task (không thêm permission mới).
 */
export class CreatePeriodicTaskFeedbacks1786518000000 implements MigrationInterface {
  name = 'CreatePeriodicTaskFeedbacks1786518000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS periodic_task_feedbacks (
        id INT PRIMARY KEY AUTO_INCREMENT,
        task_id INT NOT NULL,
        user_id INT NULL,
        user_name VARCHAR(255) NOT NULL,
        content TEXT NOT NULL,
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        INDEX idx_ptf_task_created (task_id, created_at),
        INDEX idx_ptf_user (user_id),
        CONSTRAINT fk_ptf_task FOREIGN KEY (task_id) REFERENCES periodic_tasks(id) ON DELETE CASCADE,
        CONSTRAINT fk_ptf_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE IF EXISTS periodic_task_feedbacks');
  }
}
