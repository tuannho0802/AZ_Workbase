import { PeriodicTask } from '../../../database/entities/periodic-task.entity';
import { User } from '../../../database/entities/user.entity';

/**
 * Gắn cờ `primaryAssigneeDeleted` + đảm bảo `primaryAssignee.name` luôn có cho Task mà người phụ trách chính đã bị xoá:
 * - Xoá MỀM: JOIN `.withDeleted()` vẫn trả User kèm `deletedAt` -> chỉ cần bật cờ và bỏ `deletedAt` khỏi JSON.
 * - Xoá CỨNG: không còn dòng User -> dựng `primaryAssignee` từ `primaryAssigneeNameSnapshot` (chụp lúc xoá cứng).
 * Không đụng tới Task mà người phụ trách còn hoạt động. Mutate tại chỗ và trả lại chính input.
 */
export function markDeletedAssignees<T extends Pick<PeriodicTask, 'primaryAssigneeId' | 'primaryAssignee' | 'primaryAssigneeNameSnapshot'> & { primaryAssigneeDeleted?: boolean }>(
  tasks: T | T[] | null | undefined,
): void {
  if (!tasks) return;
  for (const t of Array.isArray(tasks) ? tasks : [tasks]) {
    const u = t.primaryAssignee as unknown as Partial<User> | null | undefined;
    if (u) {
      if (u.deletedAt != null) {
        t.primaryAssigneeDeleted = true;
        delete u.deletedAt; // FE chỉ cần cờ, không lộ thời điểm xoá tài khoản
      }
    } else {
      // Không còn dòng User (xoá cứng) -> dùng tên đã chụp; thiếu snapshot (dữ liệu cũ) thì hiện `#id` như trước.
      t.primaryAssigneeDeleted = true;
      t.primaryAssignee = { id: t.primaryAssigneeId, name: t.primaryAssigneeNameSnapshot ?? `#${t.primaryAssigneeId}` } as User;
    }
  }
}
