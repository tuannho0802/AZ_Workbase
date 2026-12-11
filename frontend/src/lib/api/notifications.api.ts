import axiosInstance from './axios-instance';
import type {
  ListNotificationsParams,
  NotificationCategory,
  NotificationListResponse,
  NotificationPollResponse,
} from '../types/notification.types';
import { isPollSkipped, type PollSkippedResponse } from '../notifications/poll-skip';

export type NotificationBulkAction = 'read' | 'hide' | 'restore' | 'purge';

/**
 * Hộp thư CÁ NHÂN - chỉ cần đăng nhập (BE lấy `recipientId` từ JWT, không nhận
 * từ client). Khớp `NotificationsController` (`/notifications/*`).
 */
export const notificationsApi = {
  list: async (params: ListNotificationsParams = {}): Promise<NotificationListResponse> => {
    const response = await axiosInstance.get<NotificationListResponse>('/notifications', { params });
    return response.data;
  },

  /** Endpoint polling nhẹ (60s): số chưa đọc + version. */
  // [AGENT] NEW: ngoài giờ làm việc BE trả `{ skipped: true }` (xem notifications/poll-skip.ts) -> caller PHẢI xử lý (dùng fetchPollKeepPrevious).
  poll: async (): Promise<NotificationPollResponse | PollSkippedResponse> => {
    const response = await axiosInstance.get<NotificationPollResponse | PollSkippedResponse>('/sidebar/poll') // [AGENT] OLD CODE: '/notifications/poll' - 10C: gộp thêm `badges`;
    return response.data;
  },

  /**
   * Poll NHẸ (không kèm `badges`, ~2 query thay vì ~8) - chỉ dùng để làm mới số chưa đọc ngay sau thao tác với thông báo.
   * Vẫn trả `version`/`permSig`/`refSig`/`epoch` nên gộp thẳng vào cache poll chung mà không lệch mốc.
   */
  // [AGENT] NEW: BE bỏ qua ngoài giờ -> trả `{}` để `mergeLitePoll` gộp vào cache mà KHÔNG đổi gì.
  pollLite: async (): Promise<Partial<NotificationPollResponse>> => {
    const response = await axiosInstance.get<NotificationPollResponse | PollSkippedResponse>('/notifications/poll');
    return isPollSkipped(response.data) ? {} : response.data;
  },

  /** Idempotent - đã đọc rồi thì BE giữ nguyên `readAt` cũ. */
  markRead: async (id: number): Promise<{ id: number; isRead: true }> => {
    const response = await axiosInstance.patch<{ id: number; isRead: true }>(`/notifications/${id}/read`);
    return response.data;
  },

  markAllRead: async (category?: NotificationCategory): Promise<{ updated: number }> => {
    const response = await axiosInstance.patch<{ updated: number }>('/notifications/read-all', undefined, {
      params: category ? { category } : undefined,
    });
    return response.data;
  },

  /** Tự động: xoá dòng. Thủ công: chỉ ẨN khỏi hộp thư (BE lo phần này). */
  remove: async (id: number): Promise<{ id: number; removed: true }> => {
    const response = await axiosInstance.delete<{ id: number; removed: true }>(`/notifications/${id}`);
    return response.data;
  },

  /** Đảo ngược `remove()` cho thông báo thủ công đã ẩn - tab "Đã ẩn". */
  restore: async (id: number): Promise<{ id: number; restored: true }> => {
    const response = await axiosInstance.patch<{ id: number; restored: true }>(`/notifications/${id}/restore`);
    return response.data;
  },

  /**
   * Xoá VĨNH VIỄN (hard delete, không khôi phục được) - chỉ dùng ở tab "Đã ẩn"
   * cho thông báo đã qua bước `remove()`. BE chặn 404 nếu chưa ẩn trước.
   */
  /**
   * v1.2.1 - THAO TÁC HÀNG LOẠT: read (đã đọc) | hide (ẩn) | restore (khôi phục) | purge (xoá vĩnh viễn - chỉ mục đã ẩn).
   * `ids` = mục được chọn, hoặc `all: true` = mọi mục của tab đang xem (lọc theo `category`).
   */
  bulk: async (body: { action: NotificationBulkAction; ids?: number[]; all?: boolean; category?: NotificationCategory }): Promise<{ action: NotificationBulkAction; affected: number }> => {
    const response = await axiosInstance.post<{ action: NotificationBulkAction; affected: number }>('/notifications/bulk', body);
    return response.data;
  },

  purge: async (id: number): Promise<{ id: number; purged: true }> => {
    const response = await axiosInstance.delete<{ id: number; purged: true }>(`/notifications/${id}/permanent`);
    return response.data;
  },
};