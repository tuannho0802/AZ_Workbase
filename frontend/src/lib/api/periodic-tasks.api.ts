import axiosInstance from './axios-instance';
import { PaginatedResponse, Customer } from '../types/customer.types';

/** Khớp đúng `PeriodType` enum ở BE (`common/enums/period-type.enum.ts`). */
export type PeriodType = 'daily' | 'weekly' | 'monthly' | 'yearly';

export const PERIOD_TYPE_LABELS: Record<PeriodType, string> = {
  daily: 'Ngày',
  weekly: 'Tuần',
  monthly: 'Tháng',
  yearly: 'Năm',
};

/** Mirror ĐÚNG `PERIOD_RANK` ở BE (`common/enums/period-type.enum.ts`) - dùng
 * để FE lọc TRƯỚC danh sách gợi ý cha/con hợp lệ ở `TaskLinksModal` (Phase 2).
 * KHÔNG phải lớp bảo vệ duy nhất - BE luôn validate lại 100% ở
 * `PeriodicTaskLinksService.addLink()`. */
export const PERIOD_RANK: Record<PeriodType, number> = { daily: 1, weekly: 2, monthly: 3, yearly: 4 };

/** Mirror ĐÚNG `SAME_PERIOD_LINKABLE` ở BE - các loại kỳ được liên kết NGANG
 * HÀNG (cha & con cùng loại kỳ): hiện chỉ Ngày-Ngày và Tuần-Tuần. */
export const SAME_PERIOD_LINKABLE: readonly PeriodType[] = ['daily', 'weekly'];

/** Mirror ĐÚNG `canLinkAsParent()` ở BE: cha lớn kỳ hơn con, HOẶC cùng loại
 * kỳ nằm trong `SAME_PERIOD_LINKABLE`. Chỉ để lọc gợi ý ở FE - BE vẫn validate
 * lại 100%. */
export function canLinkAsParent(parentType: PeriodType, childType: PeriodType): boolean {
  if (PERIOD_RANK[parentType] > PERIOD_RANK[childType]) return true;
  return parentType === childType && SAME_PERIOD_LINKABLE.includes(parentType);
}

interface RefUser {
  id: number;
  name: string;
  email?: string;
}

interface RefDepartment {
  id: number;
  name: string;
  color?: string;
}

/**
 * PeriodicTask - "Công việc định kỳ", khớp response thật của
 * `PeriodicTasksController` (BE trả nguyên object entity kèm relations
 * `status`/`primaryAssignee`/`department`/`createdBy`/`updatedBy` qua
 * `leftJoinAndSelect`, KHÔNG có DTO response riêng ở Phase 1).
 */
export interface PeriodicTask {
  id: number;
  title: string;
  description: string | null;
  periodType: PeriodType;
  periodStartDate: string;
  periodEndDate: string;
  /** 'HH:mm:ss' - giờ Deadline trong ngày periodEndDate (mặc định 23:59:00). */
  periodEndTime?: string | null;
  /** Chỉ có ở API danh sách. */
  timeLogSummary?: TimeLogSummary | null;
  statusId: number;
  status: {
    id: number;
    code: string;
    name: string;
    color: string;
    isDoneState: boolean;
    /** Tình trạng hiển thị kèm trạng thái (Admin cấu hình). null = tự động theo deadline. */
    stateLabel?: string | null;
    /** Màu Tag tình trạng (hex). null = dùng `color`. */
    stateColor?: string | null;
    /** Bật = quá Deadline thì tính là hết hạn (Quá deadline/Quá hạn N ngày, đè lên `stateLabel`). */
    isOverdueTracked?: boolean;
  };
  primaryAssigneeId: number;
  primaryAssignee: RefUser;
  /** BE gắn khi người phụ trách chính đã bị xoá (mềm/cứng) - FE hiện Tag "Đã xoá". */
  primaryAssigneeDeleted?: boolean;
  departmentId: number | null;
  department: RefDepartment | null;
  createdById: number;
  createdBy: RefUser;
  updatedById: number | null;
  updatedBy: RefUser | null;
  completedAt: string | null;
  note: string | null;
  /** Link sản phẩm (http/https) - không bắt buộc; hiện ở cột "Link sản phẩm" của Xem theo Ngày. */
  productLink: string | null;
  /** Màu Task (hex, vd '#FF5733') - CHỈ dùng hiển thị UI (Card/Kanban/
   * Calendar...), không mang ý nghĩa nghiệp vụ. `null` nếu chưa set lúc tạo. */
  color: string | null;
  createdAt: string;
  updatedAt: string;
  /**
   * Phase 5 (PLAN mục 2.9) - cột thật trên entity (KHÔNG phải field đính
   * thêm như `linkedCustomers`/`secondaryAssignees`) nên LUÔN có mặt trên cả
   * `GET /` và `GET /:id`. `lockedById` KHÔNG kèm object quan hệ
   * (`PeriodicTasksService.findAll()/findOne()` không `leftJoinAndSelect`
   * `lockedBy` - BE cố tình để nhẹ query, xem JSDoc `periodic-tasks.service.ts`
   * gốc) - FE tự tra tên qua `useUsersList()` (đã có sẵn ở mọi nơi cần hiển
   * thị, mirror cách `primaryAssigneeId` KHÔNG cần tra riêng vì có sẵn object
   * `primaryAssignee`, nhưng `lockedBy` thì phải tự tra).
   */
  isLocked: boolean;
  lockedById: number | null;
  lockedAt: string | null;
  lockNote: string | null;
  /** Đánh dấu "Quá hạn" thủ công (ISO). `null` = không đánh dấu. Chỉ có hiệu lực khi Task đã qua
   * `periodEndDate` và chưa in_review/done - xem `lib/utils/periodicTaskOverdue.ts`. */
  overdueMarkedAt: string | null;
  overdueMarkedById: number | null;
  /**
   * Phase 3 (PLAN mục 2.4): CHỈ có mặt trên response của `GET /:id`
   * (`getOne()`) - `GET /` (`getAll()`) KHÔNG đính field này (BE chỉ gọi
   * `attachLinkedCustomers()` ở `findOne()`, xem controller).
   * - `undefined` (key không tồn tại trong object gốc) → người xem KHÔNG có
   *   quyền `customers.view`, KHÔNG phải "chưa gắn Customer nào" - FE phải
   *   phân biệt `undefined` (ẩn hẳn UI phần Customer) với mảng rỗng `[]`
   *   (có quyền, chỉ là chưa gắn/không còn cái nào trong phạm vi xem).
   */
  linkedCustomers?: Customer[];
  /**
   * Phase 4 (PLAN mục 2.5): danh sách "Phụ trách phụ" - CHỈ có mặt trên
   * response của `GET /:id` (mirror `linkedCustomers`, BE chỉ gọi
   * `attachSecondaryAssignees()` ở `findOne()`), KHÔNG có trên `GET /`
   * (danh sách). KHÁC `linkedCustomers` ở chỗ KHÔNG ẩn theo quyền - luôn là
   * mảng (kể cả rỗng `[]`) khi Task đã tải xong, không có case `undefined`
   * do thiếu quyền (đây là thông tin phân công nội bộ, không phải Customer).
   */
  /** Có mặt trên CẢ `GET /:id` (đủ User) lẫn `GET /` (danh sách - chỉ `{id,name}`, do BE đính bằng 1 query gom nhóm). */
  secondaryAssignees?: RefUser[];
  /** Chỉ có ở API danh sách: tổng số feedback của Task. */
  feedbackCount?: number;
  /** Chỉ có ở API danh sách: tối đa 5 feedback MỚI NHẤT (cột FEEDBACK hiện N cái đầu theo bộ lọc). */
  latestFeedbacks?: PeriodicTaskFeedback[];
  /**
   * Số Khách hàng liên quan (đã lọc theo phạm vi `customers.view` của người
   * xem) - CHỈ có mặt trên response của `GET /` (danh sách), do BE đính bằng
   * 1 query gom nhóm cho cả trang (`attachCustomerCountToList()`, mirror
   * cách đính `secondaryAssignees` ở trên). `GET /:id` KHÔNG có field này
   * (đã có sẵn `linkedCustomers` đầy đủ, không cần đếm riêng).
   * - `undefined` (key không tồn tại) → người xem KHÔNG có quyền
   *   `customers.view`, mirror `linkedCustomers` - ẩn hẳn nút "Khách hàng
   *   liên quan" thay vì hiện "(0)" gây hiểu nhầm.
   * - `0` → CÓ quyền, chỉ là Task này chưa gắn Khách hàng nào.
   */
  customerCount?: number;
  /**
   * Phase 6 (PLAN mục 6): checklist con kiểu Trello - CHỈ có mặt trên response
   * của `GET /:id` (mirror `secondaryAssignees`, BE chỉ gọi
   * `attachChecklistItems()` ở `findOne()`), KHÔNG có trên `GET /` (danh
   * sách). KHÔNG ẩn theo quyền (giống `secondaryAssignees`) - luôn là mảng
   * (kể cả rỗng `[]`) khi Task đã tải xong.
   */
  /** @deprecated `GET /:id` KHÔNG còn đính field này - dùng `useTaskChecklistPage()` (phân trang 10 dòng/trang). */
  checklistItems?: PeriodicTaskChecklistItem[];
  /**
   * Phase 9 (tích hợp Task con vào chung Checklist) - CHỈ có mặt trên
   * response của `GET /:id` (mirror `checklistItems`, BE chỉ gọi
   * `attachLinkedChildrenChecklist()` ở `findOne()`), KHÔNG có trên `GET /`.
   *
   * ⚠️ HOÀN TOÀN TÁCH BIỆT khỏi `checklistItems` - đây KHÔNG phải checklist
   * item thật (không có `id`/`position` của bảng `periodic_task_checklist_items`),
   * mà là danh sách Task con TRỰC TIẾP (từ `periodic_task_links`) hiển thị
   * dưới dạng "dòng checklist ảo", tính LIVE mỗi lần tải Task cha. `isDone`
   * = `status.isDoneState` của CHÍNH Task con TẠI THỜI ĐIỂM tải - tự động
   * đổi theo khi Task con đổi trạng thái, KHÔNG có route sửa/xoá riêng nào
   * (FE KHÔNG được tự chế nút xoá/tick tay cho mục này - chỉ hiển thị).
   * Luôn là mảng (kể cả rỗng `[]`) khi Task đã tải xong - không có case
   * `undefined` do thiếu quyền, nhưng ĐÃ được lọc lại theo scope người xem
   * ngay ở BE (Task con ngoài phạm vi scope sẽ không xuất hiện ở đây dù đã
   * liên kết, xem JSDoc `PeriodicTaskLinksService.getChildrenChecklist()`).
   */
  /** @deprecated `GET /:id` KHÔNG còn đính field này - dùng `useLinkedChildrenChecklistPage()` (phân trang). */
  linkedChildrenChecklist?: LinkedChildChecklistEntry[];
  /**
   * Tiến độ Checklist (đã xong/tổng) - CHỈ có mặt trên response của `GET /`
   * (danh sách), do BE đính bằng 2 query gom nhóm để nhãn "X/Z" trên nút
   * Checklist hiện được ở MỌI view mà không cần `GET /:id` từng Task. CÙNG
   * cách đếm với `TaskChecklistModal`: checklist item thật + Task con liên
   * kết trực tiếp (Phase 9). `total = 0` nghĩa là chưa có mục nào. Dùng qua
   * `getChecklistProgress()` (`lib/utils/checklistProgress.ts`) thay vì đọc trực tiếp.
   */
  checklistProgress?: { done: number; total: number };
}

/**
 * LinkedChildChecklistEntry - khớp đúng response thật của
 * `PeriodicTaskLinksService.getChildrenChecklist()` (Phase 9). Xem JSDoc
 * đầy đủ ở field `linkedChildrenChecklist` trên `PeriodicTask` phía trên.
 */
export interface LinkedChildChecklistEntry {
  childTaskId: number;
  title: string;
  isDone: boolean;
  status: {
    id: number;
    code: string;
    name: string;
    color: string;
  };
  periodType: PeriodType;
  periodStartDate: string;
  periodEndDate: string;
}

/**
 * PeriodicTaskChecklistItem - khớp đúng response thật của
 * `PeriodicTaskChecklistItemsService` (`queryItems()` - `find()` KHÔNG kèm
 * relation `createdBy`, nên chỉ có `createdById` chứ không có object
 * `createdBy` đính kèm, khác `primaryAssignee`/`secondaryAssignees`).
 */
export interface PeriodicTaskChecklistItem {
  id: number;
  taskId: number;
  content: string;
  isDone: boolean;
  position: number;
  createdById: number | null;
  createdAt: string;
  updatedAt: string;
}

/**
 * Response phân trang của modal Checklist (`GET /:id/checklist-items` và
 * `GET /:id/linked-children-checklist`) - tối đa 10 dòng/trang. `total`/`done`
 * là của TOÀN BỘ danh sách (không chỉ trang này) để FE tính % + số trang.
 */
export interface PeriodicTaskChecklistPage<T> {
  data: T[];
  total: number;
  done: number;
  /** Số dòng SAU bộ lọc ẩn/hiện hoàn thành - dùng cho phân trang. Chỉ có ở
   * `GET /:id/checklist-items` (endpoint Task con liên kết không trả field này). */
  filteredTotal?: number;
  page: number;
  limit: number;
  totalPages: number;
}

export interface CreatePeriodicTaskPayload {
  title: string;
  description?: string;
  periodType: PeriodType;
  /** YYYY-MM-DD - BẮT BUỘC truyền tường minh, BE KHÔNG tự suy ra biên tuần/
   * tháng/năm (xem JSDoc entity ở BE). */
  periodStartDate: string;
  periodEndDate: string;
  /** 'HH:mm' - bỏ trống khi tạo sẽ mặc định 23:59. */
  periodEndTime?: string;
  statusId?: number;
  primaryAssigneeId: number;
  /** Bỏ trống sẽ auto-fill theo phòng ban của primaryAssigneeId lúc tạo. */
  departmentId?: number;
  note?: string;
  /** Link sản phẩm (http/https, <= 1000 ký tự). Gửi '' hoặc null để XOÁ link; không gửi = giữ nguyên. */
  productLink?: string | null;
  /** Hex 6 ký tự, vd '#FF5733' - không bắt buộc. */
  color?: string;
}

export type UpdatePeriodicTaskPayload = Partial<CreatePeriodicTaskPayload> & {
  /** Chỉ gửi SAU KHI người dùng xác nhận Guard checklist (BE trả 409 `CHECKLIST_GUARD`) - xem `useGuardedUpdatePeriodicTask`. */
  checklistSync?: 'tick_all' | 'untick_all';
};

export interface PeriodicTaskFilterParams {
  page?: number;
  limit?: number;
  periodType?: PeriodType;
  /** Khớp CHÍNH XÁC 1 kỳ (vd đúng "2026-09-14"). */
  periodStartDate?: string;
  /** Khớp theo KHOẢNG (overlap). ⚠️ BE KHÔNG bao giờ tải toàn bộ: bỏ trống cả 2 => mặc định TUẦN NÀY, tối đa 93 ngày. */
  dateFrom?: string;
  dateTo?: string;
  statusId?: number;
  primaryAssigneeId?: number;
  /** Phụ trách = CHÍNH hoặc PHỤ (BE `assigneeId`) - dùng cho bộ lọc "Phụ trách" của trang. */
  assigneeId?: number;
  /** Chỉ lọc Phụ trách PHỤ (tách riêng khỏi `assigneeId`); kết hợp AND với `primaryAssigneeId`. */
  secondaryAssigneeId?: number;
  departmentId?: number;
  search?: string;
  /** true = chỉ Task QUÁ HẠN (đủ 3 ngày sau hạn kỳ, chưa xong, hoặc có dấu quá hạn). Bỏ trống/false = không lọc. */
  overdueOnly?: boolean;
}

export interface TimeLogPoint {
  changedAt: string;
  statusName: string;
  statusColor: string | null;
}
/** Tóm tắt log giờ của Task (chỉ các status bật is_time_tracked); null = chưa có log. */
export interface TimeLogSummary {
  first: TimeLogPoint;
  last: TimeLogPoint;
  count: number;
}

export interface PeriodicTaskStatusLog {
  id: number;
  changedAt: string;
  fromStatus: { id: number; name: string; color: string } | null;
  toStatus: { id: number; name: string; color: string };
  changedBy: { id: number; name: string } | null;
}

export const periodicTasksApi = {
  /** Lịch sử chuyển trạng thái (chỉ các status bật is_time_tracked), mới nhất trước. */
  getStatusLogs: async (id: number): Promise<PeriodicTaskStatusLog[]> => {
    const response = await axiosInstance.get<PeriodicTaskStatusLog[]>(`/periodic-tasks/${id}/status-logs`);
    return response.data;
  },

  /** Id phòng ban người gọi đang quản lý - dùng lọc dropdown Người/Phòng ban khi scope = department. */
  getManagedDepartmentIds: async (): Promise<number[]> => {
    const response = await axiosInstance.get<{ departmentIds: number[] }>('/periodic-tasks/managed-departments');
    return response.data.departmentIds ?? [];
  },

  getAll: async (params: PeriodicTaskFilterParams): Promise<PaginatedResponse<PeriodicTask>> => {
    const response = await axiosInstance.get<PaginatedResponse<PeriodicTask>>('/periodic-tasks', { params });
    return response.data;
  },

  getOne: async (id: number): Promise<PeriodicTask> => {
    const response = await axiosInstance.get<PeriodicTask>(`/periodic-tasks/${id}`);
    return response.data;
  },

  create: async (data: CreatePeriodicTaskPayload): Promise<PeriodicTask> => {
    const response = await axiosInstance.post<PeriodicTask>('/periodic-tasks', data);
    return response.data;
  },

  update: async (id: number, data: UpdatePeriodicTaskPayload): Promise<PeriodicTask> => {
    const response = await axiosInstance.patch<PeriodicTask>(`/periodic-tasks/${id}`, data);
    return response.data;
  },

  /** Xoá mềm - theo scope của `periodic_tasks.delete` (own = Task mình tạo/phụ trách chính). */
  remove: async (id: number): Promise<{ deleted: true }> => {
    const response = await axiosInstance.delete<{ deleted: true }>(`/periodic-tasks/${id}`);
    return response.data;
  },

  /** Phase 5 (PLAN mục 2.9) - Khoá, idempotent (gọi lại nhiều lần không lỗi).
   * `lockNote` optional - KHÔNG bắt buộc lý do khi khoá. */
  lock: async (id: number, lockNote?: string): Promise<PeriodicTask> => {
    const response = await axiosInstance.patch<PeriodicTask>(`/periodic-tasks/${id}/lock`, {
      lockNote: lockNote || undefined,
    });
    return response.data;
  },

  /** Mở khoá - tự do gọi lại bất kỳ lúc nào, không giới hạn số lần lock↔unlock. */
  unlock: async (id: number): Promise<PeriodicTask> => {
    const response = await axiosInstance.patch<PeriodicTask>(`/periodic-tasks/${id}/unlock`);
    return response.data;
  },

  /** Đánh dấu Quá hạn thủ công - BE chỉ cho khi đã qua `periodEndDate` và Task chưa xong. */
  markOverdue: async (id: number): Promise<PeriodicTask> => {
    const response = await axiosInstance.patch<PeriodicTask>(`/periodic-tasks/${id}/mark-overdue`);
    return response.data;
  },

  /** Gỡ đánh dấu Quá hạn thủ công - idempotent. */
  unmarkOverdue: async (id: number): Promise<PeriodicTask> => {
    const response = await axiosInstance.patch<PeriodicTask>(`/periodic-tasks/${id}/unmark-overdue`);
    return response.data;
  },
};

/** 1 feedback của Task (`periodic_task_feedbacks`). `user.deleted`: tài khoản người gửi đã bị xoá. */
export interface PeriodicTaskFeedback {
  id: number;
  taskId: number;
  content: string;
  createdAt: string;
  updatedAt: string;
  /** Lần sửa gần nhất (null = chưa sửa) + số lần sửa. */
  editedAt?: string | null;
  editCount?: number;
  user: { id: number | null; name: string; deleted: boolean };
}

/** 1 lần sửa feedback (cần quyền `periodic_tasks.feedback_history_view` để xem). */
export interface PeriodicTaskFeedbackEdit {
  id: number;
  feedbackId: number;
  oldContent: string;
  newContent: string;
  editedAt: string;
  editedBy: { id: number | null; name: string };
}
