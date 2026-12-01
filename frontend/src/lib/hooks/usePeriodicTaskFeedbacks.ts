import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { periodicTaskFeedbacksApi } from '../api/periodic-task-feedbacks.api';

const key = (taskId: number | null) => ['periodic-task-feedbacks', taskId] as const;

/** Toàn bộ feedback của 1 Task (Modal Feedback). `taskId = null` -> không gọi. */
export const usePeriodicTaskFeedbacks = (taskId: number | null) =>
  useQuery({
    queryKey: key(taskId),
    queryFn: () => periodicTaskFeedbacksApi.list(taskId as number),
    enabled: taskId != null,
  });

/** Sau khi gửi/xoá: tải lại timeline của Task + danh sách Task (cột FEEDBACK hiện N cái gần nhất). */
function useInvalidate() {
  const qc = useQueryClient();
  return (taskId: number) =>
    Promise.all([
      qc.invalidateQueries({ queryKey: key(taskId) }),
      qc.invalidateQueries({ queryKey: ['periodic-tasks'] }),
    ]);
}

export const useCreatePeriodicTaskFeedback = () => {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: ({ taskId, content }: { taskId: number; content: string }) => periodicTaskFeedbacksApi.create(taskId, content),
    onSuccess: (_d, v) => invalidate(v.taskId),
  });
};

export const useDeletePeriodicTaskFeedback = () => {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: ({ taskId, feedbackId }: { taskId: number; feedbackId: number }) => periodicTaskFeedbacksApi.remove(taskId, feedbackId),
    onSuccess: (_d, v) => invalidate(v.taskId),
  });
};
