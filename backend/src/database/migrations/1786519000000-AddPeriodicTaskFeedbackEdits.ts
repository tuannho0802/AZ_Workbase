import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * SỬA feedback + LỊCH SỬ SỬA:
 *  1. `periodic_task_feedbacks` thêm `edited_at` (lần sửa gần nhất) + `edit_count`.
 *  2. Bảng `periodic_task_feedback_edits`: mỗi lần sửa 1 dòng (nội dung cũ -> mới, người sửa, thời điểm).
 *  3. Permission mới `periodic_tasks.feedback_history_view` - xem lịch sử sửa feedback.
 *     Mặc định cấp cho role admin + manager (Toàn cục); Root Admin chỉnh thêm ở trang Phân quyền.
 * Quyền SỬA không cần permission: CHỈ chính người gửi được sửa feedback của mình (kể cả Admin) - kiểm ở service.
 * Idempotent.
 */
export class AddPeriodicTaskFeedbackEdits1786519000000 implements MigrationInterface {
  name = 'AddPeriodicTaskFeedbackEdits1786519000000';

  private static readonly PERMISSION = 'periodic_tasks.feedback_history_view';

  private async hasColumn(q: QueryRunner, col: string): Promise<boolean> {
    const rows = (await q.query(
      `SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'periodic_task_feedbacks' AND COLUMN_NAME = ?`,
      [col],
    )) as unknown[];
    return rows.length > 0;
  }

  public async up(q: QueryRunner): Promise<void> {
    if (!(await this.hasColumn(q, 'edited_at'))) {
      await q.query(
        `ALTER TABLE periodic_task_feedbacks ADD edited_at DATETIME NULL COMMENT 'Lần sửa gần nhất (NULL = chưa sửa)'`,
      );
    }
    if (!(await this.hasColumn(q, 'edit_count'))) {
      await q.query(
        `ALTER TABLE periodic_task_feedbacks ADD edit_count INT NOT NULL DEFAULT 0 COMMENT 'Số lần sửa'`,
      );
    }

    await q.query(`
      CREATE TABLE IF NOT EXISTS periodic_task_feedback_edits (
        id INT PRIMARY KEY AUTO_INCREMENT,
        feedback_id INT NOT NULL,
        task_id INT NOT NULL,
        old_content TEXT NOT NULL,
        new_content TEXT NOT NULL,
        edited_by_id INT NULL,
        edited_by_name VARCHAR(255) NOT NULL,
        edited_at DATETIME NOT NULL,
        INDEX idx_ptfe_feedback_edited (feedback_id, edited_at),
        INDEX idx_ptfe_task (task_id),
        CONSTRAINT fk_ptfe_feedback FOREIGN KEY (feedback_id) REFERENCES periodic_task_feedbacks(id) ON DELETE CASCADE,
        CONSTRAINT fk_ptfe_task FOREIGN KEY (task_id) REFERENCES periodic_tasks(id) ON DELETE CASCADE,
        CONSTRAINT fk_ptfe_user FOREIGN KEY (edited_by_id) REFERENCES users(id) ON DELETE SET NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    await q.query(
      `INSERT INTO permissions (\`key\`, resource, action, supports_scope, description) VALUES
       (?, 'periodic_tasks', 'feedback_history_view', FALSE,
        'Xem lịch sử SỬA feedback của Công việc định kỳ (nội dung trước/sau, ai sửa, lúc nào)')
       ON DUPLICATE KEY UPDATE \`key\` = \`key\``,
      [AddPeriodicTaskFeedbackEdits1786519000000.PERMISSION],
    );
    await q.query(
      `INSERT INTO role_permissions (role_id, permission_id, scope, department_id)
       SELECT r.id, p.id, NULL, NULL
         FROM roles r, permissions p
        WHERE r.code IN ('admin', 'manager') AND p.\`key\` = ?
          AND NOT EXISTS (
            SELECT 1 FROM role_permissions x
             WHERE x.role_id = r.id AND x.permission_id = p.id
               AND x.department_id IS NULL AND x.position_id IS NULL
          )`,
      [AddPeriodicTaskFeedbackEdits1786519000000.PERMISSION],
    );
  }

  public async down(q: QueryRunner): Promise<void> {
    const key = AddPeriodicTaskFeedbackEdits1786519000000.PERMISSION;
    await q.query(
      `DELETE rp FROM role_permissions rp JOIN permissions p ON p.id = rp.permission_id WHERE p.\`key\` = ?`,
      [key],
    );
    await q.query(`DELETE FROM permissions WHERE \`key\` = ?`, [key]);
    await q.query('DROP TABLE IF EXISTS periodic_task_feedback_edits');
    if (await this.hasColumn(q, 'edit_count'))
      await q.query(
        'ALTER TABLE periodic_task_feedbacks DROP COLUMN edit_count',
      );
    if (await this.hasColumn(q, 'edited_at'))
      await q.query(
        'ALTER TABLE periodic_task_feedbacks DROP COLUMN edited_at',
      );
  }
}
