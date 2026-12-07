import type { SupervisorScope } from '../../database/entities/periodic-task-supervisor.entity';

/**
 * Phạm vi XEM Công việc định kỳ của 1 người (khớp `PeriodicTaskAccessHelper.applyViewFilter`):
 *  - Root Admin / role Admin / scope `all` -> mọi phòng ban;
 *  - scope `department` -> phòng ban của mình + các phòng mình quản lý (`department_managers`);
 *  - scope `own` -> chỉ Task của chính mình (không phòng ban nào);  - không có quyền `periodic_tasks.view` -> không xem được.
 */
export interface SupervisorTaskAccess {
  canView: boolean;
  all: boolean;
  departmentIds: number[];
}

export interface SupervisorAccessRequest {
  scope: SupervisorScope;
  departmentIds: number[];
  /** Người được giám sát (phạm vi "theo người") + phòng ban của họ. */
  watchedUsers: { id: number; name: string; departmentId: number | null }[];
}

export interface SupervisorAccessResult {
  ok: boolean;
  /** Câu cảnh báo hiển thị ở Modal (và trả về khi lưu bị chặn). null khi ok. */
  message: string | null;
  reason: 'no_view' | 'not_all' | 'missing_departments' | null;
  missingDepartments: { id: number; name: string }[];
}

const FIX =
  'bạn hãy setup lại quyền truy cập trước khi bổ nhiệm giám sát viên.';
const quoteList = (names: string[]) => names.map((n) => `"${n}"`).join(', ');

/**
 * Người giám sát phải MỞ ĐƯỢC các Task mình được báo (bấm thông báo -> mở Task). Thiếu quyền -> cảnh báo + chặn lưu.
 * Logic thuần: `deptName` để in tên phòng ban; phòng ban không còn tồn tại thì bỏ qua (cấu hình tự rơi khỏi danh sách).
 */
export function evaluateSupervisorAccess(
  supervisorName: string,
  access: SupervisorTaskAccess,
  req: SupervisorAccessRequest,
  deptName: ReadonlyMap<number, string>,
): SupervisorAccessResult {
  const ok: SupervisorAccessResult = {
    ok: true,
    message: null,
    reason: null,
    missingDepartments: [],
  };
  const who = `Nhân viên "${supervisorName}"`;
  if (!access.canView) {
    return {
      ok: false,
      reason: 'no_view',
      missingDepartments: [],
      message: `${who} chưa có quyền xem Công việc định kỳ nên không mở được các công việc được giám sát - ${FIX}`,
    };
  }
  if (access.all) return ok;

  const canSee = new Set(access.departmentIds);
  const visibleNames = access.departmentIds
    .map((id) => deptName.get(id))
    .filter((n): n is string => !!n);

  if (req.scope === 'all') {
    return {
      ok: false,
      reason: 'not_all',
      missingDepartments: [],
      message: visibleNames.length
        ? `${who} chỉ có quyền truy cập Công việc của phòng ban ${quoteList(visibleNames)}, không phải toàn bộ hệ thống - ${FIX}`
        : `${who} chỉ có quyền truy cập Công việc của chính mình, không phải toàn bộ hệ thống - ${FIX}`,
    };
  }

  if (req.scope === 'departments') {
    const missing = req.departmentIds
      .filter((id) => !canSee.has(id) && deptName.has(id))
      .map((id) => ({ id, name: deptName.get(id)! }));
    if (!missing.length) return ok;
    return {
      ok: false,
      reason: 'missing_departments',
      missingDepartments: missing,
      message: `${who} không có quyền truy cập phòng ban ${quoteList(missing.map((d) => d.name))}, ${FIX}`,
    };
  }

  // Theo người: phải xem được phòng ban của từng người được giám sát (Task của họ nằm trong phòng ban đó).
  const byDept = new Map<number, string[]>();
  const noDept: string[] = [];
  for (const u of req.watchedUsers) {
    if (u.departmentId == null) noDept.push(u.name);
    else if (!canSee.has(u.departmentId))
      byDept.set(u.departmentId, [
        ...(byDept.get(u.departmentId) ?? []),
        u.name,
      ]);
  }
  const missing = [...byDept.keys()]
    .filter((id) => deptName.has(id))
    .map((id) => ({ id, name: deptName.get(id)! }));
  if (!missing.length && !noDept.length) return ok;
  const parts = [
    ...missing.map((d) => `"${d.name}" (của ${byDept.get(d.id)!.join(', ')})`),
    ...(noDept.length
      ? [`của ${noDept.join(', ')} (chưa thuộc phòng ban nào)`]
      : []),
  ];
  return {
    ok: false,
    reason: 'missing_departments',
    missingDepartments: missing,
    message: `${who} không có quyền truy cập phòng ban ${parts.join('; ')}, ${FIX}`,
  };
}
