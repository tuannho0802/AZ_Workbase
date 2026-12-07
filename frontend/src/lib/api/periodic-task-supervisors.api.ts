import axiosInstance from './axios-instance';

/** Người giám sát Công việc định kỳ - BE: PeriodicTaskSupervisorsController (quyền `periodic_task_supervisors.manage`). */
export type SupervisorScope = 'all' | 'departments' | 'users';

export interface TaskSupervisor {
  userId: number;
  user: { id: number; name: string; role: string; isActive: boolean } | null;
  scope: SupervisorScope;
  departments: { id: number; name: string }[];
  watchedUsers: { id: number; name: string }[];
  isActive: boolean;
  note: string | null;
  updatedAt: string;
}

export interface UpsertTaskSupervisorPayload {
  scope: SupervisorScope;
  departmentIds?: number[];
  userIds?: number[];
  isActive?: boolean;
  note?: string | null;
}

/** Kết quả kiểm tra quyền truy cập của người được bổ nhiệm (BE `evaluateSupervisorAccess`). */
export interface SupervisorAccessCheck {
  ok: boolean;
  /** Câu cảnh báo hiển thị ở Modal - null khi đủ quyền. */
  message: string | null;
  reason: 'no_view' | 'not_all' | 'missing_departments' | null;
  missingDepartments: { id: number; name: string }[];
}

export const SUPERVISOR_SCOPE_LABELS: Record<SupervisorScope, string> = {
  all: 'Toàn bộ hệ thống',
  departments: 'Theo phòng ban',
  users: 'Theo người',
};

export const TASK_SUPERVISORS_QUERY_KEY = ['periodic-task-supervisors'] as const;

export const taskSupervisorsApi = {
  list: async () => (await axiosInstance.get<TaskSupervisor[]>('/periodic-task-supervisors')).data,
  upsert: async (userId: number, payload: UpsertTaskSupervisorPayload) =>
    (await axiosInstance.put<TaskSupervisor>(`/periodic-task-supervisors/${userId}`, payload)).data,
  /** Người này có xem được đủ Công việc trong phạm vi giám sát không (không lưu gì). */
  checkAccess: async (userId: number, payload: Pick<UpsertTaskSupervisorPayload, 'scope' | 'departmentIds' | 'userIds'>) =>
    (await axiosInstance.post<SupervisorAccessCheck>(`/periodic-task-supervisors/${userId}/check-access`, payload)).data,
  remove: async (userId: number) => (await axiosInstance.delete<{ success: true }>(`/periodic-task-supervisors/${userId}`)).data,
};
