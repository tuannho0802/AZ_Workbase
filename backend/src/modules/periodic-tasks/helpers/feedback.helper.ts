import { EntityManager, In } from 'typeorm';
import { PeriodicTaskFeedback } from '../../../database/entities/periodic-task-feedback.entity';

/** Số feedback gần nhất đính kèm mỗi Task ở API danh sách (FE chọn hiện 1..N trong số này). */
export const LIST_FEEDBACK_PREVIEW = 5;

export interface FeedbackView {
  id: number;
  taskId: number;
  content: string;
  createdAt: Date;
  updatedAt: Date;
  /** Lần sửa gần nhất (null = chưa sửa) + số lần sửa - FE hiện nhãn "Đã sửa". */
  editedAt: Date | null;
  editCount: number;
  /** `deleted`: tài khoản người gửi đã bị xoá (mềm hoặc cứng) - tên lấy từ bản chụp `user_name`. */
  user: { id: number | null; name: string; deleted: boolean };
}

export interface FeedbackSummary {
  feedbackCount: number;
  latestFeedbacks: FeedbackView[];
}

export function toFeedbackView(f: PeriodicTaskFeedback): FeedbackView {
  return {
    id: f.id,
    taskId: f.taskId,
    content: f.content,
    createdAt: f.createdAt,
    updatedAt: f.updatedAt,
    editedAt: f.editedAt ?? null,
    editCount: f.editCount ?? 0,
    user: {
      id: f.userId,
      name: f.user?.name ?? f.userName,
      deleted: f.userId == null || !!f.user?.deletedAt,
    },
  };
}

/**
 * `feedbackCount` + `latestFeedbacks` (tối đa LIST_FEEDBACK_PREVIEW, mới nhất trước) cho các Task của 1 trang danh
 * sách - 2 truy vấn cho cả trang (đếm GROUP BY, rồi nạp feedback của các Task CÓ feedback và cắt N/Task ở JS).
 */
export async function loadFeedbackSummaries(
  manager: EntityManager,
  taskIds: number[],
): Promise<Map<number, FeedbackSummary>> {
  const out = new Map<number, FeedbackSummary>();
  if (!taskIds.length) return out;
  const repo = manager.getRepository(PeriodicTaskFeedback);
  const counts: Array<{ taskId: number | string; cnt: number | string }> =
    await repo
      .createQueryBuilder('fb')
      .select('fb.taskId', 'taskId')
      .addSelect('COUNT(fb.id)', 'cnt')
      .where('fb.taskId IN (:...ids)', { ids: taskIds })
      .groupBy('fb.taskId')
      .getRawMany();
  for (const c of counts)
    out.set(Number(c.taskId), {
      feedbackCount: Number(c.cnt),
      latestFeedbacks: [],
    });
  const withFeedback = [...out.entries()]
    .filter(([, s]) => s.feedbackCount > 0)
    .map(([id]) => id);
  if (!withFeedback.length) return out;

  const rows = await repo.find({
    where: { taskId: In(withFeedback) },
    relations: ['user'],
    withDeleted: true,
    order: { createdAt: 'DESC', id: 'DESC' },
  });
  for (const r of rows) {
    const s = out.get(r.taskId);
    if (s && s.latestFeedbacks.length < LIST_FEEDBACK_PREVIEW)
      s.latestFeedbacks.push(toFeedbackView(r));
  }
  return out;
}
