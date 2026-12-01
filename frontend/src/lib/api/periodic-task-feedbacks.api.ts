import axiosInstance from './axios-instance';
import type { PeriodicTaskFeedback } from './periodic-tasks.api';

/**
 * Feedback của Công việc định kỳ:
 *   GET    /periodic-tasks/:id/feedbacks               toàn bộ (mới nhất trước)
 *   POST   /periodic-tasks/:id/feedbacks               { content }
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
  remove: async (taskId: number, feedbackId: number): Promise<{ deleted: true }> => {
    const res = await axiosInstance.delete<{ deleted: true }>(`/periodic-tasks/${taskId}/feedbacks/${feedbackId}`);
    return res.data;
  },
};
