import axiosInstance from './axios-instance';
import { PeriodicTask, PeriodType } from './periodic-tasks.api';

/**
 * periodicTaskLinksApi - Phase 2 (PLAN_PERIODIC_TASKS_MODULE.md mục 6):
 * liên kết phân cấp DAG (multi-parent, skip-level) + % hoàn thành (rollup).
 * Khớp đúng 5 endpoint của `PeriodicTasksController` phần "Phase 2":
 *   POST   /periodic-tasks/:id/links               (:id = con, body.parentTaskId = cha)
 *   DELETE /periodic-tasks/:id/links/:parentTaskId  (:id = con)
 *   GET    /periodic-tasks/:id/children
 *   GET    /periodic-tasks/:id/parents
 *   GET    /periodic-tasks/:id/rollup
 *
 * Rank (`parent` "lớn kỳ hạn hơn" `child`, hoặc cùng kỳ Ngày-Ngày/Tuần-Tuần) + chống chu trình (cycle)
 * ĐỀU được BE validate lại 100% (`PeriodicTaskLinksService`) - hàm FE này
 * chỉ gọi thẳng API, KHÔNG tự validate lại.
 */
export interface TaskRollup {
  totalChildren: number;
  doneChildren: number;
  /** null khi `totalChildren = 0` (chưa có Công việc con - FE tự hiển thị
   * "chưa có việc con" thay vì "0%" gây hiểu nhầm, xem JSDoc BE). */
  percent: number | null;
}

/** Thông tin gọn của Task thuộc chuỗi nhưng không nằm trong danh sách đang hiển thị (`getLinksAmong` expand). */
export interface PeriodicTaskLinkNode {
  id: number;
  title: string;
  periodType: PeriodType;
  periodStartDate: string;
  primaryAssignee: { id: number; name: string } | null;
  primaryAssigneeDeleted?: boolean;
}

export const periodicTaskLinksApi = {
  getChildren: async (taskId: number): Promise<PeriodicTask[]> => {
    const response = await axiosInstance.get<PeriodicTask[]>(`/periodic-tasks/${taskId}/children`);
    return response.data;
  },

  getParents: async (taskId: number): Promise<PeriodicTask[]> => {
    const response = await axiosInstance.get<PeriodicTask[]>(`/periodic-tasks/${taskId}/parents`);
    return response.data;
  },

  getRollup: async (taskId: number): Promise<TaskRollup> => {
    const response = await axiosInstance.get<TaskRollup>(`/periodic-tasks/${taskId}/rollup`);
    return response.data;
  },

  /** Gán `parentTaskId` làm cha của `childId`. */
  addLink: async (
    childId: number,
    parentTaskId: number,
  ): Promise<{ id: number; childTaskId: number; parentTaskId: number }> => {
    const response = await axiosInstance.post(`/periodic-tasks/${childId}/links`, { parentTaskId });
    return response.data;
  },

  /** Gỡ liên kết cha `parentTaskId` khỏi `childId`. */
  removeLink: async (childId: number, parentTaskId: number): Promise<{ deleted: true }> => {
    const response = await axiosInstance.delete<{ deleted: true }>(
      `/periodic-tasks/${childId}/links/${parentTaskId}`,
    );
    return response.data;
  },

  /**
   * getLinksAmong - Phase 8 (PLAN mục Phase 8): lấy TOÀN BỘ cạnh cha-con mà
   * CẢ 2 đầu đều nằm trong `taskIds` (1 lần gọi CHO CẢ danh sách Task đang
   * hiển thị ở 1 view - KHÔNG gọi lặp theo từng Task, tránh N+1, mirror
   * `getChildren`/`getParents` KHÔNG phù hợp cho use case này vì chỉ tra 1
   * Task/lần). Trả rỗng ngay ở FE nếu `taskIds` rỗng - không tốn round-trip.
   */
  getLinksAmong: async (
    taskIds: number[],
    expand = false,
  ): Promise<{ edges: Array<{ parentTaskId: number; childTaskId: number }>; nodes?: PeriodicTaskLinkNode[] }> => {
    if (taskIds.length === 0) return { edges: [] };
    const response = await axiosInstance.get<{
      edges: Array<{ parentTaskId: number; childTaskId: number }>;
      nodes?: PeriodicTaskLinkNode[];
    }>('/periodic-tasks/links', {
      // `expand`: BE mở rộng ra TOÀN BỘ chuỗi (kể cả Task đang bị bộ lọc UI ẩn, vẫn lọc theo quyền xem) và trả thêm
      // `nodes` gọn của các Task ngoài `taskIds` để vẽ Tooltip chuỗi.
      params: { taskIds: taskIds.join(','), ...(expand ? { expand: 1 } : {}) },
    });
    return response.data;
  },
};