import { MigrationInterface, QueryRunner } from 'typeorm';
import {
  planUpdatedLogCompaction,
  type SiblingLogRow,
  type UpdatedLogRow,
} from '../../modules/periodic-tasks/helpers/compact-updated-logs';

/**
 * Lịch sử Công việc: GỘP log trùng + bớt phình DB (đi kèm quy tắc ghi log mới ở `periodic-tasks.service.ts`,
 * xem `helpers/audit-diff.util.ts`).
 *
 * Trước đây mỗi lần sửa Task ghi 1 dòng `updated` chứa ẢNH CHỤP ĐỦ 14 trường, cộng dòng `status_changed` /
 * `primary_assignee_changed` -> đổi trạng thái thôi cũng hiện 2 dòng giống hệt nhau. Migration này xử lý dữ liệu CŨ:
 *  - XOÁ dòng `updated` không còn gì riêng (chỉ lặp lại trạng thái / người phụ trách đã có dòng riêng cùng lúc, hoặc
 *    PATCH không đổi gì) - thông tin vẫn còn nguyên ở dòng chuyên biệt.
 *  - GHI LẠI dòng `updated` còn lại chỉ với các trường THẬT SỰ đổi (bỏ ảnh chụp các trường không đổi).
 * KHÔNG đụng dòng `status_changed` (báo cáo Hiệu suất + log giờ/phút đọc nó) và các action khác.
 * Chạy theo lô 500 dòng, idempotent (chạy lại không đổi gì). down(): không khôi phục được dữ liệu đã gộp (no-op).
 */
export class CompactPeriodicTaskUpdatedLogs1786527000000 implements MigrationInterface {
  name = 'CompactPeriodicTaskUpdatedLogs1786527000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const BATCH = 500;
    let lastId = 0;
    let deleted = 0;
    let rewritten = 0;
    for (;;) {
      const raw: { id: number; task_id: number; user_id: number; created_at: Date; old_data: unknown; new_data: unknown }[] =
        await queryRunner.query(
          "SELECT id, task_id, user_id, created_at, old_data, new_data FROM periodic_task_audit_logs WHERE action = 'updated' AND id > ? ORDER BY id LIMIT ?",
          [lastId, BATCH],
        );
      if (!raw.length) break;
      lastId = raw[raw.length - 1].id;
      const rows: UpdatedLogRow[] = raw.map((r) => ({
        id: Number(r.id),
        taskId: Number(r.task_id),
        userId: Number(r.user_id),
        createdAt: new Date(r.created_at),
        oldData: r.old_data,
        newData: r.new_data,
      }));
      const taskIds = [...new Set(rows.map((r) => r.taskId))];
      const sibRaw: { task_id: number; user_id: number; action: string; created_at: Date }[] = await queryRunner.query(
        "SELECT task_id, user_id, action, created_at FROM periodic_task_audit_logs WHERE action IN ('status_changed', 'primary_assignee_changed') AND task_id IN (?)",
        [taskIds],
      );
      const siblings: SiblingLogRow[] = sibRaw.map((s) => ({
        taskId: Number(s.task_id),
        userId: Number(s.user_id),
        action: s.action,
        createdAt: new Date(s.created_at),
      }));
      const plan = planUpdatedLogCompaction(rows, siblings);
      if (plan.deleteIds.length) {
        await queryRunner.query('DELETE FROM periodic_task_audit_logs WHERE id IN (?)', [plan.deleteIds]);
        deleted += plan.deleteIds.length;
      }
      for (const u of plan.updates) {
        await queryRunner.query('UPDATE periodic_task_audit_logs SET old_data = ?, new_data = ? WHERE id = ?', [
          JSON.stringify(u.oldData),
          JSON.stringify(u.newData),
          u.id,
        ]);
      }
      rewritten += plan.updates.length;
    }
    console.log(`[CompactPeriodicTaskUpdatedLogs] Đã xoá ${deleted} dòng "Cập nhật" trùng, gọn lại ${rewritten} dòng.`);
  }

  public async down(): Promise<void> {
    // Không khôi phục được: dòng trùng đã xoá chỉ lặp lại thông tin của dòng "Đổi trạng thái"/"Đổi người phụ trách",
    // phần ảnh chụp các trường KHÔNG đổi không mang thông tin thay đổi nào.
  }
}
