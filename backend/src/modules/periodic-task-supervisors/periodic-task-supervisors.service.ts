import { BadRequestException, Injectable, Logger, NotFoundException, OnModuleInit } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { PeriodicTaskSupervisor } from '../../database/entities/periodic-task-supervisor.entity';
import { PeriodicTask } from '../../database/entities/periodic-task.entity';
import { PeriodicTaskSecondaryAssignee } from '../../database/entities/periodic-task-secondary-assignee.entity';
import { Department } from '../../database/entities/department.entity';
import { User } from '../../database/entities/user.entity';
import { AuditService } from '../audit/audit.service';
import { EmitInput, NotificationsService } from '../notifications/notifications.service';
import { RecipientContext } from '../notifications/catalog/recipient-resolvers';
import { SUPERVISOR_TASK_TITLES } from '../notifications/catalog/event-catalog';
import { UpsertSupervisorDto } from './dto/upsert-supervisor.dto';
import { ActiveSupervisor, matchSupervisors, needsTaskFacts, toActiveSupervisor } from './supervisor-match';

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
const CACHE_TTL_MS = 60_000;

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
  ) {}

  onModuleInit() {
    this.notifications.registerRecipientEnricher('periodic_task', (input) => this.enrichRecipients(input));
  }

  // ─────────────────────────── gửi thông báo ───────────────────────────

  /** Danh sách người giám sát ĐANG BẬT (cache 60 giây, xoá cache ngay khi sửa). */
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

    let facts: { departmentId: number | null; assigneeIds: number[] } | null = null;
    if (needsTaskFacts(supervisors)) {
      const taskId = input.entity.id;
      const [task, secondaries] = await Promise.all([
        this.taskRepo.findOne({ where: { id: taskId }, withDeleted: true, select: ['id', 'departmentId', 'primaryAssigneeId'] }),
        this.secondaryRepo.find({ where: { taskId }, select: ['userId'] }),
      ]);
      const ids = [
        task?.primaryAssigneeId,
        ...secondaries.map((s) => s.userId),
        ctx.task?.primaryAssigneeId,
        ...(ctx.task?.secondaryAssigneeIds ?? []),
        // người vừa được giao / bị thay ngay trong thay đổi này (đổi phụ trách, thêm/gỡ người phụ)
        ...(ctx.newUserIds ?? []),
        ...(ctx.previousUserIds ?? []),
      ].filter((v): v is number => typeof v === 'number');
      facts = { departmentId: task?.departmentId ?? null, assigneeIds: [...new Set(ids)] };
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
    const before = existing
      ? { scope: existing.scope, departmentIds: existing.departmentIds, watchedUserIds: existing.watchedUserIds, isActive: existing.isActive, note: existing.note }
      : null;
    const row = existing ?? this.repo.create({ userId, createdBy: actorId });
    row.scope = dto.scope;
    row.departmentIds = departmentIds.length ? departmentIds : null;
    row.watchedUserIds = watchedUserIds.length ? watchedUserIds : null;
    row.isActive = dto.isActive ?? existing?.isActive ?? true;
    if (dto.note !== undefined) row.note = dto.note?.trim() || null;
    row.updatedBy = actorId;
    await this.repo.save(row);
    this.cache = null;

    const after = { scope: row.scope, departmentIds: row.departmentIds, watchedUserIds: row.watchedUserIds, isActive: row.isActive, note: row.note, supervisorName: user.name };
    this.audit.logActionAsync(actorId, existing ? 'UPDATE_TASK_SUPERVISOR' : 'CREATE_TASK_SUPERVISOR', 'periodic_task_supervisor', userId, before, after);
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
