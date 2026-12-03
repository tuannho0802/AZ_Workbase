import type { PermissionScope } from '../types/roles.types';

/**
 * Được xoá 1 Công việc định kỳ không - MIRROR ĐÚNG Backend (`PeriodicTasksService.remove()`):
 *  1. `findForMutation()` lọc Task theo phạm vi của `periodic_tasks.delete` (Task ngoài phạm vi -> 404);
 *  2. `PeriodicTaskAccessHelper.canDelete()`: Admin / scope all / department -> được; scope own -> chỉ người TẠO hoặc
 *     Phụ trách CHÍNH (Phụ trách phụ KHÔNG được).
 * Phạm vi "Phòng ban" = phòng ban mình quản lý + phòng ban của chính mình (`GET /periodic-tasks/managed-departments`).
 *
 * Trả:
 *  - `true`  -> hiện nút Xoá;
 *  - chuỗi   -> CÓ quyền xoá nhưng KHÔNG xoá được Task này: hiện nút Xoá mờ, rê chuột xem lý do (trước đây nút biến mất
 *               không rõ vì sao, dễ tưởng là lỗi phân quyền);
 *  - `false` -> không có quyền xoá Công việc định kỳ: ẩn nút.
 */
export type DeleteAccess = true | false | string;

export interface DeleteAccessInput {
    hasPermission: boolean;
    scope: PermissionScope | null;
    userId: number | null | undefined;
    isAdminRole: boolean;
    /** Phòng ban trong phạm vi "Phòng ban"; undefined = đang tải. */
    scopeDepartmentIds?: ReadonlyArray<number>;
}

export function periodicTaskDeleteAccess(
    task: { createdById?: number | null; primaryAssigneeId?: number | null; departmentId?: number | null },
    a: DeleteAccessInput,
): DeleteAccess {
    if (!a.hasPermission || a.userId == null) return false;
    if (a.isAdminRole || a.scope === 'all') return true;
    if (a.scope === 'department') {
        if (!a.scopeDepartmentIds) return 'Đang kiểm tra phạm vi phòng ban...';
        if (task.departmentId != null && a.scopeDepartmentIds.includes(task.departmentId)) return true;
        return 'Phạm vi xoá của bạn là "Phòng ban": chỉ xoá được Công việc thuộc phòng ban bạn ở / quản lý. Công việc này thuộc phòng ban khác.';
    }
    if (task.createdById === a.userId || task.primaryAssigneeId === a.userId) return true;
    return 'Phạm vi xoá của bạn là "Của mình": chỉ xoá được Công việc do bạn tạo hoặc bạn Phụ trách chính. Nhờ người tạo / Admin xoá, hoặc Admin nâng phạm vi xoá ở trang Phân quyền.';
}
