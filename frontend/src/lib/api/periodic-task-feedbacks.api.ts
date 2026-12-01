import axiosInstance from './axios-instance';
import type { PeriodicTaskFeedback, PeriodicTaskFeedbackEdit } from './periodic-tasks.api';

/**
 * Feedback của Công việc định kỳ:
 *   GET    /periodic-tasks/:id/feedbacks               toàn bộ (mới nhất trước)
 *   POST   /periodic-tasks/:id/feedbacks               { content }
 *   PATCH  /periodic-tasks/:id/feedbacks/:feedbackId   { content } - CHỈ người gửi (kể cả Admin chỉ sửa của mình)
 *   GET    /periodic-tasks/:id/feedbacks/:feedbackId/edits  lịch sử sửa (quyền periodic_tasks.feedback_history_view)
 *   DELETE /periodic-tasks/:id/feedbacks/:feedbackId   chỉ người gửi / Admin
 */
export const periodicTaskFeedbacksApi = {
  list: async (taskId: number): Promise<PeriodicTaskFeedback[]> => {
    const res = await axiosInstance.get<PeriodicTaskFeedback[]>(`/periodic-tasks/${taskId}/feedbacks`);
    return res.data;
  },
  create: async (taskId: number, content: string): Promise<PeriodicTaskFeedback> => {
    const res = await axiosInstance.post<PeriodicTaskFeedback>(`/periodic-tasks/${taskId}/feedbacks`, { content });
    return res.data;
  },
  update: async (taskId: number, feedbackId: number, content: string): Promise<PeriodicTaskFeedback> => {
    const res = await axiosInstance.patch<PeriodicTaskFeedback>(`/periodic-tasks/${taskId}/feedbacks/${feedbackId}`, { content });
    return res.data;
  },
  edits: async (taskId: number, feedbackId: number): Promise<PeriodicTaskFeedbackEdit[]> => {
    const res = await axiosInstance.get<PeriodicTaskFeedbackEdit[]>(`/periodic-tasks/${taskId}/feedbacks/${feedbackId}/edits`);
    return res.data;
  },
  remove: async (taskId: number, feedbackId: number): Promise<{ deleted: true }> => {
    const res = await axiosInstance.delete<{ deleted: true }>(`/periodic-tasks/${taskId}/feedbacks/${feedbackId}`);
    return res.data;
  },
};
