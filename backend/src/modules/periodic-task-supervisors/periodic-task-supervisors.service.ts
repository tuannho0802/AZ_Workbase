import { BadRequestException, Injectable, Logger, NotFoundException, OnModuleInit } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { PeriodicTaskSupervisor } from '../../database/entities/periodic-task-supervisor.entity';
import { PeriodicTask } from '../../database/entities/periodic-task.entity';
import { PeriodicTaskSecondaryAssignee } from '../../database/entities/periodic-task-secondary-assignee.entity';
import { Department } from '../../database/entities/department.entity';
import { User } from '../../database/entities/user.entity';
import { DepartmentManager } from '../../database/entities/department-manager.entity';
import { PermissionScope } from '../../database/entities/role-permission.entity';
import { Role } from '../../common/enums/role.enum';
import { PermissionsService } from '../permissions/permissions.service';
import { evaluateSupervisorAccess, SupervisorAccessResult, SupervisorTaskAccess } from './supervisor-access';
import { AuditService } from '../audit/audit.service';
import { EmitInput, NotificationsService } from '../notifications/notifications.service';
import { RecipientContext } from '../notifications/catalog/recipient-resolvers';
import { SUPERVISOR_TASK_TITLES } from '../notifications/catalog/event-catalog';
import { UpsertSupervisorDto } from './dto/upsert-supervisor.dto';
import { ActiveSupervisor, matchSupervisors, needsTaskFacts, TaskFacts, toActiveSupervisor } from './supervisor-match';
import { isDuplicateEntryError } from '../periodic-tasks/helpers/db-error.helper';

export interface SupervisorView {
  userId: number;
  user: { id: number; name: string; role: string; isActive: boolean } | null;
  scope: 'all' | 'departments' | 'users';
  departments: { id: number; name: string }[];
  watchedUsers: { id: number; name: string }[];
  isActive: boolean;
  note: string | null;
  updatedAt: Date;
}

/** Danh sách người giám sát đang bật được nhớ tạm trong RAM - gửi thông báo không phải query mỗi lần. */
// Chỉ để gom các thông báo phát dồn trong CÙNG 1 thao tác (vd đổi trạng thái + phụ trách). Trước đây 60 giây -> sửa
// cấu hình giám sát có thể chậm tới 1 phút trên các máy chủ (serverless) khác vì cache nằm trong bộ nhớ từng máy.
const CACHE_TTL_MS = 5_000;

/**
 * NGƯỜI GIÁM SÁT Công việc định kỳ - quản lý cấu hình (quyền `periodic_task_supervisors.manage`) + bổ sung người nhận
 * thông báo Task (đăng ký vào `NotificationsService` lúc khởi động - 27 chỗ gửi thông báo Task không phải sửa).
 * Người giám sát là người nhận ẨN: không API Task nào trả về họ, giao diện Task không bao giờ hiện họ.
 */
@Injectable()
export class PeriodicTaskSupervisorsService implements OnModuleInit {
  private readonly logger = new Logger(PeriodicTaskSupervisorsService.name);
  private cache: { at: number; list: ActiveSupervisor[] } | null = null;

  constructor(
    @InjectRepository(PeriodicTaskSupervisor) private readonly repo: Repository<PeriodicTaskSupervisor>,
    @InjectRepository(PeriodicTask) private readonly taskRepo: Repository<PeriodicTask>,
    @InjectRepository(PeriodicTaskSecondaryAssignee) private readonly secondaryRepo: Repository<PeriodicTaskSecondaryAssignee>,
    @InjectRepository(Department) private readonly departmentRepo: Repository<Department>,
    @InjectRepository(User) private readonly userRepo: Repository<User>,
    private readonly notifications: NotificationsService,
    private readonly audit: AuditService,
    private readonly permissions: PermissionsService,
    @InjectRepository(DepartmentManager) private readonly managerRepo: Repository<DepartmentManager>,
  ) {}

  onModuleInit() {
    this.notifications.registerRecipientEnricher('periodic_task', (input) => this.enrichRecipients(input));
  }

  // ─────────────────────────── gửi thông báo ───────────────────────────

  /** Danh sách người giám sát ĐANG BẬT (cache 5 giây, xoá ngay khi sửa trên máy chủ này). */
  async getActiveSupervisors(): Promise<ActiveSupervisor[]> {
    if (this.cache && Date.now() - this.cache.at < CACHE_TTL_MS) return this.cache.list;
    const rows = await this.repo.find({
      where: { isActive: true },
      select: ['userId', 'scope', 'departmentIds', 'watchedUserIds'],
    });
    const list = rows.map(toActiveSupervisor).filter((s): s is ActiveSupervisor => !!s);
    this.cache = { at: Date.now(), list };
    return list;
  }

  /**
   * Bổ sung `recipients.task.supervisorIds` cho thông báo Task. Không có người giám sát / event không thuộc diện giám
   * sát (vd nhắc hạn) -> trả nguyên, KHÔNG query gì thêm. Chỉ query Task khi có người giám sát theo phòng ban / người.
   */
  async enrichRecipients(input: EmitInput): Promise<RecipientContext> {
    const ctx = input.recipients;
    if (!SUPERVISOR_TASK_TITLES[input.type] || input.entity.type !== 'periodic_task' || !input.entity.id) return ctx;
    const supervisors = await this.getActiveSupervisors();
    if (!supervisors.length) return ctx;

    let facts: TaskFacts | null = null;
    if (needsTaskFacts(supervisors)) {
      const taskId = input.entity.id;
      const [task, secondaries] = await Promise.all([
        this.taskRepo.findOne({
          where: { id: taskId },
          withDeleted: true,
          select: ['id', 'departmentId', 'primaryAssigneeId', 'createdById'],
        }),
        this.secondaryRepo.find({ where: { taskId }, select: ['userId'] }),
      ]);
      const ids = [
        task?.primaryAssigneeId,
        task?.createdById,
        ...secondaries.map((s) => s.userId),
        ctx.task?.primaryAssigneeId,
        ctx.task?.createdById,
        ...(ctx.task?.secondaryAssigneeIds ?? []),
        // người vừa được giao / bị thay ngay trong thay đổi này (đổi phụ trách, thêm/gỡ người phụ)
        ...(ctx.newUserIds ?? []),
        ...(ctx.previousUserIds ?? []),
      ].filter((v): v is number => typeof v === 'number');
      // Phòng ban hiện tại + phòng CŨ khi vừa chuyển phòng (`task.department_changed`).
      const departmentIds = [task?.departmentId, ctx.task?.previousDepartmentId].filter((v): v is number => typeof v === 'number');
      facts = { departmentIds: [...new Set(departmentIds)], assigneeIds: [...new Set(ids)] };
    }
    const supervisorIds = matchSupervisors(supervisors, facts);
    if (!supervisorIds.length) return ctx;
    return { ...ctx, task: { ...(ctx.task ?? {}), supervisorIds } };
  }

  // ─────────────────────────── quản lý ───────────────────────────

  async list(): Promise<SupervisorView[]> {
    const rows = await this.repo.find({ relations: { user: true }, order: { createdAt: 'ASC' } });
    const deptIds = new Set<number>();
    const userIds = new Set<number>();
    const parsed = rows.map((r) => {
      const a = toActiveSupervisor(r);
      a?.departmentIds.forEach((id) => deptIds.add(id));
      a?.watchedUserIds.forEach((id) => userIds.add(id));
      return { r, a };
    });
    const [depts, users] = await Promise.all([
      deptIds.size ? this.departmentRepo.find({ where: { id: In([...deptIds]) }, select: ['id', 'name'] }) : Promise.resolve([] as Department[]),
      userIds.size ? this.userRepo.find({ where: { id: In([...userIds]) }, select: ['id', 'name'] }) : Promise.resolve([] as User[]),
    ]);
    const deptName = new Map<number, string>(depts.map((d) => [d.id, d.name]));
    const userName = new Map<number, string>(users.map((u) => [u.id, u.name]));
    return parsed.map(({ r, a }) => ({
      userId: r.userId,
      user: r.user ? { id: r.user.id, name: r.user.name, role: r.user.role, isActive: r.user.isActive } : null,
      scope: a?.scope ?? 'all',
      // Phòng ban / người đã bị xoá thì tự rơi khỏi danh sách hiển thị.
      departments: (a?.departmentIds ?? []).filter((id) => deptName.has(id)).map((id) => ({ id, name: deptName.get(id)! })),
      watchedUsers: (a?.watchedUserIds ?? []).filter((id) => userName.has(id)).map((id) => ({ id, name: userName.get(id)! })),
      isActive: r.isActive,
      note: r.note,
      updatedAt: r.updatedAt,
    }));
  }

  // ─────────────────────────── kiểm tra quyền truy cập ───────────────────────────

  /** Phạm vi XEM Công việc định kỳ thật của 1 nhân viên (khớp `PeriodicTaskAccessHelper.applyViewFilter`). */
  async getTaskAccess(user: Pick<User, 'id' | 'role' | 'isRootAdmin' | 'departmentId' | 'positionId'>): Promise<SupervisorTaskAccess> {
    if (user.role === (Role.ADMIN as string) && user.isRootAdmin) return { canView: true, all: true, departmentIds: [] };
    const map = await this.permissions.getRolePermissions(user.role, user.departmentId, user.positionId);
    const scope = map.get('periodic_tasks.view');
    if (!map.has('periodic_tasks.view') || scope === PermissionScope.NONE) return { canView: false, all: false, departmentIds: [] };
    if (user.role === (Role.ADMIN as string) || scope === PermissionScope.ALL) return { canView: true, all: true, departmentIds: [] };
    if (scope === PermissionScope.DEPARTMENT) {
      const managed = await this.managerRepo.find({ where: { userId: user.id }, select: ['departmentId'] });
      const ids = [user.departmentId, ...managed.map((m) => m.departmentId)].filter((v): v is number => typeof v === 'number');
      return { canView: true, all: false, departmentIds: [...new Set(ids)] };
    }
    return { canView: true, all: false, departmentIds: [] }; // own: chỉ Task của chính mình
  }

  /**
   * Người giám sát phải MỞ ĐƯỢC Task mình được báo: kiểm tra quyền xem Công việc định kỳ của họ có phủ phạm vi giám
   * sát không. Dùng cho cảnh báo ở Modal (POST :userId/check-access) và chặn lưu trong `upsert()`.
   */
  async checkAccess(userId: number, dto: Pick<UpsertSupervisorDto, 'scope' | 'departmentIds' | 'userIds'>): Promise<SupervisorAccessResult> {
    const user = await this.userRepo.findOne({
      where: { id: userId },
      select: ['id', 'name', 'role', 'isRootAdmin', 'departmentId', 'positionId'],
    });
    if (!user) throw new NotFoundException('Không tìm thấy nhân viên');
    const access = await this.getTaskAccess(user);
    const watchedIds = dto.scope === 'users' ? [...new Set(dto.userIds ?? [])].filter((id) => id !== userId) : [];
    const watched = watchedIds.length
      ? await this.userRepo.find({ where: { id: In(watchedIds) }, select: ['id', 'name', 'departmentId'] })
      : [];
    const deptIds = new Set<number>([
      ...(dto.scope === 'departments' ? (dto.departmentIds ?? []) : []),
      ...watched.map((w) => w.departmentId).filter((v): v is number => typeof v === 'number'),
      ...access.departmentIds,
    ]);
    const depts = deptIds.size ? await this.departmentRepo.find({ where: { id: In([...deptIds]) }, select: ['id', 'name'] }) : [];
    return evaluateSupervisorAccess(
      user.name,
      access,
      {
        scope: dto.scope,
        departmentIds: dto.scope === 'departments' ? [...new Set(dto.departmentIds ?? [])] : [],
        watchedUsers: watched.map((w) => ({ id: w.id, name: w.name, departmentId: w.departmentId ?? null })),
      },
      new Map(depts.map((d) => [d.id, d.name])),
    );
  }

  async upsert(userId: number, dto: UpsertSupervisorDto, actorId: number): Promise<SupervisorView> {
    const user = await this.userRepo.findOne({ where: { id: userId }, select: ['id', 'name', 'isActive'] });
    if (!user) throw new NotFoundException('Không tìm thấy nhân viên');
    if (!user.isActive) throw new BadRequestException('Nhân viên đã bị khoá - không thể làm người giám sát');

    const departmentIds = dto.scope === 'departments' ? [...new Set(dto.departmentIds ?? [])] : [];
    const watchedUserIds = dto.scope === 'users' ? [...new Set(dto.userIds ?? [])].filter((id) => id !== userId) : [];
    if (dto.scope === 'departments') {
      if (!departmentIds.length) throw new BadRequestException('Chọn ít nhất 1 phòng ban để giám sát');
      const found = await this.departmentRepo.count({ where: { id: In(departmentIds) } });
      if (found !== departmentIds.length) throw new BadRequestException('Có phòng ban không tồn tại');
    }
    if (dto.scope === 'users') {
      if (!watchedUserIds.length) throw new BadRequestException('Chọn ít nhất 1 người (khác người giám sát) để giám sát');
      const found = await this.userRepo.count({ where: { id: In(watchedUserIds) } });
      if (found !== watchedUserIds.length) throw new BadRequestException('Có nhân viên không tồn tại');
    }

    const existing = await this.repo.findOne({ where: { userId } });
    // Đang BẬT giám sát -> phải mở được Task trong phạm vi giám sát (tạm dừng thì cho lưu để sửa dần).
    if (dto.isActive ?? existing?.isActive ?? true) {
      const access = await this.checkAccess(userId, dto);
      if (!access.ok) throw new BadRequestException(access.message);
    }
    const before = existing
      ? { scope: existing.scope, departmentIds: existing.departmentIds, watchedUserIds: existing.watchedUserIds, isActive: existing.isActive, note: existing.note }
      : null;
    let row = existing ?? this.repo.create({ userId, createdBy: actorId });
    const apply = (r: PeriodicTaskSupervisor, prevActive: boolean | undefined) => {
      r.scope = dto.scope;
      r.departmentIds = departmentIds.length ? departmentIds : null;
      r.watchedUserIds = watchedUserIds.length ? watchedUserIds : null;
      r.isActive = dto.isActive ?? prevActive ?? true;
      if (dto.note !== undefined) r.note = dto.note?.trim() || null;
      r.updatedBy = actorId;
    };
    apply(row, existing?.isActive);
    let created = !existing;
    try {
      await this.repo.save(row);
    } catch (err) {
      // C-TASK-7: 2 lần bấm Lưu (hoặc 2 Admin) cho CÙNG người chưa có cấu hình -> cả 2 thấy `existing = null` rồi cùng
      // INSERT -> UNIQUE(user_id) chặn lần sau (trước đây lọt 500). PUT là upsert -> nạp dòng vừa được tạo và ghi đè.
      if (existing || !isDuplicateEntryError(err)) throw err;
      const winner = await this.repo.findOne({ where: { userId } });
      if (!winner) throw err;
      apply(winner, winner.isActive);
      row = winner;
      created = false;
      await this.repo.save(row);
    }
    this.cache = null;

    const after = { scope: row.scope, departmentIds: row.departmentIds, watchedUserIds: row.watchedUserIds, isActive: row.isActive, note: row.note, supervisorName: user.name };
    this.audit.logActionAsync(actorId, created ? 'CREATE_TASK_SUPERVISOR' : 'UPDATE_TASK_SUPERVISOR', 'periodic_task_supervisor', userId, before, after);
    const view = (await this.list()).find((v) => v.userId === userId);
    return view!;
  }

  async remove(userId: number, actorId: number): Promise<{ success: true }> {
    const existing = await this.repo.findOne({ where: { userId } });
    if (!existing) throw new NotFoundException('Người này chưa là người giám sát');
    await this.repo.delete({ userId });
    this.cache = null;
    this.audit.logActionAsync(actorId, 'DELETE_TASK_SUPERVISOR', 'periodic_task_supervisor', userId, {
      scope: existing.scope,
      departmentIds: existing.departmentIds,
      watchedUserIds: existing.watchedUserIds,
    }, null);
    return { success: true };
  }
}
