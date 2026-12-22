import { buildUpdatedAuditDiff } from './helpers/audit-diff.util';
import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ForbiddenException,
  ConflictException,
  Logger,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository, SelectQueryBuilder } from 'typeorm';
import { waitUntil } from '@vercel/functions';
import { PeriodicTask } from '../../database/entities/periodic-task.entity';
import { PeriodicTaskStatus } from '../../database/entities/periodic-task-status.entity';
import { PeriodicTaskStatusLog } from '../../database/entities/periodic-task-status-log.entity';
import { PeriodicTaskSecondaryAssignee } from '../../database/entities/periodic-task-secondary-assignee.entity';
import { PeriodicTaskChecklistItem } from '../../database/entities/periodic-task-checklist-item.entity';
import { User } from '../../database/entities/user.entity';
import { Department } from '../../database/entities/department.entity';
import { DepartmentManager } from '../../database/entities/department-manager.entity';
import { DepartmentManagerHelper } from '../departments/helpers/department-manager.helper';
import { PermissionsService } from '../permissions/permissions.service';
import { Role } from '../../common/enums/role.enum';
import { PermissionScope } from '../../database/entities/role-permission.entity';
import { CreatePeriodicTaskDto } from './dto/create-periodic-task.dto';
import { UpdatePeriodicTaskDto } from './dto/update-periodic-task.dto';
import { PeriodicTaskFiltersDto } from './dto/periodic-task-filters.dto';
import { LockPeriodicTaskDto } from './dto/lock-periodic-task.dto';
import { PeriodicTaskAccessHelper } from './helpers/periodic-task-access.helper';
import { addDaysToDateString, resolveListWindow } from './helpers/list-window.helper';
import { AUTO_LOCK_NOTE, COMPLETED_STATUS_CODES, OVERDUE_AFTER_DAYS, isPastPeriodEnd } from './helpers/overdue.helper';
import { todayVnStr } from '../../common/utils/date-vn.util';
import { extendedPeriodEndForReopen, isCompletedTask, resolveStatusChecklistGuard } from './helpers/task-status.helper';
import { PeriodicTaskAuditService, PeriodicTaskAuditAction } from './periodic-task-audit.service';
// ⚠️ Notification Phase 2: NotificationsModule là @Global() (mirror
// AuditModule/Customer Phase 3) nên không cần import module - tránh phụ
// thuộc vòng. `EmitInput` re-export để các service con (checklist/customers/
// secondary-assignees) build đúng shape khi gọi `emitTaskNotification()`.
import { NotificationsService, EmitInput } from '../notifications/notifications.service';
import { loadFeedbackSummaries } from './helpers/feedback.helper';
import { markDeletedAssignees } from './helpers/deleted-assignee.helper';
import { buildTaskPatch, snapshotTaskFields } from './helpers/task-patch.helper';

/** Chủ thể gọi request - đúng shape `GetUser()` decorator trả về (xem
 * `JwtStrategy.validate()`), mirror `RequestingUser` ở
 * `PeriodicTaskCustomersService` (Phase 3) - cần đủ `departmentId`/
 * `positionId` để tự tra permission `periodic_tasks.edit_locked` ĐỘC LẬP
 * với scope của `periodic_tasks.edit`/`periodic_tasks.approve` đã tính sẵn
 * ở Controller (Phase 5). */
export interface RequestingUser {
  id: number;
  role: string;
  isRootAdmin?: boolean;
  departmentId?: number | null;
  positionId?: number | null;
}

/**
 * PeriodicTasksService - Phase 1 (PLAN mục 6): Status catalog + Task CRUD cơ
 * bản + RBAC view/create/edit/delete. Liên kết cha-con
 * (`periodic_task_links` - Phase 2), Customer (`periodic_task_customers` -
 * Phase 3), phụ trách phụ (`periodic_task_secondary_assignees` - Phase 4)
 * đều nằm ở service riêng. Khoá/mở khoá (`is_locked`/Phase 5) nằm NGAY
 * trong service này (`lock()`/`unlock()`/`assertEditableWhenLocked()`) vì
 * đụng trực tiếp cột trên chính `periodic_tasks`, không phải bảng con.
 */
@Injectable()
export class PeriodicTasksService {
  constructor(
    @InjectRepository(PeriodicTask)
    private readonly taskRepo: Repository<PeriodicTask>,
    @InjectRepository(PeriodicTaskStatus)
    private readonly statusRepo: Repository<PeriodicTaskStatus>,
    @InjectRepository(User)
    private readonly userRepo: Repository<User>,
    @InjectRepository(Department)
    private readonly departmentRepo: Repository<Department>,
    @InjectRepository(DepartmentManager)
    private readonly departmentManagerRepo: Repository<DepartmentManager>,
    // ⚠️ Notification Phase 2: CHỈ dùng để đọc `secondaryAssigneeIds` làm
    // recipients (xem `getSecondaryAssigneeIds()`) - không ghi gì vào bảng
    // này (ghi/xoá vẫn thuộc `PeriodicTaskSecondaryAssigneesService`).
    @InjectRepository(PeriodicTaskSecondaryAssignee)
    private readonly secondaryAssigneeRepo: Repository<PeriodicTaskSecondaryAssignee>,
    // Guard đổi status <-> checklist (xem `applyStatusChecklistGuard()`): CHỈ đếm + tick/bỏ tick hàng loạt item của
    // CHÍNH Task đang đổi status. CRUD item vẫn thuộc `PeriodicTaskChecklistItemsService` (không inject ngược để
    // tránh phụ thuộc vòng: service đó đã phụ thuộc service này).
    @InjectRepository(PeriodicTaskChecklistItem)
    private readonly checklistRepo: Repository<PeriodicTaskChecklistItem>,
    private readonly permissionsService: PermissionsService,
    private readonly auditService: PeriodicTaskAuditService,
    private readonly notificationsService: NotificationsService,
  ) {}

  private readonly logger = new Logger(PeriodicTasksService.name);

  // ═════════════════ THÔNG BÁO TỰ ĐỘNG (Notification Phase 2) ═════════════════
  // Nguyên tắc mirror Y HỆT Customer Phase 3 (PLAN mục 3): (1) KHÔNG BAO GIỜ
  // làm hỏng nghiệp vụ chính - mọi đoạn chuẩn bị thông báo bọc try/catch +
  // Logger.error; (2) chỉ emit SAU KHI đã ghi DB nghiệp vụ thành công; (3)
  // khi `NOTIFICATIONS_ENABLED` tắt thì KHÔNG thêm bất kỳ query nào vào
  // luồng cũ. Khác Customer ở chỗ đây là "cổng DUY NHẤT" cho CẢ module Task
  // (mirror ý tưởng "1 nguồn áp filter duy nhất" của RBAC nhưng áp cho
  // notification): `PeriodicTaskChecklistItemsService`,
  // `PeriodicTaskCustomersService`, `PeriodicTaskSecondaryAssigneesService`
  // đều đã inject sẵn `PeriodicTasksService` (dùng cho `findOne()`/
  // `assertEditableWhenLocked()`) nên gọi qua 2 hàm public bên dưới thay vì
  // tự inject thêm `NotificationsService` ở 4 file khác nhau.

  /** Pass-through `NotificationsService.emit()` - xem JSDoc ở trên. */
  emitTaskNotification(input: EmitInput): void {
    this.notificationsService.emit(input);
  }

  /**
   * Chạy phần chuẩn bị + `emit()` thông báo trong `waitUntil()` (như
   * `CustomersService.notifySafely()`), nuốt mọi lỗi. Trả về Promise CHỈ để
   * test `await`.
   */
  notifyTaskSafely(label: string, run: () => void | Promise<void>): Promise<void> {
    const task = (async () => {
      try {
        if (!this.notificationsService.isEnabled()) return;
        await run();
      } catch (error) {
        const err = error as Error;
        this.logger.error(`Chuẩn bị thông báo Task thất bại (${label}): ${err?.message}`, err?.stack);
      }
    })();
    try {
      waitUntil(task);
    } catch {
      // Ngoài môi trường Vercel: promise vẫn chạy, không cần waitUntil.
    }
    return task;
  }

  /**
   * `secondaryAssigneeIds` hiện tại của 1 Task - dùng làm
   * `recipients.task.secondaryAssigneeIds` cho các sự kiện gửi tới TOÀN BỘ
   * "stakeholder" (chính + phụ), vd `task.updated`/`task.status_changed`/
   * `task.checklist_changed`/`task.customer_linked`/`task.locked`/
   * `task.deleted`. Trả mảng rỗng ngay khi tắt flag - không tốn query.
   */
  async getSecondaryAssigneeIds(taskId: number): Promise<number[]> {
    if (!this.notificationsService.isEnabled()) return [];
    const rows = await this.secondaryAssigneeRepo.find({
      where: { taskId },
      select: { userId: true },
    });
    return rows.map((r) => r.userId);
  }

  /**
   * Trạng thái mặc định khi tạo Task không truyền `statusId` - dùng đúng
   * status hệ thống `code='not_started'` seed sẵn ở
   * `CreatePeriodicTaskStatuses1781900000000`.
   */
  /**
   * Trạng thái mặc định khi tạo Task không truyền `statusId` - dùng đúng
   * status hệ thống `code='not_started'` seed sẵn ở
   * `CreatePeriodicTaskStatuses1781900000000`.
   *
   * ⚠️ Trả về CẢ ENTITY (không chỉ `id` như bản cũ `getDefaultStatusId()`) -
   * cần đủ `name`/`color` để dựng audit snapshot "Tạo mới" đọc được ngay
   * (xem `buildAuditSnapshot()` + mục cải tiến audit log bên dưới), tránh
   * phải query lại lần 2.
   */
  private async getDefaultStatus(): Promise<PeriodicTaskStatus> {
    const defaultStatus = await this.statusRepo.findOne({ where: { code: 'not_started' } });
    if (!defaultStatus) {
      throw new BadRequestException(
        'Không tìm thấy trạng thái mặc định "not_started" - hệ thống Trạng thái công việc định kỳ chưa được khởi tạo đúng',
      );
    }
    return defaultStatus;
  }

  /**
   * ⚠️ Trả về CẢ ENTITY (trước đây `Promise<void>`, chỉ ném lỗi nếu không
   * tồn tại) - lý do đổi: cần đủ `name`/`color` của status MỚI để dựng audit
   * snapshot đọc được (xem `buildAuditSnapshot()`) mà KHÔNG cần query lại
   * lần 2 - tái dùng đúng kết quả của lần kiểm tra tồn tại này.
   */
  private async assertStatusExists(statusId: number): Promise<PeriodicTaskStatus> {
    const status = await this.statusRepo.findOne({ where: { id: statusId } });
    if (!status) {
      throw new BadRequestException(`Trạng thái với ID ${statusId} không tồn tại`);
    }
    return status;
  }

  private async assertUserExists(userId: number, fieldLabel: string): Promise<User> {
    const user = await this.userRepo.findOne({ where: { id: userId, isActive: true } });
    if (!user) {
      throw new BadRequestException(`${fieldLabel} với ID ${userId} không tồn tại hoặc đã bị khóa`);
    }
    return user;
  }

  private assertPeriodDatesValid(periodStartDate: string, periodEndDate: string): void {
    if (new Date(periodEndDate) < new Date(periodStartDate)) {
      throw new BadRequestException('periodEndDate không được nhỏ hơn periodStartDate');
    }
  }

  /**
   * ⚠️ CẢI TIẾN AUDIT LOG (báo lỗi thật từ người dùng - trang "Lịch sử Công
   * việc định kỳ" hiển thị "Trạng thái: 2" / "Dữ liệu phức hợp" thay vì tên
   * đọc được): dựng 1 snapshot "sạch" cho `oldData`/`newData` của audit log,
   * THAY THẾ việc trước đây log thẳng `{ ...task }`/`saved` (raw entity).
   *
   * 2 vấn đề gốc rễ của cách làm cũ:
   *  1. Entity `PeriodicTask` có CẢ cột FK thô (`statusId`/`primaryAssigneeId`/
   *     `departmentId`) LẪN object quan hệ (`status`/`primaryAssignee`/
   *     `department`) - spread `{ ...task }` đưa CẢ 2 vào snapshot, khiến
   *     FE hiển thị 2 dòng "Trạng thái" trùng nhau (1 dòng đọc được, 1 dòng
   *     chỉ có số ID thô).
   *  2. Sau khi đổi `statusId`/`primaryAssigneeId`/`departmentId`, code gán
   *     tạm object quan hệ dạng `{ id }` (CỐ Ý - xem comment "BUG THẬT
   *     2026-09-15" ở `update()`, cần thiết để TypeORM ghi đúng FK xuống
   *     DB) - nhưng object rút gọn này mất hết `name`/`color`, nếu log
   *     thẳng vào audit thì FE không có gì để hiển thị ngoài raw object.
   *
   * Hàm này giải quyết CẢ 2: chỉ chọn lọc field có ý nghĩa với end-user,
   * và cho phép truyền `overrides` để dùng ENTITY ĐẦY ĐỦ (đã tự fetch riêng
   * ở `create()`/`update()` - xem `assertStatusExists()`/`assertUserExists()`
   * giờ trả về cả entity) thay vì object rút gọn `{ id }` đang gắn tạm trên
   * `task`/`saved` cho mục đích persist.
   *
   * `createdBy`/`updatedBy` KHÔNG đưa vào đây - luôn TRÙNG với cột "Người
   * thực hiện" mà chính dòng audit log đã hiển thị riêng (`log.user`), đưa
   * vào chỉ gây nhiễu (đã xác nhận qua ảnh chụp màn hình người dùng gửi:
   * dòng "updatedBy: Trống → Dữ liệu phức hợp" không mang thêm thông tin gì).
   */
  private buildAuditSnapshot(
    task: PeriodicTask,
    overrides?: {
      status?: PeriodicTaskStatus | null;
      primaryAssignee?: User | null;
      department?: Department | null;
    },
  ): Record<string, unknown> {
    const status = overrides && 'status' in overrides ? overrides.status : (task.status ?? null);
    const primaryAssignee =
      overrides && 'primaryAssignee' in overrides ? overrides.primaryAssignee : (task.primaryAssignee ?? null);
    const department =
      overrides && 'department' in overrides ? overrides.department : (task.department ?? null);

    return {
      title: task.title,
      description: task.description,
      periodType: task.periodType,
      periodStartDate: task.periodStartDate,
      periodEndDate: task.periodEndDate,
      periodEndTime: task.periodEndTime ? String(task.periodEndTime).slice(0, 5) : null,
      status: status ? { id: status.id, code: status.code, name: status.name, color: status.color } : null,
      primaryAssignee: primaryAssignee ? { id: primaryAssignee.id, name: primaryAssignee.name } : null,
      department: department ? { id: department.id, name: department.name } : null,
      color: task.color,
      isLocked: task.isLocked,
      lockNote: task.lockNote,
      note: task.note,
      productLink: task.productLink,
    };
  }

  /**
   * Lối thoát hiểm ĐỒNG BỘ với `PermissionGuard` (mirror
   * `PeriodicTaskCustomersService.isRootAdmin()`) - CHỈ Root Admin (role=admin
   * VÀ isRootAdmin=true) không bao giờ bị chặn bởi `is_locked`.
   */
  private isRootAdmin(user: RequestingUser): boolean {
    return user.role === Role.ADMIN && !!user.isRootAdmin;
  }

  /**
   * Phase 5 (PLAN mục 2.9): nếu Task đang `is_locked=true`, người sửa PHẢI
   * có thêm permission nhị phân `periodic_tasks.edit_locked` (mặc định chỉ
   * Admin, tự thừa hưởng override 3 tầng Position→Department→Global sẵn có
   * của `role_permissions` - không cần code thêm cơ chế override). Gọi ở
   * TẤT CẢ nơi sửa dữ liệu của/thuộc về 1 Task: `update()` ở đây, và các
   * sub-endpoint con (`PeriodicTaskLinksService.addLink/removeLink`,
   * `PeriodicTaskCustomersService.addCustomers/removeCustomer`,
   * `PeriodicTaskSecondaryAssigneesService.addSecondaryAssignee/
   * removeSecondaryAssignee`) - TRỪ chính `lock()`/`unlock()` bên dưới (2
   * hàm đó dùng permission `periodic_tasks.approve` riêng, KHÔNG bị chặn
   * bởi `edit_locked` - nếu không sẽ không ai unlock được 1 Task đang khoá).
   */
  async assertEditableWhenLocked(task: PeriodicTask, user: RequestingUser): Promise<void> {
    if (!task.isLocked) return;
    if (this.isRootAdmin(user)) return;

    const { allowed } = await this.permissionsService.hasPermission(
      user.role,
      'periodic_tasks.edit_locked',
      user.departmentId,
      user.positionId,
    );
    if (!allowed) {
      throw new ForbiddenException(
        'Công việc đang bị khoá, bạn không có quyền sửa khi đang khoá',
      );
    }
  }

  /**
   * Ghi 1 dòng `periodic_task_status_logs` nếu status ĐÍCH có `isTimeTracked` HOẶC là trạng thái "đã xong"
   * (`isDoneState`) - mốc hoàn thành LUÔN được log, kể cả khi Admin chưa bật "Ghi log giờ" cho status đó, để các case
   * "tạo xong bấm Hoàn thành ngay" / "tạo thẳng ở trạng thái Hoàn thành" vẫn có giờ/phút chính xác.
   * `changedAt` truyền vào để dùng CHUNG mốc với `completed_at` (không lệch vài ms/giây). Dùng `manager.getRepository`
   * để không đổi constructor. Lỗi ghi log chỉ cảnh báo, KHÔNG làm hỏng việc đổi status (log là phụ trợ).
   */
  private async logTimeTrackedStatusChange(
    taskId: number,
    fromStatusId: number | null,
    toStatus: PeriodicTaskStatus,
    userId: number,
    changedAt: Date = new Date(),
  ): Promise<void> {
    if (!toStatus?.isTimeTracked && !toStatus?.isDoneState) return;
    try {
      const repo = this.taskRepo.manager.getRepository(PeriodicTaskStatusLog);
      await repo.save(repo.create({ taskId, fromStatusId, toStatusId: toStatus.id, changedById: userId, changedAt }));
    } catch (err) {
      this.logger.error(`Không ghi được log trạng thái cho Task #${taskId}`, err instanceof Error ? err.stack : String(err));
    }
  }

  /**
   * Gắn `timeLogSummary` {first, last, count} vào từng Task của trang hiện tại (1 truy vấn IN cho cả trang) để FE hiện
   * giờ nhận/làm ngay trong bảng. Chỉ là phần hiển thị phụ -> lỗi chỉ cảnh báo, không làm hỏng danh sách.
   */
  private async attachTimeLogSummary(tasks: PeriodicTask[]): Promise<void> {
    if (!tasks.length) return;
    try {
      const logs = await this.taskRepo.manager
        .getRepository(PeriodicTaskStatusLog)
        .createQueryBuilder('log')
        .leftJoin('log.toStatus', 'toStatus')
        .select(['log.id', 'log.taskId', 'log.changedAt', 'toStatus.name', 'toStatus.color'])
        .where('log.taskId IN (:...ids)', { ids: tasks.map((t) => t.id) })
        .orderBy('log.changedAt', 'ASC')
        .addOrderBy('log.id', 'ASC')
        .getMany();
      const byTask = new Map<number, PeriodicTaskStatusLog[]>();
      for (const l of logs) {
        const arr = byTask.get(l.taskId) ?? [];
        arr.push(l);
        byTask.set(l.taskId, arr);
      }
      const pick = (l: PeriodicTaskStatusLog) => ({
        changedAt: l.changedAt,
        statusName: l.toStatus?.name ?? '',
        statusColor: l.toStatus?.color ?? null,
      });
      for (const t of tasks) {
        const arr = byTask.get(t.id);
        (t as PeriodicTask & { timeLogSummary?: unknown }).timeLogSummary = arr?.length
          ? { first: pick(arr[0]), last: pick(arr[arr.length - 1]), count: arr.length }
          : null;
      }
    } catch (err) {
      this.logger.warn(`Không gắn được timeLogSummary: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  /**
   * Gắn `feedbackCount` + `latestFeedbacks` (N feedback gần nhất) vào từng Task của trang - FE hiện ở cột FEEDBACK.
   * Phần hiển thị phụ -> lỗi chỉ cảnh báo (vd DB chưa chạy migration bảng feedback), không làm hỏng danh sách.
   */
  private async attachFeedbackSummary(tasks: PeriodicTask[]): Promise<void> {
    if (!tasks.length) return;
    try {
      const map = await loadFeedbackSummaries(
        this.taskRepo.manager,
        tasks.map((t) => t.id),
      );
      for (const t of tasks) {
        const s = map.get(t.id);
        Object.assign(t, { feedbackCount: s?.feedbackCount ?? 0, latestFeedbacks: s?.latestFeedbacks ?? [] });
      }
    } catch (err) {
      this.logger.warn(`Không gắn được feedback: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  /** Lịch sử chuyển trạng thái (chỉ các status `is_time_tracked`) của 1 Task, mới nhất trước. Quyền xem = quyền xem Task. */
  async getStatusLogs(id: number, userId: number, userRole: string, scope?: string | null) {
    await this.assertCanView(id, userId, userRole, scope);
    const rows = await this.taskRepo.manager
      .getRepository(PeriodicTaskStatusLog)
      .createQueryBuilder('log')
      .leftJoin('log.fromStatus', 'fromStatus')
      .leftJoin('log.toStatus', 'toStatus')
      .leftJoin('log.changedBy', 'changedBy')
      .select([
        'log.id',
        'log.changedAt',
        'fromStatus.id',
        'fromStatus.name',
        'fromStatus.color',
        'toStatus.id',
        'toStatus.name',
        'toStatus.color',
        'changedBy.id',
        'changedBy.name',
      ])
      .where('log.taskId = :id', { id })
      .orderBy('log.changedAt', 'DESC')
      .addOrderBy('log.id', 'DESC')
      .getMany();
    return rows;
  }

  async create(
    dto: CreatePeriodicTaskDto,
    userId: number,
    options: { role?: string; scope?: string | null } = {},
  ): Promise<PeriodicTask> {
    this.assertPeriodDatesValid(dto.periodStartDate, dto.periodEndDate);

    const primaryAssignee = await this.assertUserExists(dto.primaryAssigneeId, 'Người phụ trách chính');

    // Luôn lấy CẢ ENTITY status (không chỉ id) - dùng thẳng cho cả cột FK
    // lẫn audit snapshot "Tạo mới", tránh phải query lại lần 2 (xem
    // `buildAuditSnapshot()`).
    const status = dto.statusId ? await this.assertStatusExists(dto.statusId) : await this.getDefaultStatus();

    // Auto-fill departmentId từ phòng ban của primaryAssignee lúc tạo nếu
    // không truyền - CHỈ là giá trị khởi tạo, sửa tự do sau đó (PLAN mục 2.10).
    const departmentId = dto.departmentId ?? primaryAssignee.departmentId ?? null;

    // Scope `department` của periodic_tasks.create: người phụ trách chính VÀ phòng ban Task đều phải thuộc phòng ban mình quản lý.
    const allowedDeptIds = await this.getAssignableDepartmentIds(userId, options.role ?? '', options.scope);
    this.assertDepartmentAssignable(primaryAssignee.departmentId, allowedDeptIds, 'Người phụ trách chính');
    this.assertDepartmentAssignable(departmentId, allowedDeptIds, 'Phòng ban của Công việc');

    const department =
      departmentId != null ? await this.departmentRepo.findOne({ where: { id: departmentId } }) : null;

    const task = this.taskRepo.create({
      title: dto.title,
      description: dto.description ?? null,
      periodType: dto.periodType,
      periodStartDate: dto.periodStartDate,
      periodEndDate: dto.periodEndDate,
      // Bỏ trống giờ -> mặc định 23:59 (đã chốt). `created_at` tự lấy giờ tạo (CreateDateColumn).
      periodEndTime: `${dto.periodEndTime ?? '23:59'}:00`,
      statusId: status.id,
      // Tạo thẳng vào trạng thái "đã xong" -> mốc hoàn thành = lúc tạo.
      completedAt: status.isDoneState ? new Date() : null,
      primaryAssigneeId: dto.primaryAssigneeId,
      departmentId,
      createdById: userId,
      note: dto.note ?? null,
      productLink: dto.productLink?.trim() || null,
      color: dto.color ?? null,
    });

    const saved = await this.taskRepo.save(task);

    // Tạo thẳng vào status có `is_time_tracked` / trạng thái "đã xong" -> ghi mốc đầu tiên (from = null),
    // dùng đúng mốc `completedAt` (nếu có) để log và cột Tình trạng hiện cùng 1 giờ.
    await this.logTimeTrackedStatusChange(saved.id, null, status, userId, saved.completedAt ?? saved.createdAt ?? new Date());

    // Phase 7 (PLAN mục 2.6): audit log `created`, gọi SAU khi có `saved.id`
    // thật (fire-and-forget, không chặn response - xem JSDoc `logActionAsync`).
    // Dùng `buildAuditSnapshot()` + entity đầy đủ vừa fetch ở trên (KHÔNG
    // log thẳng `saved` - `saved` chỉ có `statusId`/`primaryAssigneeId`/
    // `departmentId` dạng số, không có tên/màu để FE hiển thị - xem JSDoc
    // `buildAuditSnapshot`).
    this.auditService.logActionAsync(
      saved.id,
      userId,
      PeriodicTaskAuditAction.CREATED,
      null,
      this.buildAuditSnapshot(saved, { status, primaryAssignee, department }),
    );

    // Notification Phase 2 (PLAN mục 4.4): chỉ báo cho phụ trách chính -
    // `emit()` tự loại nếu actor (người tạo) trùng chính người phụ trách.
    void this.notifyTaskSafely('created', () =>
      this.emitTaskNotification({
        type: 'task.created',
        actorId: userId,
        entity: { type: 'periodic_task', id: saved.id },
        entityName: saved.title,
        recipients: { task: { primaryAssigneeId: saved.primaryAssigneeId } },
      }),
    );

    return saved;
  }

  /**
   * [PERF - badge sidebar] Đếm Task MÀ `assigneeId` PHỤ TRÁCH (chính HOẶC phụ)
   * theo `status.code`, trong TUẦN NÀY (cùng khoảng mặc định + cùng scope với
   * `findAll()` khi FE không truyền dateFrom/dateTo) - 1 query `GROUP BY`, thay
   * cho việc gọi `findAll(limit=1)` (5 join + hydrate + 2 query) cho TỪNG status
   * chỉ để lấy `total`. Code không có Task nào -> 0.
   */
  async countAssignedByStatusCodes(
    assigneeId: number,
    codes: string[],
    userId: number,
    userRole: string,
    scope?: string | null,
  ): Promise<Record<string, number>> {
    const result: Record<string, number> = {};
    for (const code of codes) result[code] = 0;
    if (codes.length === 0) return result;

    const dateWindow = resolveListWindow({});

    const qb = this.taskRepo
      .createQueryBuilder('task')
      .innerJoin('task.status', 'status')
      .select('status.code', 'code')
      .addSelect('COUNT(*)', 'cnt')
      .where('task.deletedAt IS NULL')
      .andWhere('status.code IN (:...statusCodes)', { statusCodes: codes });

    PeriodicTaskAccessHelper.applyViewFilter(qb, userId, userRole, scope);

    if (dateWindow.dateFrom) {
      qb.andWhere('task.periodEndDate >= :dateFrom', { dateFrom: dateWindow.dateFrom });
    }
    if (dateWindow.dateTo) {
      qb.andWhere('task.periodStartDate <= :dateTo', { dateTo: dateWindow.dateTo });
    }
    // Cùng nhánh `assigneeId` của findAll(): Phụ trách CHÍNH hoặc PHỤ.
    qb.andWhere(
      '(task.primaryAssigneeId = :filterAssigneeId OR ' +
      'task.id IN (SELECT psa2.task_id FROM periodic_task_secondary_assignees psa2 WHERE psa2.user_id = :filterAssigneeId))',
      { filterAssigneeId: assigneeId },
    );

    const rows = await qb.groupBy('status.code').getRawMany<{ code: string; cnt: string | number }>();
    for (const r of rows) result[r.code] = Number(r.cnt);
    return result;
  }

  /**
   * [PERF] Toàn bộ điều kiện lọc của danh sách, dùng CHUNG cho truy vấn dữ liệu (đủ join) và truy vấn COUNT (nhẹ).
   * Yêu cầu `qb` có alias `task`; khi `overdueOnly` thì cần thêm alias `status` (đã join).
   */
  private applyListFilters(
    qb: SelectQueryBuilder<PeriodicTask>,
    filters: PeriodicTaskFiltersDto,
    dateWindow: { dateFrom?: string | null; dateTo?: string | null },
    userId: number,
    userRole: string,
    scope?: string | null,
  ): void {
    const { periodType, periodStartDate, statusId, primaryAssigneeId, assigneeId, secondaryAssigneeId, departmentId, search, overdueOnly } = filters;

    PeriodicTaskAccessHelper.applyViewFilter(qb, userId, userRole, scope);

    // Khớp CHÍNH XÁC 1 kỳ (PLAN mục 2.11).
    if (periodType) {
      qb.andWhere('task.periodType = :periodType', { periodType });
    }
    if (periodStartDate) {
      qb.andWhere('task.periodStartDate = :periodStartDate', { periodStartDate });
    }

    // Khớp theo KHOẢNG (range, overlap) - kết hợp AND được với điều kiện trên.
    if (dateWindow.dateFrom) {
      qb.andWhere('task.periodEndDate >= :dateFrom', { dateFrom: dateWindow.dateFrom });
    }
    if (dateWindow.dateTo) {
      qb.andWhere('task.periodStartDate <= :dateTo', { dateTo: dateWindow.dateTo });
    }

    if (statusId) {
      qb.andWhere('task.statusId = :statusId', { statusId });
    }
    if (primaryAssigneeId) {
      qb.andWhere('task.primaryAssigneeId = :primaryAssigneeId', { primaryAssigneeId });
    }
    // "Phụ trách" = chính HOẶC phụ (cùng subquery với `applyViewFilter` nhánh own).
    if (assigneeId) {
      qb.andWhere(
        '(task.primaryAssigneeId = :filterAssigneeId OR ' +
        'task.id IN (SELECT psa2.task_id FROM periodic_task_secondary_assignees psa2 WHERE psa2.user_id = :filterAssigneeId))',
        { filterAssigneeId: assigneeId },
      );
    }
    // "Phụ trách PHỤ" riêng (tách khỏi assigneeId chính+phụ). Kết hợp AND với primaryAssigneeId.
    if (secondaryAssigneeId) {
      qb.andWhere(
        'task.id IN (SELECT psa3.task_id FROM periodic_task_secondary_assignees psa3 WHERE psa3.user_id = :filterSecondaryAssigneeId)',
        { filterSecondaryAssigneeId: secondaryAssigneeId },
      );
    }
    if (departmentId) {
      qb.andWhere('task.departmentId = :departmentId', { departmentId });
    }
    if (search) {
      qb.andWhere('task.title LIKE :search', { search: `%${search}%` });
    }
    // "Chỉ Task quá hạn" - khớp cờ Quá hạn ở FE (`isTaskOverdue` || `isManualOverdueActive`): CHƯA xong và
    // (đủ OVERDUE_AFTER_DAYS ngày sau hạn kỳ HOẶC có dấu quá hạn + đã qua hạn kỳ). Lọc ở BE để total/phân trang đúng.
    if (overdueOnly) {
      const today = todayVnStr();
      qb.andWhere(
        '(task.periodEndDate <= :overdueCutoff OR (task.overdueMarkedAt IS NOT NULL AND task.periodEndDate < :overdueToday))',
        { overdueCutoff: addDaysToDateString(today, -OVERDUE_AFTER_DAYS), overdueToday: today },
      );
      qb.andWhere('(status.code IS NULL OR status.code NOT IN (:...overdueDoneCodes))', { overdueDoneCodes: [...COMPLETED_STATUS_CODES] });
      qb.andWhere('(status.isDoneState IS NULL OR status.isDoneState = :overdueNotDone)', { overdueNotDone: 0 });
      // Chỉ trạng thái bật toggle "Tính là hết hạn nếu quá Deadline" (khớp cờ Quá hạn ở FE `isOverdueTracked`).
      qb.andWhere('status.isOverdueTracked = :overdueTracked', { overdueTracked: 1 });
    }
  }

  async findAll(filters: PeriodicTaskFiltersDto, userId: number, userRole: string, scope?: string | null) {
    const {
      page = 1,
      limit = 20,
      periodType,
      periodStartDate,
      dateFrom,
      dateTo,
      statusId,
      primaryAssigneeId,
      assigneeId,
      secondaryAssigneeId,
      departmentId,
      search,
      overdueOnly,
    } = filters;

    // KHÔNG BAO GIỜ tải toàn bộ: luôn có khoảng ngày (mặc định Tuần này, tối đa
    // 93 ngày) - xem `list-window.helper.ts`.
    const dateWindow = resolveListWindow({ periodStartDate, dateFrom, dateTo });

    // [AGENT] OLD CODE (giữ để rollback): 3 quan hệ User dùng leftJoinAndSelect -> tải ~25 cột User x 3 join x tối đa
    // 100 dòng và trả hết ra JSON (email, phone, số dư phép...). FE danh sách chỉ đọc `id` + `name`.
    //   .leftJoinAndSelect('task.primaryAssignee', 'primaryAssignee')
    //   .leftJoinAndSelect('task.createdBy', 'createdBy')
    //   .leftJoinAndSelect('task.updatedBy', 'updatedBy')
    // `.withDeleted()` PHẢI gọi TRƯỚC các leftJoin (TypeORM đọc cờ lúc join): nếu không, User đã xoá mềm bị loại khỏi JOIN
    // -> mất tên (FE rơi về `#id`). Task đã xoá mềm vẫn bị loại bởi `task.deletedAt IS NULL` ở dưới.
    const qb = this.taskRepo
      .createQueryBuilder('task')
      .withDeleted()
      .leftJoinAndSelect('task.status', 'status')
      .leftJoin('task.primaryAssignee', 'primaryAssignee')
      .leftJoinAndSelect('task.department', 'department')
      .leftJoin('task.createdBy', 'createdBy')
      .leftJoin('task.updatedBy', 'updatedBy')
      .addSelect([
        'primaryAssignee.id',
        'primaryAssignee.name',
        'primaryAssignee.deletedAt',
        'createdBy.id',
        'createdBy.name',
        'updatedBy.id',
        'updatedBy.name',
      ])
      .where('task.deletedAt IS NULL');

    this.applyListFilters(qb, filters, dateWindow, userId, userRole, scope);

    qb.orderBy('task.periodStartDate', 'DESC').addOrderBy('task.id', 'DESC');
    qb.offset((page - 1) * limit).limit(limit);

    // [AGENT] OLD CODE (giữ để rollback): const [data, total] = await qb.getManyAndCount();
    // NEW (PLAN_CPU_OPTIMIZATION_ROUND2 - Mục 3B.4): getManyAndCount luôn chạy thêm 1 truy vấn COUNT (cùng 5 join).
    // Khi trang trả về ÍT HƠN `limit` dòng thì tổng đã biết chính xác (không cần COUNT) -> bỏ truy vấn thừa.
    // Kết quả `total` GIỐNG HỆT trước đây; chỉ chạy COUNT khi trang đầy (có thể còn trang sau) hoặc trang rỗng ở page > 1.
    const timing = process.env.CPU_TIMING === 'true';
    const t0 = timing ? Date.now() : 0;
    const data = await qb.getMany();
    markDeletedAssignees(data);
    await Promise.all([this.attachTimeLogSummary(data), this.attachFeedbackSummary(data)]);
    const t1 = timing ? Date.now() : 0;
    const offset = (page - 1) * limit;
    let total: number;
    let countSkipped = false;
    if (data.length > 0 && data.length < limit) {
      total = offset + data.length;
      countSkipped = true;
    } else if (data.length === 0 && page === 1) {
      total = 0;
      countSkipped = true;
    } else {
      // [PERF] COUNT không cần 5 join (toàn LEFT JOIN many-to-one, không đổi số dòng) - chỉ join `status` khi lọc quá hạn.
      // [AGENT] OLD CODE (giữ để rollback): total = await qb.getCount();
      const countQb = this.taskRepo.createQueryBuilder('task').where('task.deletedAt IS NULL');
      if (filters.overdueOnly) countQb.leftJoin('task.status', 'status');
      this.applyListFilters(countQb, filters, dateWindow, userId, userRole, scope);
      total = await countQb.getCount();
    }
    if (timing) {
      this.logger.log(
        `[PT-List] select=${t1 - t0}ms count=${countSkipped ? 'skipped' : `${Date.now() - t1}ms`} rows=${data.length} limit=${limit} page=${page}`,
      );
    }

    // `dateFrom`/`dateTo` trả về = khoảng ĐÃ ÁP THẬT (kể cả khi tự mặc định Tuần này).
    return {
      data,
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
      dateFrom: dateWindow.dateFrom,
      dateTo: dateWindow.dateTo,
    };
  }

  async findOne(id: number, userId: number, userRole: string, scope?: string | null): Promise<PeriodicTask> {
    const qb = this.taskRepo
      .createQueryBuilder('task')
      .withDeleted() // trước các join: giữ tên User đã xoá mềm (xem findAll); Task xoá mềm vẫn bị loại ở `where` dưới
      .leftJoinAndSelect('task.status', 'status')
      // [PERF 14B-2] User chỉ id/name (FE chỉ đọc name; đồng bộ với findAll). OLD CODE (rollback):
      // .leftJoinAndSelect('task.primaryAssignee', 'primaryAssignee')
      // .leftJoinAndSelect('task.createdBy', 'createdBy')
      // .leftJoinAndSelect('task.updatedBy', 'updatedBy')
      .leftJoin('task.primaryAssignee', 'primaryAssignee')
      .leftJoinAndSelect('task.department', 'department')
      .leftJoin('task.createdBy', 'createdBy')
      .leftJoin('task.updatedBy', 'updatedBy')
      .addSelect(['primaryAssignee.id', 'primaryAssignee.name', 'primaryAssignee.deletedAt', 'createdBy.id', 'createdBy.name', 'updatedBy.id', 'updatedBy.name'])
      .where('task.id = :id', { id })
      .andWhere('task.deletedAt IS NULL');

    PeriodicTaskAccessHelper.applyViewFilter(qb, userId, userRole, scope);

    const task = await qb.getOne();
    if (!task) {
      throw new NotFoundException(`Không tìm thấy Công việc định kỳ với ID ${id}`);
    }
    return task;
  }

  /**
   * [PERF 14B-2] Bản NHẸ của `findOne()` cho thao tác GHI cần `save(task)` rồi trả về
   * (`lock`/`unlock`/`markOverdue`/`unmarkOverdue`/`remove`). Các luồng đó chỉ đọc cột Task
   * (`title`, `periodEndDate`, `overdue*`, `createdById`, `primaryAssigneeId`...) + `status`
   * (`isCompletedTask`: code/isDoneState) - KHÔNG đọc `createdBy`/`updatedBy`/`primaryAssignee`
   * dạng object, nên không join User. `forAuditSnapshot=true` (chỉ `remove`) thêm
   * `primaryAssignee` (id,name) + `department` vì `buildAuditSnapshot()` ghi 2 object đó.
   * Cùng cổng gác scope (`applyViewFilter`) và cùng 404 như `findOne()`.
   * FE các mutation này chỉ invalidate query, không dùng body trả về.
   */
  private async findForMutation(
    id: number,
    userId: number,
    userRole: string,
    scope?: string | null,
    opts?: { forAuditSnapshot?: boolean },
  ): Promise<PeriodicTask> {
    const qb = this.taskRepo.createQueryBuilder('task').leftJoinAndSelect('task.status', 'status');
    if (opts?.forAuditSnapshot) {
      qb.leftJoin('task.primaryAssignee', 'primaryAssignee')
        .addSelect(['primaryAssignee.id', 'primaryAssignee.name'])
        .leftJoinAndSelect('task.department', 'department');
    }
    qb.where('task.id = :id', { id }).andWhere('task.deletedAt IS NULL');

    PeriodicTaskAccessHelper.applyViewFilter(qb, userId, userRole, scope);

    const task = await qb.getOne();
    if (!task) {
      throw new NotFoundException(`Không tìm thấy Công việc định kỳ với ID ${id}`);
    }
    return task;
  }

  /**
   * Cổng gác XEM siêu nhẹ - CHỈ kiểm tra Task tồn tại + nằm trong phạm vi scope
   * (404 nếu không), KHÔNG join/hydrate status/assignee/department/createdBy/
   * updatedBy như `findOne()`. Dùng cho các endpoint đọc dữ liệu con hay gọi
   * (vd phân trang Checklist) - chỉ cần biết "được xem hay không".
   */
  async assertCanView(id: number, userId: number, userRole: string, scope?: string | null): Promise<void> {
    const qb = this.taskRepo
      .createQueryBuilder('task')
      .select('task.id')
      .where('task.id = :id', { id })
      .andWhere('task.deletedAt IS NULL');

    PeriodicTaskAccessHelper.applyViewFilter(qb, userId, userRole, scope);

    const found = await qb.getOne();
    if (!found) {
      throw new NotFoundException(`Không tìm thấy Công việc định kỳ với ID ${id}`);
    }
  }

  /**
   * [PERF] Bản NHẸ của `findOne()` cho các thao tác GHI checklist (thêm/sửa/xoá/di chuyển/sắp xếp).
   * Các luồng đó chỉ cần: `id`, `title`, `isLocked`, `statusId`, `primaryAssigneeId`, `periodEndDate` + `status`
   * (code/isDoneState) cho Guard tick/reopen và nội dung thông báo. `findOne()` cũ join thêm
   * primaryAssignee/department/createdBy/updatedBy và hydrate 3 entity User (~25 cột) mà không ai dùng.
   * Cùng cổng gác scope (`applyViewFilter`) và cùng 404 như `findOne()`. KHÔNG dùng khi cần trả Task về FE.
   */
  async findForChecklist(id: number, userId: number, userRole: string, scope?: string | null): Promise<PeriodicTask> {
    const qb = this.taskRepo
      .createQueryBuilder('task')
      .leftJoin('task.status', 'status')
      .select(['task.id', 'task.title', 'task.isLocked', 'task.statusId', 'task.primaryAssigneeId', 'task.periodEndDate', 'task.periodType'])
      .addSelect(['status.id', 'status.code', 'status.name', 'status.isDoneState'])
      .where('task.id = :id', { id })
      .andWhere('task.deletedAt IS NULL');

    PeriodicTaskAccessHelper.applyViewFilter(qb, userId, userRole, scope);

    const task = await qb.getOne();
    if (!task) {
      throw new NotFoundException(`Không tìm thấy Công việc định kỳ với ID ${id}`);
    }
    return task;
  }

  /**
   * [PERF] Cổng gác XEM + đếm checklist (total/done của item thật) trong ĐÚNG 1 truy vấn (thay cho
   * `assertCanView()` + `getSummary()` = 2 truy vấn). Aggregate không GROUP BY nên luôn trả 1 dòng;
   * `found` = 0 nghĩa là Task không tồn tại/đã xoá/ngoài scope -> 404 (giống `assertCanView()`).
   */
  async getChecklistSummaryForView(
    id: number,
    userId: number,
    userRole: string,
    scope?: string | null,
  ): Promise<{ total: number; done: number }> {
    const qb = this.taskRepo
      .createQueryBuilder('task')
      .leftJoin('periodic_task_checklist_items', 'item', 'item.task_id = task.id')
      .select('COUNT(DISTINCT task.id)', 'found')
      .addSelect('COUNT(item.id)', 'total')
      .addSelect('SUM(CASE WHEN item.is_done = 1 THEN 1 ELSE 0 END)', 'done')
      .where('task.id = :id', { id })
      .andWhere('task.deletedAt IS NULL');

    PeriodicTaskAccessHelper.applyViewFilter(qb, userId, userRole, scope);

    const row = await qb.getRawOne<{ found: number | string | null; total: number | string | null; done: number | string | null }>();
    if (!Number(row?.found ?? 0)) {
      throw new NotFoundException(`Không tìm thấy Công việc định kỳ với ID ${id}`);
    }
    return { total: Number(row?.total ?? 0), done: Number(row?.done ?? 0) };
  }

  /**
   * Đổi status Task theo `code` cho Guard checklist: BE ép ngay trong request tick/thêm checklist
   * (không để FE gọi PATCH thứ 2 dễ hỏng làm Task kẹt To-do dù checklist đã tick). Đi qua ĐÚNG `update()`
   * nên vẫn đủ: kiểm tra khoá, audit `status_changed`, notification, tự gỡ dấu/khoá quá hạn.
   * `extendPeriodEndToToday`: mở lại Task đã xong mà kỳ đã qua -> kéo `period_end_date` tới hôm nay.
   * Không có status mang `code` -> 400 (caller gọi hàm này TRƯỚC khi ghi checklist nên checklist chưa đổi).
   */
  async changeStatusByCode(
    task: PeriodicTask,
    code: string,
    user: RequestingUser,
    scope?: string | null,
    options: { extendPeriodEndToToday?: boolean } = {},
  ): Promise<PeriodicTask> {
    const status = await this.statusRepo.findOne({ where: { code } });
    if (!status) {
      throw new BadRequestException(`Không tìm thấy trạng thái "${code}" - vui lòng đổi trạng thái Task thủ công`);
    }
    const dto: UpdatePeriodicTaskDto = { statusId: status.id };
    if (options.extendPeriodEndToToday) {
      const extended = extendedPeriodEndForReopen(task.periodEndDate, todayVnStr());
      if (extended) dto.periodEndDate = extended;
    }
    // Bỏ qua Guard checklist: luồng này do CHÍNH Guard tick/thêm checklist gọi (người dùng đã xác nhận ở đó, và
    // đổi status chạy TRƯỚC khi lưu tick nên checklist chưa phản ánh trạng thái cuối).
    return this.update(task.id, dto, user, scope, { skipChecklistGuard: true });
  }

  /**
   * Guard đổi status <-> checklist (xem `resolveStatusChecklistGuard`). Gọi trong `update()` SAU khi mọi kiểm tra
   * đã qua và TRƯỚC khi lưu Task:
   *  - Không cần Guard -> không làm gì.
   *  - Cần Guard mà FE chưa xác nhận (thiếu/sai `checklistSync`) -> 409 `CHECKLIST_GUARD` kèm số liệu, Task KHÔNG đổi.
   *  - Đã xác nhận -> tick/bỏ tick hàng loạt item rồi để `update()` lưu status. Tick TRƯỚC khi lưu Task: nếu lưu Task
   *    lỗi thì thử lại sẽ không còn gì để hỏi (tự lành), không bao giờ kẹt Task xong mà checklist vẫn trống.
   * Chỉ tác động checklist item thật của Task; Task con liên kết (Phase 9) có status riêng nên KHÔNG bị ép đổi.
   */
  private async applyStatusChecklistGuard(
    task: PeriodicTask,
    beforeStatus: PeriodicTaskStatus | null,
    target: PeriodicTaskStatus,
    sync: string | undefined,
    user: RequestingUser,
  ): Promise<void> {
    const row = await this.checklistRepo
      .createQueryBuilder('item')
      .select('COUNT(item.id)', 'total')
      .addSelect('SUM(CASE WHEN item.is_done = 1 THEN 1 ELSE 0 END)', 'done')
      .where('item.task_id = :taskId', { taskId: task.id })
      .getRawOne<{ total: number | string | null; done: number | string | null }>();
    const total = Number(row?.total ?? 0);
    const done = Number(row?.done ?? 0);

    const guard = resolveStatusChecklistGuard({ current: beforeStatus, target, total, done });
    if (!guard) return;

    if (sync !== guard.sync) {
      throw new ConflictException({
        code: 'CHECKLIST_GUARD',
        guard: guard.kind,
        sync: guard.sync,
        total,
        done,
        targetStatusName: target.name,
        message:
          guard.kind === 'complete'
            ? `Còn ${guard.undone}/${total} checklist chưa tick - cần xác nhận hoàn thành Task`
            : `Đã có ${guard.ticked}/${total} checklist được tick - cần xác nhận trước khi đưa Task về To-do`,
      });
    }

    const isDone = guard.kind === 'complete';
    await this.checklistRepo.update({ taskId: task.id, isDone: !isDone }, { isDone });
    this.auditService.logActionAsync(
      task.id,
      user.id,
      PeriodicTaskAuditAction.CHECKLIST_ITEMS_SYNCED,
      { total, done },
      { total, done: isDone ? total : 0, sync: guard.sync, toStatus: target.name },
    );
  }

  /**
   * ⚠️ Nguyên tắc "1 cổng gác" (đúng PLAN mục 5): PATCH luôn gọi findOne()
   * (đã áp `PeriodicTaskAccessHelper.applyViewFilter`) TRƯỚC khi sửa - Task
   * ngoài phạm vi scope sẽ tự 404 trước khi kịp chạm bước update, không cần
   * thêm 1 bộ điều kiện "canUpdate" riêng dễ lệch khỏi applyViewFilter.
   *
   * Phase 5: sau cổng gác scope, kiểm tra THÊM `assertEditableWhenLocked()`
   * - Task đang khoá mà thiếu `periodic_tasks.edit_locked` -> 403, ÁP DỤNG
   * cho MỌI field kể cả đổi `statusId`/`departmentId`/`primaryAssigneeId`
   * (PLAN mục 6 Phase 5, spec bắt buộc).
   */
  async update(
    id: number,
    dto: UpdatePeriodicTaskDto,
    user: RequestingUser,
    scope?: string | null,
    options: { skipChecklistGuard?: boolean } = {},
  ): Promise<PeriodicTask> {
    const task = await this.findOne(id, user.id, user.role, scope);
    await this.assertEditableWhenLocked(task, user);

    // Phase 7 (PLAN mục 2.6): chụp lại snapshot TRƯỚC khi mutate để có
    // `oldData` đúng cho audit log. Giữ RIÊNG `beforeStatusId`/
    // `beforePrimaryAssigneeId` (để so sánh đổi/không đổi bên dưới - vẫn cần
    // giá trị SỐ thô cho phép so sánh `!==` đơn giản) tách khỏi `before` (bản
    // ĐỌC ĐƯỢC dùng để ghi log - xem `buildAuditSnapshot()`).
    const beforeStatusId = task.statusId;
    const beforeStatus = task.status ?? null; // chụp TRƯỚC khi `task.status` bị ghi đè bằng `{ id }` bên dưới
    const beforePrimaryAssigneeId = task.primaryAssigneeId;
    const beforeDepartmentId = task.departmentId ?? null;
    const before = this.buildAuditSnapshot(task);
    // Giá trị THÔ các cột ghi được - để cuối hàm chỉ lưu đúng cột request này đổi (xem `buildTaskPatch`).
    const beforeFields = snapshotTaskFields(task);

    // Giữ sẵn entity ĐẦY ĐỦ (name/color/...) của status/primaryAssignee/
    // department cho audit "after" - mặc định = giá trị hiện có trên `task`
    // (đã load đủ qua `findOne()`), CHỈ ghi đè khi field đó thật sự đổi bên
    // dưới (xem từng nhánh `if`).
    let newStatus: PeriodicTaskStatus | null = task.status ?? null;
    let newPrimaryAssignee: User | null = task.primaryAssignee ?? null;
    let newDepartment: Department | null = task.department ?? null;

    if (dto.periodStartDate !== undefined || dto.periodEndDate !== undefined) {
      this.assertPeriodDatesValid(
        dto.periodStartDate ?? task.periodStartDate,
        dto.periodEndDate ?? task.periodEndDate,
      );
    }

    // Scope `department` của periodic_tasks.edit: CHỈ kiểm khi giá trị THẬT SỰ đổi (gửi lại giá trị cũ không bị chặn).
    const allowedDeptIds = await this.getAssignableDepartmentIds(user.id, user.role, scope);

    if (dto.primaryAssigneeId !== undefined) {
      newPrimaryAssignee = await this.assertUserExists(dto.primaryAssigneeId, 'Người phụ trách chính');
      if (dto.primaryAssigneeId !== task.primaryAssigneeId) {
        this.assertDepartmentAssignable(newPrimaryAssignee.departmentId, allowedDeptIds, 'Người phụ trách chính');
      }
      task.primaryAssigneeId = dto.primaryAssigneeId;
      // BUG THẬT (2026-09-15, xem WORKFLOW_LOG): `findOne()` gọi
      // `leftJoinAndSelect` nên `task.primaryAssignee` (relation) đã có
      // sẵn trong bộ nhớ, trỏ tới Entity CŨ - nếu chỉ đổi cột FK
      // `primaryAssigneeId` mà không đổi luôn `primaryAssignee`, TypeORM
      // `.save()` ưu tiên relation object đã load, khiến FK không thực sự
      // được ghi xuống DB (xem SKILL_NESTJS_BACKEND.md mục 13, "TypeORM
      // Relation Precedence in Update"). Set relation bằng object rút gọn
      // `{ id }` để đồng bộ với cột FK vừa đổi - vẫn giữ nguyên fix này
      // (bắt buộc cho persist), entity ĐẦY ĐỦ ở `newPrimaryAssignee` phía
      // trên CHỈ dùng cho audit log, không gán vào `task`.
      task.primaryAssignee = { id: dto.primaryAssigneeId } as User;
    }

    if (dto.statusId !== undefined) {
      newStatus = await this.assertStatusExists(dto.statusId);
      // Guard checklist: ném 409 TRƯỚC khi gán gì lên `task` (Task giữ nguyên nếu người dùng chưa xác nhận).
      if (!options.skipChecklistGuard && dto.statusId !== beforeStatusId) {
        await this.applyStatusChecklistGuard(task, beforeStatus, newStatus, dto.checklistSync, user);
      }
      task.statusId = dto.statusId;
      // Cùng bug như `primaryAssignee` ở trên - đây chính là nguyên nhân
      // Kanban kéo-thả đổi cột: PATCH trả 200 (object JS trong bộ nhớ đã
      // đổi `statusId`) nhưng DB không đổi thật, nên GET lại sau đó (Table/
      // Kanban refetch) vẫn thấy Task ở trạng thái cũ. Tương tự trên: entity
      // đầy đủ nằm ở `newStatus`, `task.status` vẫn chỉ gán `{ id }`.
      task.status = { id: dto.statusId } as PeriodicTaskStatus;
      // Mốc hoàn thành (`completed_at`): chuyển SANG trạng thái "đã xong" từ trạng thái chưa xong -> ghi giờ hiện tại;
      // chuyển sang trạng thái chưa xong (mở lại) -> xoá. Đổi giữa 2 trạng thái đã xong -> giữ mốc đầu (không ghi đè).
      if (dto.statusId !== beforeStatusId) {
        if (!newStatus?.isDoneState) task.completedAt = null;
        else if (!beforeStatus?.isDoneState || !task.completedAt) task.completedAt = new Date();
      }
    }

    // Tự vá dữ liệu cũ: Task ĐANG ở trạng thái "đã xong" mà chưa có `completed_at` (tạo trước khi có mốc hoàn thành)
    // -> lấy thời điểm cập nhật GẦN NHẤT trước lần sửa này (`updated_at`, thiếu thì `created_at`).
    if (newStatus?.isDoneState && !task.completedAt) {
      task.completedAt = task.updatedAt ?? task.createdAt ?? new Date();
    }

    if (dto.title !== undefined) task.title = dto.title;
    if (dto.description !== undefined) task.description = dto.description ?? null;
    if (dto.periodType !== undefined) task.periodType = dto.periodType;
    if (dto.periodStartDate !== undefined) task.periodStartDate = dto.periodStartDate;
    if (dto.periodEndTime !== undefined) task.periodEndTime = `${dto.periodEndTime}:00`;
    if (dto.periodEndDate !== undefined) {
      task.periodEndDate = dto.periodEndDate;
      // Kéo dài kỳ tới hôm nay/tương lai -> dấu "Quá hạn" thủ công không còn ý nghĩa, tự gỡ.
      if (!isPastPeriodEnd(dto.periodEndDate, todayVnStr())) {
        if (task.overdueMarkedAt) {
          task.overdueMarkedAt = null;
          task.overdueMarkedById = null;
        }
        // Khoá TỰ ĐỘNG (quá ân hạn 7 ngày, xem `PeriodicTaskAutoOverdueService`) mất lý do tồn tại khi kỳ
        // được kéo dài -> tự mở. Khoá THỦ CÔNG (có `lockedById`) được giữ nguyên.
        if (task.isLocked && task.lockedById == null && task.lockNote === AUTO_LOCK_NOTE) {
          task.isLocked = false;
          task.lockedAt = null;
          task.lockNote = null;
        }
      }
    }
    // Sửa tự do sau khi tạo, kể cả về null (PLAN mục 2.10) - CHỈ áp dụng khi
    // field THẬT SỰ có mặt trong body (không phải "undefined nghĩa là xoá").
    if (dto.departmentId !== undefined) {
      if (dto.departmentId !== task.departmentId) {
        this.assertDepartmentAssignable(dto.departmentId, allowedDeptIds, 'Phòng ban của Công việc');
      }
      task.departmentId = dto.departmentId;
      task.department = dto.departmentId != null ? ({ id: dto.departmentId } as Department) : null;
      newDepartment =
        dto.departmentId != null ? await this.departmentRepo.findOne({ where: { id: dto.departmentId } }) : null;
    }
    if (dto.note !== undefined) task.note = dto.note ?? null;
    if (dto.productLink !== undefined) task.productLink = dto.productLink?.trim() || null; // '' / null = xoá link
    if (dto.color !== undefined) task.color = dto.color ?? null;

    task.updatedById = user.id;
    task.updatedBy = { id: user.id } as User;

    // [AGENT] OLD CODE (lost update khi 2 request sửa cùng Task): const saved = await this.taskRepo.save(task);
    // `save(task)` ghi lại MỌI cột khác DB -> cột request khác vừa đổi (trạng thái/khoá/dấu quá hạn/tiêu đề) bị ghi đè
    // về giá trị cũ đọc lúc đầu request. Chỉ lưu đúng các cột request này đổi, rồi gộp kết quả vào `task` để trả về.
    const persisted = await this.taskRepo.save(
      buildTaskPatch(task, beforeFields, { updatedById: user.id, updatedBy: { id: user.id } as User }),
    );
    const saved = Object.assign(task, persisted);

    // "Chính khác phụ": đổi Phụ trách chính sang người ĐANG là Phụ trách phụ -> gỡ dòng phụ của chính người đó (trước
    // đây người này thành vừa chính vừa phụ: hiện 2 lần, bị đếm 2 lần ở Hiệu suất). `addSecondaryAssignee()` đã chặn
    // chiều ngược lại. Lỗi dọn dẹp không làm hỏng việc đổi người phụ trách đã lưu.
    if (dto.primaryAssigneeId !== undefined && beforePrimaryAssigneeId !== saved.primaryAssigneeId && saved.primaryAssigneeId != null) {
      try {
        await this.secondaryAssigneeRepo.delete({ taskId: saved.id, userId: saved.primaryAssigneeId });
      } catch (err) {
        this.logger.warn(`Không gỡ được Phụ trách phụ trùng Phụ trách chính (Task #${saved.id}): ${err instanceof Error ? err.message : String(err)}`);
      }
    }

    // Ghi log giờ/phút khi Task CHUYỂN SANG status có `is_time_tracked` hoặc "đã xong" (không ghi nếu status không đổi).
    // Vào "đã xong" từ chưa xong -> dùng đúng mốc `completedAt` vừa đặt để log và cột Tình trạng khớp nhau.
    if (dto.statusId !== undefined && beforeStatusId !== saved.statusId && newStatus) {
      const changedAt = newStatus.isDoneState && !beforeStatus?.isDoneState && saved.completedAt ? saved.completedAt : new Date();
      await this.logTimeTrackedStatusChange(saved.id, beforeStatusId, newStatus, user.id, changedAt);
    }

    // ⚠️ CẢI TIẾN AUDIT LOG (xem JSDoc `buildAuditSnapshot`): dùng snapshot
    // ĐỌC ĐƯỢC (entity đầy đủ đã resolve ở trên qua `newStatus`/
    // `newPrimaryAssignee`/`newDepartment`) thay vì log thẳng `saved` (raw
    // entity, quan hệ vừa đổi chỉ còn `{ id }` sau bug-fix persist ở trên).
    const after = this.buildAuditSnapshot(saved, {
      status: newStatus,
      primaryAssignee: newPrimaryAssignee,
      department: newDepartment,
    });

    // [Cũ - trước khi gộp log] Phase 7 (PLAN mục 2.6): action `updated` chung cho MỌI lần PATCH, cộng
    // thêm 2 action CHUYÊN BIỆT `status_changed`/`primary_assignee_changed`
    // nếu đúng field đó thật sự đổi giá trị (1 lần PATCH có thể ghi nhiều
    // dòng audit nếu đổi cùng lúc nhiều field quan trọng - đúng ý PLAN liệt
    // kê đây là các action TÁCH BIỆT nhau, không phải biến thể của nhau).
    // GỘP LOG (chống trùng + phình DB - xem `audit-diff.util.ts`): dòng `updated` chỉ ghi các trường THẬT SỰ đổi mà
    // chưa có dòng chuyên biệt riêng (`status_changed` / `primary_assignee_changed` bên dưới). Chỉ đổi trạng thái ->
    // CHỈ 1 dòng "Đổi trạng thái" thay vì 2 dòng giống hệt nhau. Không đổi gì -> không ghi.
    const coveredKeys: string[] = [];
    if (dto.statusId !== undefined && beforeStatusId !== saved.statusId) coveredKeys.push('status');
    if (dto.primaryAssigneeId !== undefined && beforePrimaryAssigneeId !== saved.primaryAssigneeId) coveredKeys.push('primaryAssignee');
    const updatedDiff = buildUpdatedAuditDiff(before, after, coveredKeys);
    if (updatedDiff) {
      this.auditService.logActionAsync(saved.id, user.id, PeriodicTaskAuditAction.UPDATED, updatedDiff.oldData, updatedDiff.newData);
    }
    if (dto.statusId !== undefined && beforeStatusId !== saved.statusId) {
      this.auditService.logActionAsync(
        saved.id,
        user.id,
        PeriodicTaskAuditAction.STATUS_CHANGED,
        { status: before.status },
        { status: after.status },
      );
    }
    if (dto.primaryAssigneeId !== undefined && beforePrimaryAssigneeId !== saved.primaryAssigneeId) {
      this.auditService.logActionAsync(
        saved.id,
        user.id,
        PeriodicTaskAuditAction.PRIMARY_ASSIGNEE_CHANGED,
        { primaryAssignee: before.primaryAssignee },
        { primaryAssignee: after.primaryAssignee },
      );
    }

    // Notification Phase 2 (PLAN mục 4.4): 3 event ĐỘC LẬP có thể cùng phát
    // ra từ 1 lần PATCH (đúng tinh thần audit log ở trên - không phải biến
    // thể của nhau). `task.updated` CHỈ báo khi đổi title/kỳ hạn/mô tả (PLAN
    // "chỉ báo khi đổi title, periodStartDate/EndDate, description") - đổi
    // status/phụ trách/phòng ban/note/màu KHÔNG tự động kích `task.updated`
    // (status/phụ trách đã có event riêng; phòng ban/note/màu cố ý im lặng).
    const statusChanged = dto.statusId !== undefined && beforeStatusId !== saved.statusId;
    const primaryChanged = dto.primaryAssigneeId !== undefined && beforePrimaryAssigneeId !== saved.primaryAssigneeId;
    const coreFieldsChanged =
      dto.title !== undefined ||
      dto.periodStartDate !== undefined ||
      dto.periodEndDate !== undefined ||
      dto.description !== undefined;

    // Chuyển phòng ban: người phụ trách CỐ Ý không được báo (PLAN 4.4) - chỉ NGƯỜI GIÁM SÁT phòng cũ lẫn mới.
    const departmentChanged = dto.departmentId !== undefined && beforeDepartmentId !== (saved.departmentId ?? null);
    if (departmentChanged) {
      void this.notifyTaskSafely('department_changed', async () => {
        const ids = [beforeDepartmentId, saved.departmentId].filter((v): v is number => typeof v === 'number');
        const depts = ids.length ? await this.departmentRepo.find({ where: { id: In(ids) }, select: ['id', 'name'] }) : [];
        const nameOf = (id: number | null | undefined) => (id == null ? undefined : depts.find((d) => d.id === id)?.name);
        this.emitTaskNotification({
          type: 'task.department_changed',
          actorId: user.id,
          entity: { type: 'periodic_task', id: saved.id },
          entityName: saved.title,
          recipients: { task: { primaryAssigneeId: saved.primaryAssigneeId, previousDepartmentId: beforeDepartmentId } },
          params: { fromDepartment: nameOf(beforeDepartmentId), toDepartment: nameOf(saved.departmentId) },
        });
      });
    }

    if (statusChanged || primaryChanged || coreFieldsChanged) {
      void this.notifyTaskSafely('update', async () => {
        const entity = { type: 'periodic_task' as const, id: saved.id };
        const entityName = saved.title;

        if (primaryChanged) {
          this.emitTaskNotification({
            type: 'task.primary_changed',
            actorId: user.id,
            entity,
            entityName,
            recipients: {
              newUserIds: saved.primaryAssigneeId != null ? [saved.primaryAssigneeId] : [],
              previousUserIds: beforePrimaryAssigneeId != null ? [beforePrimaryAssigneeId] : [],
            },
          });
        }

        // 2 event còn lại gửi tới TOÀN BỘ stakeholder (chính + phụ) - chỉ
        // query `secondaryAssigneeIds` 1 LẦN, dùng chung cho cả 2 nếu cần.
        if (statusChanged || coreFieldsChanged) {
          const secondaryAssigneeIds = await this.getSecondaryAssigneeIds(saved.id);
          const stakeholders = {
            primaryAssigneeId: saved.primaryAssigneeId,
            secondaryAssigneeIds,
          };

          if (statusChanged) {
            this.emitTaskNotification({
              type: 'task.status_changed',
              actorId: user.id,
              entity,
              entityName,
              recipients: { task: { ...stakeholders, createdById: saved.createdById } },
              params: { toStatus: newStatus?.name },
            });
          }

          if (coreFieldsChanged) {
            this.emitTaskNotification({
              type: 'task.updated',
              actorId: user.id,
              entity,
              entityName,
              recipients: { task: stakeholders },
            });
          }
        }
      });
    }

    return saved;
  }

  /**
   * Phase 5 (PLAN mục 2.9, 6): bật `is_locked` - idempotent, gọi lại nhiều
   * lần kể cả khi đã khoá không lỗi (chỉ ghi đè lại `lockedBy`/`lockedAt`/
   * `lockNote` mới nhất). Dùng CÙNG "1 cổng gác" `findOne()` với `scope` của
   * `periodic_tasks.approve` (đã tính sẵn ở Controller/`PermissionGuard`) -
   * KHÔNG bịa bảng role-pair riêng (PLAN mục 6 Phase 5), tái dùng nguyên cơ
   * chế own/department/all chung của `PeriodicTaskAccessHelper`.
   */
  async lock(
    id: number,
    dto: LockPeriodicTaskDto,
    user: RequestingUser,
    scope?: string | null,
  ): Promise<PeriodicTask> {
    // [AGENT] OLD CODE (Plan CPU 14B-2): const task = await this.findOne(id, user.id, user.role, scope);
    const task = await this.findForMutation(id, user.id, user.role, scope);
    const beforeFields = snapshotTaskFields(task);

    task.isLocked = true;
    task.lockedById = user.id;
    task.lockedAt = new Date();
    task.lockNote = dto.lockNote ?? null;

    // Chỉ ghi các cột khoá - `save(task)` cả entity từng ghi đè ngược trạng thái/tiêu đề... vừa được sửa song song.
    const saved = Object.assign(task, await this.taskRepo.save(buildTaskPatch(task, beforeFields)));

    // Phase 7: ghi log ngay cả khi gọi lại `lock()` trên Task đã khoá sẵn
    // (idempotent theo PLAN mục 2.9) - vẫn là 1 hành động lock thật (có thể
    // đổi `lockNote` mới), không lọc trùng ở tầng audit.
    // ⚠️ CẢI TIẾN: bỏ `lockedById` khỏi snapshot (trước đây log thêm field
    // này) - LUÔN trùng giá trị `user.id` đã hiển thị sẵn ở cột "Người thực
    // hiện" của chính dòng audit log, chỉ gây nhiễu (cùng nguyên tắc đã áp
    // dụng cho `updatedBy`/`createdBy` ở `buildAuditSnapshot()`).
    this.auditService.logActionAsync(
      saved.id,
      user.id,
      PeriodicTaskAuditAction.LOCKED,
      null,
      { lockNote: saved.lockNote },
    );

    // Notification Phase 2: báo cho toàn bộ stakeholder mỗi lần gọi lock()
    // (kể cả gọi lại trên Task đã khoá sẵn - idempotent nhưng vẫn là 1 hành
    // động lock thật, mirror đúng cách audit log không lọc trùng ở trên).
    void this.notifyTaskSafely('locked', async () => {
      const secondaryAssigneeIds = await this.getSecondaryAssigneeIds(saved.id);
      this.emitTaskNotification({
        type: 'task.locked',
        actorId: user.id,
        entity: { type: 'periodic_task', id: saved.id },
        entityName: saved.title,
        recipients: { task: { primaryAssigneeId: saved.primaryAssigneeId, secondaryAssigneeIds } },
      });
    });

    return saved;
  }

  /**
   * Đánh dấu "Quá hạn" THỦ CÔNG (cùng permission/scope `periodic_tasks.approve` với khoá/mở
   * khoá). Điều kiện: Task đã QUA `period_end_date` (giờ VN) và chưa đạt in_review/done.
   * Idempotent - Task đã có dấu thì trả về nguyên trạng (không ghi đè, không audit lặp).
   */
  async markOverdue(id: number, user: RequestingUser, scope?: string | null): Promise<PeriodicTask> {
    // [AGENT] OLD CODE (Plan CPU 14B-2): const task = await this.findOne(id, user.id, user.role, scope);
    const task = await this.findForMutation(id, user.id, user.role, scope);

    if (!isPastPeriodEnd(task.periodEndDate, todayVnStr())) {
      throw new BadRequestException('Chỉ đánh dấu quá hạn được khi Task đã qua ngày kết thúc kỳ (deadline).');
    }
    if (isCompletedTask(task.status)) {
      throw new BadRequestException('Task đã hoàn thành/đang xem xét, không thể đánh dấu quá hạn.');
    }
    // `=== false` (không phải falsy): chỉ chặn khi Admin đã TẮT toggle cho trạng thái này (status thiếu cột = giữ hành vi cũ).
    if (task.status?.isOverdueTracked === false) {
      throw new BadRequestException(`Trạng thái "${task.status.name}" không được tính là quá hạn khi qua Deadline.`);
    }

    // Đã có dấu (thủ công hoặc do hệ thống tự đánh dấu) -> giữ nguyên, không ghi đè người/thời điểm và không ghi audit lặp.
    if (task.overdueMarkedAt != null) return task;

    const beforeFields = snapshotTaskFields(task);
    task.overdueMarkedAt = new Date();
    task.overdueMarkedById = user.id;
    const saved = Object.assign(task, await this.taskRepo.save(buildTaskPatch(task, beforeFields)));

    // Báo người phụ trách (chính + phụ) + người giám sát: Task bị đánh dấu quá hạn.
    void this.notifyTaskSafely('overdue', async () => {
      this.emitTaskNotification({
        type: 'task.overdue',
        actorId: user.id,
        entity: { type: 'periodic_task', id: saved.id },
        entityName: saved.title,
        recipients: {
          task: { primaryAssigneeId: saved.primaryAssigneeId, secondaryAssigneeIds: await this.getSecondaryAssigneeIds(saved.id) },
        },
      });
    });

    this.auditService.logActionAsync(saved.id, user.id, PeriodicTaskAuditAction.OVERDUE_MARKED, null, {
      periodEndDate: saved.periodEndDate,
    });
    return saved;
  }

  /** Gỡ dấu "Quá hạn" thủ công - vd Task được kéo dài kỳ. Idempotent (chưa đánh dấu -> không lỗi). */
  async unmarkOverdue(id: number, user: RequestingUser, scope?: string | null): Promise<PeriodicTask> {
    // [AGENT] OLD CODE (Plan CPU 14B-2): const task = await this.findOne(id, user.id, user.role, scope);
    const task = await this.findForMutation(id, user.id, user.role, scope);
    if (task.overdueMarkedAt == null) return task;

    const beforeFields = snapshotTaskFields(task);
    task.overdueMarkedAt = null;
    task.overdueMarkedById = null;
    const saved = Object.assign(task, await this.taskRepo.save(buildTaskPatch(task, beforeFields)));

    this.auditService.logActionAsync(saved.id, user.id, PeriodicTaskAuditAction.OVERDUE_UNMARKED, null, null);
    return saved;
  }

  /** Tắt `is_locked` - tự do gọi lại bất kỳ lúc nào, không giới hạn số lần
   * lock↔unlock (PLAN mục 2.9), cùng permission `periodic_tasks.approve`. */
  async unlock(id: number, user: RequestingUser, scope?: string | null): Promise<PeriodicTask> {
    // [AGENT] OLD CODE (Plan CPU 14B-2): const task = await this.findOne(id, user.id, user.role, scope);
    const task = await this.findForMutation(id, user.id, user.role, scope);
    const beforeFields = snapshotTaskFields(task);

    task.isLocked = false;
    task.lockedById = null;
    task.lockedAt = null;
    task.lockNote = null;

    const saved = Object.assign(task, await this.taskRepo.save(buildTaskPatch(task, beforeFields)));

    this.auditService.logActionAsync(saved.id, user.id, PeriodicTaskAuditAction.UNLOCKED, null, null);

    void this.notifyTaskSafely('unlocked', async () => {
      const secondaryAssigneeIds = await this.getSecondaryAssigneeIds(saved.id);
      this.emitTaskNotification({
        type: 'task.unlocked',
        actorId: user.id,
        entity: { type: 'periodic_task', id: saved.id },
        entityName: saved.title,
        recipients: { task: { primaryAssigneeId: saved.primaryAssigneeId, secondaryAssigneeIds } },
      });
    });

    return saved;
  }

  /**
   * Xoá mềm THEO SCOPE của `periodic_tasks.delete` (own/department/all - đổi
   * 2026-09-24, trước đây cứng "chỉ Admin"). `findOne()` lọc theo ĐÚNG scope
   * của permission xoá (404 nếu Task nằm ngoài phạm vi), rồi
   * `PeriodicTaskAccessHelper.canDelete()` siết thêm nhánh `own` (chỉ người
   * tạo/Phụ trách chính, không cho Phụ trách phụ).
   */
  async remove(
    id: number,
    userId: number,
    userRole: string,
    scope?: string | null,
  ): Promise<{ deleted: true }> {
    // [AGENT] OLD CODE (Plan CPU 14B-2): const task = await this.findOne(id, userId, userRole, scope);
    // Giữ primaryAssignee(id,name)+department cho buildAuditSnapshot(); bỏ createdBy/updatedBy (snapshot không dùng).
    const task = await this.findForMutation(id, userId, userRole, scope, { forAuditSnapshot: true });

    if (!PeriodicTaskAccessHelper.canDelete(task, userId, userRole, scope)) {
      throw new ForbiddenException('Bạn chỉ được xoá Công việc do mình tạo hoặc mình phụ trách chính');
    }

    await this.taskRepo.softDelete(id);

    // Dùng `buildAuditSnapshot()` thay vì log thẳng `task` (raw entity) -
    // cùng lý do đã sửa ở `create()`/`update()`: `task` có cả cột FK thô lẫn
    // object quan hệ, spread thẳng gây trùng dòng "Trạng thái" ở FE.
    this.auditService.logActionAsync(id, userId, PeriodicTaskAuditAction.DELETED, this.buildAuditSnapshot(task), null);

    // Notification Phase 2: báo cho stakeholder + người tạo - dùng `task`
    // (entity đã fetch trước `softDelete()`) làm nguồn dữ liệu, không cần
    // query lại (giống cách `buildAuditSnapshot(task)` ở dòng trên).
    void this.notifyTaskSafely('deleted', async () => {
      const secondaryAssigneeIds = await this.getSecondaryAssigneeIds(id);
      this.emitTaskNotification({
        type: 'task.deleted',
        actorId: userId,
        entity: { type: 'periodic_task', id },
        entityName: task.title,
        recipients: {
          task: {
            primaryAssigneeId: task.primaryAssigneeId,
            secondaryAssigneeIds,
            createdById: task.createdById,
          },
        },
      });
    });

    return { deleted: true };
  }

  /**
   * Phạm vi GÁN người/phòng ban theo scope của permission đang gọi (create/edit):
   * `null` = không giới hạn (Admin, scope `all`, hoặc `own`); mảng = CHỈ các phòng ban
   * user đang quản lý (scope `department`). Chốt chặn thật ở BE - FE chỉ lọc dropdown cho tiện.
   */
  async getAssignableDepartmentIds(userId: number, userRole: string, scope?: string | null): Promise<number[] | null> {
    if (userRole === Role.ADMIN || scope === PermissionScope.ALL) return null;
    if (scope === PermissionScope.DEPARTMENT) return this.getScopeDepartmentIds(userId);
    return null;
  }

  /** Ném 403 nếu `departmentId` nằm ngoài phạm vi gán (`allowed` null = không giới hạn). */
  assertDepartmentAssignable(departmentId: number | null | undefined, allowed: number[] | null, label: string): void {
    if (allowed === null) return;
    if (departmentId == null || !allowed.includes(departmentId)) {
      throw new ForbiddenException(`${label} phải thuộc phòng ban bạn quản lý`);
    }
  }

  /**
   * Phạm vi "Phòng ban quản lý" (scope `department`) = phòng ban được gán quản lý (department_managers)
   * HỢP với phòng ban của CHÍNH user (Employee chưa gán Manager vẫn xử lý được cùng phòng ban).
   * Phải khớp với subquery UNION ở `PeriodicTaskAccessHelper` / `PeriodicTaskPerformanceService`.
   */
  async getScopeDepartmentIds(userId: number): Promise<number[]> {
    const managed = await this.getManagedDepartmentIds(userId);
    const me = await this.userRepo.findOne({ where: { id: userId }, select: ['id', 'departmentId'] as any });
    const ids = new Set<number>(managed);
    if (me?.departmentId != null) ids.add(me.departmentId);
    return [...ids];
  }

  /** Dùng nội bộ Phase 2 (rollup) - lấy danh sách id phòng ban user đang quản lý. */
  async getManagedDepartmentIds(userId: number): Promise<number[]> {
    return DepartmentManagerHelper.getManagedDepartmentIds(this.departmentManagerRepo, userId);
  }
}
