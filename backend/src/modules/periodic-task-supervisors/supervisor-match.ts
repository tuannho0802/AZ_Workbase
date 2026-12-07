import type { SupervisorScope } from '../../database/entities/periodic-task-supervisor.entity';

/** Cấu hình người giám sát đang BẬT (đã chuẩn hoá). */
export interface ActiveSupervisor {
  userId: number;
  scope: SupervisorScope;
  departmentIds: number[];
  watchedUserIds: number[];
}

/** Dữ kiện của 1 Task cần để so phạm vi giám sát. */
export interface TaskFacts {
  /** Phòng ban HIỆN TẠI + phòng ban CŨ nếu vừa chuyển phòng trong chính thay đổi này (người giám sát phòng cũ cũng biết). */
  departmentIds: number[];
  /**
   * Người liên quan để khớp phạm vi "theo người": phụ trách chính + phụ (cả hiện tại lẫn vừa bị thay/gỡ trong chính
   * thay đổi này) + NGƯỜI TẠO Task.
   */
  assigneeIds: number[];
}

/** Có ai cần dữ kiện Task (phạm vi phòng ban / người) không - không có thì khỏi query Task. */
export const needsTaskFacts = (supervisors: ActiveSupervisor[]) => supervisors.some((s) => s.scope !== 'all');

/**
 * Người giám sát khớp 1 Task (logic thuần):
 *  - 'all': mọi Task;  - 'departments': Task thuộc (hoặc vừa rời) 1 trong các phòng ban;
 *  - 'users': Task mà 1 trong những người được chọn là phụ trách chính / phụ HOẶC người tạo.
 */
export function matchSupervisors(supervisors: ActiveSupervisor[], task: TaskFacts | null): number[] {
  const out: number[] = [];
  for (const s of supervisors) {
    const hit =
      s.scope === 'all' ||
      (s.scope === 'departments' && !!task && task.departmentIds.some((id) => s.departmentIds.includes(id))) ||
      (s.scope === 'users' && !!task && task.assigneeIds.some((id) => s.watchedUserIds.includes(id)));
    if (hit && !out.includes(s.userId)) out.push(s.userId);
  }
  return out;
}

const idList = (v: unknown): number[] =>
  Array.isArray(v) ? [...new Set(v.filter((x): x is number => Number.isInteger(x) && x > 0))] : [];

/** Chuẩn hoá 1 dòng DB (JSON có thể là chuỗi trên MariaDB). */
export function toActiveSupervisor(row: { userId: number; scope: string; departmentIds: unknown; watchedUserIds: unknown }): ActiveSupervisor | null {
  const parse = (v: unknown) => {
    if (typeof v !== 'string') return v;
    try {
      return JSON.parse(v) as unknown;
    } catch {
      return null;
    }
  };
  const scope = (['all', 'departments', 'users'] as const).find((x) => x === row.scope);
  if (!scope) return null;
  return { userId: row.userId, scope, departmentIds: idList(parse(row.departmentIds)), watchedUserIds: idList(parse(row.watchedUserIds)) };
}
