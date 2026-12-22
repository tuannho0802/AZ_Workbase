import { Injectable, BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { PeriodicTaskSecondaryAssignee } from '../../database/entities/periodic-task-secondary-assignee.entity';
import { User } from '../../database/entities/user.entity';
import { PeriodicTasksService, RequestingUser } from './periodic-tasks.service';
import { AddPeriodicTaskSecondaryAssigneeDto } from './dto/add-periodic-task-secondary-assignee.dto';
import { PeriodicTaskAuditService, PeriodicTaskAuditAction } from './periodic-task-audit.service';
import { isDuplicateEntryError } from './helpers/db-error.helper';

/**
 * PeriodicTaskSecondaryAssigneesService - Phase 4 (PLAN mục 6): "1 chính +
 * N phụ" cho Công việc định kỳ, mirror `LinkGroupSecondaryManager` về độ
 * đơn giản (bảng join thuần, KHÔNG giữ lịch sử) - xem PLAN mục 2.5.
 *
 * Khác `PeriodicTaskCustomersService` (Phase 3) ở chỗ CHỈ CẦN 1 lớp quyền -
 * `periodic_tasks.edit` (đã gate ở Controller/`PermissionGuard`, đúng mục 5)
 * - KHÔNG có permission nhị phân riêng như `link_customer`, và danh sách
 * phụ trách phụ KHÔNG cần ẩn field theo quyền `customers.view` (đây là
 * thông tin phân công nội bộ, không phải dữ liệu Customer nhạy cảm).
 */
export type SecondaryAssigneeRef = { id: number; name: string };

@Injectable()
export class PeriodicTaskSecondaryAssigneesService {
  constructor(
    @InjectRepository(PeriodicTaskSecondaryAssignee)
    private readonly secondaryRepo: Repository<PeriodicTaskSecondaryAssignee>,
    @InjectRepository(User)
    private readonly userRepo: Repository<User>,
    private readonly tasksService: PeriodicTasksService,
    private readonly auditService: PeriodicTaskAuditService,
  ) {}

  /**
   * Danh sách User đang là phụ trách phụ của 1 Task - dùng lại cho cả
   * response của `addSecondaryAssignee()` và `attachSecondaryAssignees()`.
   */
  private async queryAssigneeUsers(taskId: number): Promise<SecondaryAssigneeRef[]> {
    // [PERF 14B-3] Chỉ {id, name} (cùng shape `attachSecondaryAssigneesToList`), không trả User đầy đủ.
    // [AGENT] OLD CODE (giữ lại để rollback):
    // const rows = await this.secondaryRepo.find({ where: { taskId }, relations: ['user'], order: { createdAt: 'ASC' } });
    // return rows.filter((r) => r.user).map((r) => r.user);
    const rows = await this.secondaryRepo
      .createQueryBuilder('sa')
      .leftJoin('sa.user', 'user')
      .select(['sa.id', 'sa.taskId', 'sa.createdAt', 'user.id', 'user.name'])
      .where('sa.taskId = :taskId', { taskId })
      .orderBy('sa.createdAt', 'ASC')
      .getMany();
    return rows.filter((r) => r.user).map((r) => ({ id: r.user.id, name: r.user.name }));
  }

  async attachSecondaryAssigneesToList<T extends { id: number }>(
    tasks: T[],
  ): Promise<Array<T & { secondaryAssignees: { id: number; name: string }[] }>> {
    if (tasks.length === 0) return [];
    const taskIds = tasks.map((t) => t.id);

    const rows = await this.secondaryRepo
      .createQueryBuilder('sa')
      .leftJoinAndSelect('sa.user', 'user')
      .select(['sa.id', 'sa.taskId', 'sa.createdAt', 'user.id', 'user.name'])
      .where('sa.taskId IN (:...taskIds)', { taskIds })
      .orderBy('sa.createdAt', 'ASC')
      .getMany();

    const byTask = new Map<number, { id: number; name: string }[]>();
    for (const row of rows) {
      if (!row.user) continue;
      const list = byTask.get(row.taskId) ?? [];
      list.push({ id: row.user.id, name: row.user.name });
      byTask.set(row.taskId, list);
    }

    return tasks.map((task) => ({ ...task, secondaryAssignees: byTask.get(task.id) ?? [] }));
  }

  /**
   * Thêm 1 phụ trách phụ vào Task (PLAN mục 2.5, endpoint mục 5).
   * `taskScope` = scope của `periodic_tasks.edit` (đã tính sẵn ở
   * `PermissionGuard`/Controller cho route này) - dùng để "1 cổng gác" qua
   * `tasksService.findOne()` trước, đúng nguyên tắc chung của module.
   */
  async addSecondaryAssignee(
    taskId: number,
    dto: AddPeriodicTaskSecondaryAssigneeDto,
    user: RequestingUser,
    taskScope?: string | null,
  ): Promise<SecondaryAssigneeRef[]> {
    // 1 cổng gác - Task ngoài phạm vi periodic_tasks.edit của người gọi tự 404.
    // [AGENT] OLD CODE (giữ lại để rollback): const task = await this.tasksService.findOne(taskId, user.id, user.role, taskScope);
    // [PERF] chỉ cần id/title/isLocked/primaryAssigneeId -> bản nhẹ, không hydrate 3 entity User.
    const task = await this.tasksService.findForChecklist(taskId, user.id, user.role, taskScope);
    // Phase 5: Task đang khoá mà thiếu `periodic_tasks.edit_locked` -> 403.
    await this.tasksService.assertEditableWhenLocked(task, user);

    // "Chính khác phụ" (spec bắt buộc PLAN mục 6) - không cho gán cùng 1
    // người vừa là chính (cột `primary_assignee_id` trên Task) vừa là phụ.
    if (task.primaryAssigneeId === dto.userId) {
      throw new BadRequestException(
        'Người này đang là Phụ trách chính của Công việc - không thể vừa là chính vừa là phụ',
      );
    }

    const targetUser = await this.userRepo.findOne({ where: { id: dto.userId, isActive: true } });
    if (!targetUser) {
      throw new BadRequestException(`Nhân viên ID ${dto.userId} không tồn tại hoặc đã bị khóa`);
    }

    // Scope `department` của periodic_tasks.edit: Phụ trách phụ cũng phải thuộc phòng ban mình quản lý.
    const allowedDeptIds = await this.tasksService.getAssignableDepartmentIds(user.id, user.role, taskScope);
    this.tasksService.assertDepartmentAssignable(targetUser.departmentId, allowedDeptIds, 'Người phụ trách phụ');

    const alreadySecondary = await this.secondaryRepo.findOne({
      where: { taskId, userId: dto.userId },
    });
    if (alreadySecondary) {
      throw new ConflictException('Người này đã là Phụ trách phụ của Công việc rồi');
    }

    const created = this.secondaryRepo.create({
      taskId,
      userId: dto.userId,
      addedById: user.id,
    });
    // C-TASK-4: 2 request thêm CÙNG người (double-click "Gán", Lưu modal + Gán ở TaskLinksModal) đều qua bước kiểm
    // `alreadySecondary` ở trên rồi cùng INSERT -> UNIQUE(task_id,user_id) chặn request sau bằng ER_DUP_ENTRY (trước
    // đây lọt ra thành 500). Trả 409 giống nhánh đã tồn tại, KHÔNG ghi audit/thông báo lần 2.
    try {
      await this.secondaryRepo.save(created);
    } catch (err) {
      if (isDuplicateEntryError(err)) {
        throw new ConflictException('Người này đã là Phụ trách phụ của Công việc rồi');
      }
      throw err;
    }

    // ⚠️ FIX BUG THẬT (đợt rà soát toàn bộ audit log theo yêu cầu người dùng
    // - cùng lớp bug `positionId` ở `UsersService`): trước đây log thẳng
    // `{ userId: dto.userId }` (số thô) - KHÔNG chỉ hiển thị ID vô nghĩa mà
    // còn tệ hơn: key `userId` nằm trong `ignoreKeys` của `AuditDiffViewer`
    // (dành để lọc field kỹ thuật như `userId` của chính dòng log), nên dòng
    // audit này de facto KHÔNG HIỂN THỊ GÌ (mất trắng thông tin "đã thêm ai").
    // Đổi sang key riêng `secondaryAssignee` + resolve tên từ `targetUser`
    // đã fetch/validate ở trên (không query lại).
    this.auditService.logActionAsync(taskId, user.id, PeriodicTaskAuditAction.SECONDARY_ASSIGNEE_ADDED, null, {
      secondaryAssignee: { id: targetUser.id, name: targetUser.name },
    });

    // Notification Phase 2 (PLAN mục 4.4, "Bắt buộc": người dùng không tắt
    // được) - chỉ báo cho đúng người vừa được thêm, qua cổng chung của
    // `PeriodicTasksService` (xem JSDoc ở đó).
    void this.tasksService.notifyTaskSafely('secondary_added', () =>
      this.tasksService.emitTaskNotification({
        type: 'task.secondary_added',
        actorId: user.id,
        entity: { type: 'periodic_task', id: taskId },
        entityName: task.title,
        recipients: { newUserIds: [targetUser.id] },
      }),
    );

    return this.queryAssigneeUsers(taskId);
  }

  /** Gỡ 1 phụ trách phụ khỏi Task - cùng lớp quyền như `addSecondaryAssignee()`. */
  async removeSecondaryAssignee(
    taskId: number,
    targetUserId: number,
    user: RequestingUser,
    taskScope?: string | null,
  ): Promise<{ deleted: true }> {
    // [AGENT] OLD CODE (giữ lại để rollback): const task = await this.tasksService.findOne(taskId, user.id, user.role, taskScope);
    // [PERF] chỉ cần id/title/isLocked/primaryAssigneeId -> bản nhẹ, không hydrate 3 entity User.
    const task = await this.tasksService.findForChecklist(taskId, user.id, user.role, taskScope);
    await this.tasksService.assertEditableWhenLocked(task, user);

    const existing = await this.secondaryRepo.findOne({ where: { taskId, userId: targetUserId } });
    if (!existing) {
      throw new NotFoundException('Người này không phải Phụ trách phụ của Công việc - không có gì để gỡ');
    }

    await this.secondaryRepo.remove(existing);

    // ⚠️ FIX BUG THẬT (xem chú thích ở `addSecondaryAssignee()`): cùng lỗi
    // `userId` bị `AuditDiffViewer` lọc mất - resolve tên người vừa bị gỡ
    // (fetch riêng vì `existing` không load kèm relation `user`).
    const removedUser = await this.userRepo.findOne({ where: { id: targetUserId } });
    this.auditService.logActionAsync(taskId, user.id, PeriodicTaskAuditAction.SECONDARY_ASSIGNEE_REMOVED, {
      secondaryAssignee: { id: targetUserId, name: removedUser?.name ?? null },
    });

    void this.tasksService.notifyTaskSafely('secondary_removed', () =>
      this.tasksService.emitTaskNotification({
        type: 'task.secondary_removed',
        actorId: user.id,
        entity: { type: 'periodic_task', id: taskId },
        entityName: task.title,
        recipients: { previousUserIds: [targetUserId] },
      }),
    );

    return { deleted: true };
  }

  /**
   * Đính field `secondaryAssignees` vào response 1 Task (dùng ở
   * `PeriodicTasksController.findOne()`) - KHÔNG cần ẩn theo quyền (khác
   * `attachLinkedCustomers()` của Phase 3), vì đây là thông tin phân công
   * nội bộ, ai xem được Task thì xem được luôn danh sách phụ trách phụ.
   */
  async attachSecondaryAssignees<T extends object>(
    task: T,
  ): Promise<T & { secondaryAssignees: SecondaryAssigneeRef[] }> {
    const taskId = (task as unknown as { id: number }).id;
    const secondaryAssignees = await this.queryAssigneeUsers(taskId);
    return { ...task, secondaryAssignees };
  }
}