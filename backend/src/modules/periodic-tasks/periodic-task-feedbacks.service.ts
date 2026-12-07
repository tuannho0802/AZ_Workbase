import { PeriodicTask } from '../../database/entities/periodic-task.entity';
import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { PeriodicTaskFeedback } from '../../database/entities/periodic-task-feedback.entity';
import { PeriodicTaskFeedbackEdit } from '../../database/entities/periodic-task-feedback-edit.entity';
import { User } from '../../database/entities/user.entity';
import { Role } from '../../common/enums/role.enum';
import { PermissionsService } from '../permissions/permissions.service';
import { PeriodicTasksService, RequestingUser } from './periodic-tasks.service';
import {
  PeriodicTaskAuditAction,
  PeriodicTaskAuditService,
} from './periodic-task-audit.service';
import { FeedbackView, toFeedbackView } from './helpers/feedback.helper';

/**
 * Feedback của Công việc định kỳ (`periodic_task_feedbacks`).
 * Quyền: ai XEM được Task (`periodic_tasks.view` + scope, cổng gác `findForChecklist`) thì xem/gửi được feedback;
 * SỬA: CHỈ chính người gửi (kể cả Admin cũng không sửa được feedback của người khác) - mỗi lần sửa lưu lịch sử
 * (`periodic_task_feedback_edits`), xem lịch sử cần `periodic_tasks.feedback_history_view` (Controller kiểm).
 * xoá: chính người gửi hoặc Admin. Feedback là nhận xét nên vẫn gửi được khi Task đang khoá.
 */
@Injectable()
export class PeriodicTaskFeedbacksService {
  constructor(
    @InjectRepository(PeriodicTaskFeedback)
    private readonly feedbackRepo: Repository<PeriodicTaskFeedback>,
    @InjectRepository(User)
    private readonly userRepo: Repository<User>,
    @InjectRepository(PeriodicTaskFeedbackEdit)
    private readonly editRepo: Repository<PeriodicTaskFeedbackEdit>,
    private readonly tasksService: PeriodicTasksService,
    private readonly auditService: PeriodicTaskAuditService,
    private readonly permissionsService: PermissionsService,
  ) {}

  /**
   * Route lịch sử sửa gắn `feedback_history_view` (không có scope) -> tự tra scope `periodic_tasks.view` của người
   * gọi để vẫn áp ĐÚNG phạm vi xem Task (không xem được lịch sử feedback của Task ngoài phạm vi).
   */
  private async resolveViewScope(user: RequestingUser): Promise<string | null> {
    if (user.role === (Role.ADMIN as string) && user.isRootAdmin) return 'all';
    const { allowed, scope } = await this.permissionsService.hasPermission(
      user.role,
      'periodic_tasks.view',
      user.departmentId,
      user.positionId,
    );
    if (!allowed)
      throw new ForbiddenException('Bạn không có quyền xem Công việc định kỳ');
    return scope;
  }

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
      const [secondaryAssigneeIds, participants, taskRow] = await Promise.all([
        this.tasksService.getSecondaryAssigneeIds(taskId),
        // Người từng gửi feedback trên Task này (để phản hồi 2 chiều không bị sót). Người gửi hiện tại tự bị loại ở emit.
        this.feedbackRepo
          .createQueryBuilder('fb')
          .select('DISTINCT fb.user_id', 'userId')
          .where('fb.task_id = :taskId', { taskId })
          .andWhere('fb.user_id IS NOT NULL')
          .getRawMany<{ userId: number | string }>(),
        this.feedbackRepo.manager.findOne(PeriodicTask, { where: { id: taskId }, withDeleted: true, select: ['id', 'createdById'] }),
      ]);
      this.tasksService.emitTaskNotification({
        type: 'task.feedback_added',
        actorId: user.id,
        entity: { type: 'periodic_task', id: taskId },
        entityName: task.title,
        recipients: {
          task: {
            primaryAssigneeId: task.primaryAssigneeId,
            secondaryAssigneeIds,
            createdById: taskRow?.createdById ?? null,
            feedbackParticipantIds: participants.map((p) => Number(p.userId)).filter((id) => Number.isInteger(id)),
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
    const task = await this.tasksService.findForChecklist(taskId, user.id, user.role, scope);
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
    this.notifyFeedbackChange('task.feedback_deleted', task, user.id);
    return { deleted: true };
  }

  /** Sửa / xoá feedback -> báo người phụ trách chính + phụ (+ người giám sát). Chạy nền, không bao giờ throw. */
  private notifyFeedbackChange(
    type: 'task.feedback_updated' | 'task.feedback_deleted',
    task: { id: number; title: string; primaryAssigneeId: number | null },
    actorId: number,
  ): void {
    void this.tasksService.notifyTaskSafely(type, async () => {
      this.tasksService.emitTaskNotification({
        type,
        actorId,
        entity: { type: 'periodic_task', id: task.id },
        entityName: task.title,
        recipients: {
          task: {
            primaryAssigneeId: task.primaryAssigneeId,
            secondaryAssigneeIds: await this.tasksService.getSecondaryAssigneeIds(task.id),
          },
        },
      });
    });
  }

  private async findFeedbackOrFail(
    taskId: number,
    feedbackId: number,
  ): Promise<PeriodicTaskFeedback> {
    const fb = await this.feedbackRepo.findOne({
      where: { id: feedbackId, taskId },
      relations: ['user'],
      withDeleted: true,
    });
    if (!fb) throw new NotFoundException('Không tìm thấy feedback');
    return fb;
  }

  /**
   * Sửa nội dung feedback - CHỈ người gửi (mọi role, kể cả Admin, chỉ sửa được feedback của chính mình).
   * Lưu 1 dòng lịch sử (cũ -> mới) + tăng `edit_count` trong CÙNG transaction. Nội dung không đổi -> không ghi gì.
   */
  async update(
    taskId: number,
    feedbackId: number,
    content: string,
    user: RequestingUser,
    scope?: string | null,
  ): Promise<FeedbackView> {
    const task = await this.tasksService.findForChecklist(taskId, user.id, user.role, scope);
    const fb = await this.findFeedbackOrFail(taskId, feedbackId);
    if (fb.userId == null || fb.userId !== user.id) {
      throw new ForbiddenException(
        'Chỉ người gửi mới sửa được feedback của mình',
      );
    }
    const next = content.trim();
    if (next === fb.content) return toFeedbackView(fb);

    const editedAt = new Date();
    const author = await this.userRepo.findOne({
      where: { id: user.id },
      select: ['id', 'name'],
    });
    const oldContent = fb.content;
    await this.feedbackRepo.manager.transaction(async (m) => {
      await m.getRepository(PeriodicTaskFeedbackEdit).insert({
        feedbackId: fb.id,
        taskId,
        oldContent,
        newContent: next,
        editedById: user.id,
        editedByName: author?.name ?? fb.userName,
        editedAt,
      });
      await m
        .getRepository(PeriodicTaskFeedback)
        .update(
          { id: fb.id },
          { content: next, editedAt, editCount: () => 'edit_count + 1' },
        );
    });
    fb.content = next;
    fb.editedAt = editedAt;
    fb.editCount = (fb.editCount ?? 0) + 1;

    this.auditService.logActionAsync(
      taskId,
      user.id,
      PeriodicTaskAuditAction.FEEDBACK_UPDATED,
      { feedbackId: fb.id, content: oldContent },
      { feedbackId: fb.id, content: next },
    );
    this.notifyFeedbackChange('task.feedback_updated', task, user.id);
    return toFeedbackView(fb);
  }

  /** Lịch sử sửa của 1 feedback, MỚI NHẤT trước (quyền `periodic_tasks.feedback_history_view` kiểm ở Controller). */
  async listEdits(taskId: number, feedbackId: number, user: RequestingUser) {
    const viewScope = await this.resolveViewScope(user);
    await this.tasksService.findForChecklist(
      taskId,
      user.id,
      user.role,
      viewScope,
    );
    const fb = await this.findFeedbackOrFail(taskId, feedbackId);
    const rows = await this.editRepo.find({
      where: { feedbackId: fb.id },
      relations: ['editedBy'],
      withDeleted: true,
      order: { editedAt: 'DESC', id: 'DESC' },
    });
    return rows.map((r) => ({
      id: r.id,
      feedbackId: r.feedbackId,
      oldContent: r.oldContent,
      newContent: r.newContent,
      editedAt: r.editedAt,
      editedBy: { id: r.editedById, name: r.editedBy?.name ?? r.editedByName },
    }));
  }
}
