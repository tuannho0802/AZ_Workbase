import type { PeriodicTask } from '../../../database/entities/periodic-task.entity';

/**
 * Các cột của `periodic_tasks` mà luồng SỬA (update/lock/unlock/đánh dấu quá hạn) được phép ghi.
 *
 * ⚠️ VÌ SAO KHÔNG `save(task)` CẢ ENTITY: `Repository.save()` nạp lại bản ghi trong DB rồi ghi MỌI cột có giá trị
 * khác bản trong bộ nhớ. Entity đọc từ đầu request mang giá trị CŨ của các cột request này không hề sửa -> nếu giữa
 * lúc đọc và lúc lưu có request khác (kéo Kanban đổi trạng thái, khoá Task, cron tự đánh dấu quá hạn, sửa tiêu đề ở tab
 * khác...) đã đổi cột đó, `save()` sẽ GHI ĐÈ NGƯỢC về giá trị cũ (lost update). Chỉ gửi đúng cột request này đổi.
 */
export const TASK_WRITABLE_FIELDS = [
  'title',
  'description',
  'periodType',
  'periodStartDate',
  'periodEndDate',
  'periodEndTime',
  'statusId',
  'completedAt',
  'primaryAssigneeId',
  'departmentId',
  'note',
  'productLink',
  'color',
  'isLocked',
  'lockedById',
  'lockedAt',
  'lockNote',
  'overdueMarkedAt',
  'overdueMarkedById',
] as const satisfies ReadonlyArray<keyof PeriodicTask>;

export type TaskWritableField = (typeof TASK_WRITABLE_FIELDS)[number];
export type TaskFieldSnapshot = Partial<Pick<PeriodicTask, TaskWritableField>>;

/** Chụp giá trị các cột ghi được TRƯỚC khi mutate entity. */
export function snapshotTaskFields(task: PeriodicTask): TaskFieldSnapshot {
  const snap: TaskFieldSnapshot = {};
  for (const key of TASK_WRITABLE_FIELDS) {
    (snap as Record<string, unknown>)[key] = task[key];
  }
  return snap;
}

const sameValue = (a: unknown, b: unknown): boolean => {
  if (a instanceof Date && b instanceof Date)
    return a.getTime() === b.getTime();
  return a === b;
};

/**
 * Bản vá TỐI THIỂU (`{ id, ...cột đã đổi }`) để truyền cho `save()`: TypeORM bỏ qua thuộc tính `undefined` nên chỉ
 * UPDATE đúng các cột có trong object. Cột FK đổi -> kèm relation rút gọn `{ id }` cho khớp (TypeORM ưu tiên relation
 * nếu có - xem bug Kanban 2026-09-15); cột FK không đổi -> KHÔNG gửi relation (tránh ghi lại FK cũ).
 */
export function buildTaskPatch(
  task: PeriodicTask,
  before: TaskFieldSnapshot,
  extra: Partial<PeriodicTask> = {},
): Partial<PeriodicTask> & { id: number } {
  const patch: Partial<PeriodicTask> & { id: number } = { id: task.id };
  for (const key of TASK_WRITABLE_FIELDS) {
    if (!sameValue(task[key], before[key])) {
      (patch as Record<string, unknown>)[key] = task[key];
    }
  }
  if ('statusId' in patch)
    patch.status = { id: patch.statusId } as PeriodicTask['status'];
  if ('primaryAssigneeId' in patch)
    patch.primaryAssignee = {
      id: patch.primaryAssigneeId,
    } as PeriodicTask['primaryAssignee'];
  if ('departmentId' in patch) {
    patch.department =
      patch.departmentId != null
        ? ({ id: patch.departmentId } as PeriodicTask['department'])
        : null;
  }
  return Object.assign(patch, extra);
}
