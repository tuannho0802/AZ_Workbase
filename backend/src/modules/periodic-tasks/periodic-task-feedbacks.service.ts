import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { PeriodicTaskFeedback } from '../../database/entities/periodic-task-feedback.entity';
import { User } from '../../database/entities/user.entity';
import { Role } from '../../common/enums/role.enum';
import { PeriodicTasksService, RequestingUser } from './periodic-tasks.service';
import {
  PeriodicTaskAuditAction,
  PeriodicTaskAuditService,
} from './periodic-task-audit.service';
import { FeedbackView, toFeedbackView } from './helpers/feedback.helper';

/**
 * Feedback của Công việc định kỳ (`periodic_task_feedbacks`).
 * Quyền: ai XEM được Task (`periodic_tasks.view` + scope, cổng gác `findForChecklist`) thì xem/gửi được feedback;
 * xoá: chính người gửi hoặc Admin. Feedback là nhận xét nên vẫn gửi được khi Task đang khoá.
 */
@Injectable()
export class PeriodicTaskFeedbacksService {
  constructor(
    @InjectRepository(PeriodicTaskFeedback)
    private readonly feedbackRepo: Repository<PeriodicTaskFeedback>,
    @InjectRepository(User)
    private readonly userRepo: Repository<User>,
    private readonly tasksService: PeriodicTasksService,
    private readonly auditService: PeriodicTaskAuditService,
  ) {}

  /** Toàn bộ feedback của 1 Task (timeline), MỚI NHẤT trước. */
  async list(
    taskId: number,
    user: RequestingUser,
    scope?: string | null,
  ): Promise<FeedbackView[]> {
    await this.tasksService.findForChecklist(taskId, user.id, user.role, scope);
    const rows = await this.feedbackRepo
      .createQueryBuilder('fb')
      .withDeleted()
      .leftJoinAndSelect('fb.user', 'user')
      .where('fb.taskId = :taskId', { taskId })
      .orderBy('fb.createdAt', 'DESC')
      .addOrderBy('fb.id', 'DESC')
      .getMany();
    return rows.map((r) => toFeedbackView(r));
  }

  async create(
    taskId: number,
    content: string,
    user: RequestingUser,
    scope?: string | null,
  ): Promise<FeedbackView> {
    const task = await this.tasksService.findForChecklist(
      taskId,
      user.id,
      user.role,
      scope,
    );
    const author = await this.userRepo.findOne({
      where: { id: user.id },
      select: ['id', 'name'],
    });
    const saved = await this.feedbackRepo.save(
      this.feedbackRepo.create({
        taskId,
        userId: user.id,
        userName: author?.name ?? `#${user.id}`,
        content: content.trim(),
      }),
    );
    saved.user = author ?? null;

    this.auditService.logActionAsync(
      taskId,
      user.id,
      PeriodicTaskAuditAction.FEEDBACK_ADDED,
      null,
      {
        feedbackId: saved.id,
        content: saved.content,
      },
    );
    void this.tasksService.notifyTaskSafely('feedback_added', async () => {
      const secondaryAssigneeIds =
        await this.tasksService.getSecondaryAssigneeIds(taskId);
      this.tasksService.emitTaskNotification({
        type: 'task.feedback_added',
        actorId: user.id,
        entity: { type: 'periodic_task', id: taskId },
        entityName: task.title,
        recipients: {
          task: {
            primaryAssigneeId: task.primaryAssigneeId,
            secondaryAssigneeIds,
          },
        },
      });
    });
    return toFeedbackView(saved);
  }

  async remove(
    taskId: number,
    feedbackId: number,
    user: RequestingUser,
    scope?: string | null,
  ): Promise<{ deleted: true }> {
    await this.tasksService.findForChecklist(taskId, user.id, user.role, scope);
    const fb = await this.feedbackRepo.findOne({
      where: { id: feedbackId, taskId },
    });
    if (!fb) throw new NotFoundException('Không tìm thấy feedback');
    if (fb.userId !== user.id && user.role !== (Role.ADMIN as string)) {
      throw new ForbiddenException(
        'Chỉ người gửi hoặc Admin mới xoá được feedback này',
      );
    }
    await this.feedbackRepo.delete({ id: fb.id });
    this.auditService.logActionAsync(
      taskId,
      user.id,
      PeriodicTaskAuditAction.FEEDBACK_REMOVED,
      {
        feedbackId: fb.id,
        content: fb.content,
        author: fb.userName,
      },
    );
    return { deleted: true };
  }
}
