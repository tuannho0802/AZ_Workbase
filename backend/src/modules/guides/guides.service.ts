import {
  BadRequestException,
  ConflictException,
  HttpException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, In, Repository } from 'typeorm';
import { Guide } from '../../database/entities/guide.entity';
import { GuideRole } from '../../database/entities/guide-role.entity';
import { GuidePosition } from '../../database/entities/guide-position.entity';
import { GuideDepartment } from '../../database/entities/guide-department.entity';
import { GuidePermission } from '../../database/entities/guide-permission.entity';
import { RoleEntity } from '../../database/entities/role.entity';
import { Position } from '../../database/entities/position.entity';
import { Department } from '../../database/entities/department.entity';
import { User } from '../../database/entities/user.entity';
import { Permission } from '../../database/entities/permission.entity';
import { Role } from '../../common/enums/role.enum';
import { PermissionsService } from '../permissions/permissions.service';
import { AuditService } from '../audit/audit.service';
import { GuideAccessHelper, GuideViewer } from './helpers/guide-access.helper';
import { CreateGuideDto, GUIDE_SLUG_MAX } from './dto/create-guide.dto';
import { UpdateGuideDto } from './dto/update-guide.dto';

export const GUIDES_MANAGE_PERMISSION = 'guides.manage';

/** Slug dành riêng: trùng tên nhóm route tĩnh `/guides/manage/*`. */
const RESERVED_SLUGS = new Set(['manage']);
/** Tiền tố slug của bài đã xoá mềm (xem `remove()`). */
const DELETED_SLUG_RE = /^deleted-\d+-/;
const SLUG_COLUMN_MAX = 150;
const SLUG_SUFFIX_TRIES = 50;

/** Phần của `request.user` mà module cần (xem JwtStrategy.validate). */
export interface GuideCaller {
  id: number;
  role: string;
  isRootAdmin?: boolean;
  departmentId?: number | null;
  positionId?: number | null;
}

export interface GuideRoleBrief {
  id: number;
  code: string;
  name: string;
  color: string;
}

export interface GuidePositionBrief {
  id: number;
  code: string;
  name: string;
  color: string;
}

export interface GuidePermissionBrief {
  key: string;
  resource: string;
  action: string;
  description: string | null;
}

export interface GuideDepartmentBrief {
  id: number;
  name: string;
  color: string;
}

/** Các chiều "ai được xem" đã nạp sẵn nhãn + màu. */
interface GuideAudience {
  roles: GuideRoleBrief[];
  positions: GuidePositionBrief[];
  departments: GuideDepartmentBrief[];
}

const EMPTY_AUDIENCE: GuideAudience = { roles: [], positions: [], departments: [] };

/** Quan hệ cần nạp để biết guide dành cho ai. */
const AUDIENCE_RELATIONS = { guideRoles: true, guidePositions: true, guideDepartments: true, guidePermissions: true } as const;

/** Mục trong mục lục (người dùng thường) - KHÔNG kèm nội dung. */
export interface GuideListItem {
  id: number;
  title: string;
  slug: string;
  sortOrder: number;
  updatedAt: Date;
}

/** Mục trong danh sách quản trị - KHÔNG kèm nội dung, có role + trạng thái. */
export interface GuideManageItem extends GuideListItem {
  isPublished: boolean;
  roleIds: number[];
  roles: GuideRoleBrief[];
  positionIds: number[];
  positions: GuidePositionBrief[];
  departmentIds: number[];
  departments: GuideDepartmentBrief[];
  /** LOẠI TRỪ (thắng "được xem"): người thuộc các mục này không xem được. Rỗng = không loại trừ ai. */
  excludedRoleIds: number[];
  excludedRoles: GuideRoleBrief[];
  excludedPositionIds: number[];
  excludedPositions: GuidePositionBrief[];
  excludedDepartmentIds: number[];
  excludedDepartments: GuideDepartmentBrief[];
  /** Các permission key người xem phải có TẤT CẢ (rỗng = không yêu cầu). Đã sắp theo chữ cái. */
  requiredPermissions: string[];
  createdAt: Date;
}

export interface GuideDetail extends GuideManageItem {
  content: string;
  /** Tên người sửa cuối (null = chưa sửa lần nào hoặc user đã bị xoá hẳn). */
  updatedByName: string | null;
}

@Injectable()
export class GuidesService {
  private readonly logger = new Logger(GuidesService.name);

  constructor(
    @InjectRepository(Guide)
    private readonly guideRepo: Repository<Guide>,
    @InjectRepository(RoleEntity)
    private readonly roleRepo: Repository<RoleEntity>,
    @InjectRepository(Position)
    private readonly positionRepo: Repository<Position>,
    @InjectRepository(Department)
    private readonly departmentRepo: Repository<Department>,
    @InjectRepository(User)
    private readonly userRepo: Repository<User>,
    @InjectRepository(Permission)
    private readonly permissionRepo: Repository<Permission>,
    private readonly dataSource: DataSource,
    private readonly permissionsService: PermissionsService,
    private readonly auditService: AuditService,
  ) {}

  // ---------------------------------------------------------------------------
  // Quyền
  // ---------------------------------------------------------------------------

  /**
   * Người gọi có `guides.manage` không. Root Admin (role=admin VÀ isRootAdmin) luôn có - lối thoát hiểm
   * cứng cùng PermissionGuard/UtmsService.hasBinary(), không phụ thuộc DB.
   */
  async canManage(user: GuideCaller): Promise<boolean> {
    if (user.role === Role.ADMIN && user.isRootAdmin) return true;
    const { allowed } = await this.permissionsService.hasPermission(
      user.role,
      GUIDES_MANAGE_PERMISSION,
      user.departmentId,
      user.positionId,
    );
    return allowed;
  }

  /**
   * Role + vị trí + phòng ban hiện tại của người gọi (vị trí/phòng ban lấy live từ DB qua JwtStrategy), kèm
   * tập permission key (trong `requiredKeys`) mà họ ĐANG CÓ qua ma trận quyền động (đã tính override phòng ban + vị trí).
   * Root Admin có hết (cùng lối thoát hiểm cứng của `canManage`). Key không tồn tại/không có quyền -> không nằm trong tập.
   */
  private async viewerOf(user: GuideCaller, requiredKeys: Array<string | null | undefined> = []): Promise<GuideViewer> {
    const role = await this.roleRepo.findOne({ where: { code: user.role }, select: { id: true } });
    const keys = [...new Set(requiredKeys.filter((k): k is string => !!k))];
    const isRoot = user.role === Role.ADMIN && !!user.isRootAdmin;
    const granted = new Set<string>();
    await Promise.all(
      keys.map(async (key) => {
        if (isRoot) return granted.add(key);
        const { allowed } = await this.permissionsService.hasPermission(user.role, key, user.departmentId, user.positionId);
        if (allowed) granted.add(key);
      }),
    );
    return {
      roleId: role?.id ?? null,
      positionId: user.positionId ?? null,
      departmentId: user.departmentId ?? null,
      grantedPermissionKeys: granted,
    };
  }

  private visibilityOf(g: Guide) {
    const ids = this.idsOf(g);
    return {
      isPublished: g.isPublished,
      assignedRoleIds: ids.roleIds,
      assignedPositionIds: ids.positionIds,
      assignedDepartmentIds: ids.departmentIds,
      excludedRoleIds: ids.excludedRoleIds,
      excludedPositionIds: ids.excludedPositionIds,
      excludedDepartmentIds: ids.excludedDepartmentIds,
      requiredPermissions: this.permissionKeysOf(g),
    };
  }

  /** Các permission key guide yêu cầu (từ bảng `guide_permissions`), sắp theo chữ cái cho ổn định. */
  private permissionKeysOf(g: Guide): string[] {
    return [...new Set((g.guidePermissions ?? []).map((r) => r.permissionKey))].sort();
  }

  // ---------------------------------------------------------------------------
  // Đọc (mọi role đăng nhập)
  // ---------------------------------------------------------------------------

  /** Mục lục: guide đã xuất bản + đúng role của người gọi (người có guides.manage thấy tất cả bản đã xuất bản). */
  async listVisible(user: GuideCaller): Promise<GuideListItem[]> {
    // [AGENT] OLD CODE (giữ để rollback): find({ ..., relations: AUDIENCE_RELATIONS, ... }) -> LEFT JOIN 4 bảng liên kết cùng lúc,
    // số dòng thô = TÍCH (roles x positions x departments x permissions) mỗi guide rồi TypeORM hydrate lại (PLAN_CPU_OPTIMIZATION_ROUND2 - Mục 12I).
    // NEW: tải guide trước, rồi 4 truy vấn phẳng theo guide_id (số dòng = TỔNG, không phải tích) và ghép bằng Map.
    const guides = await this.guideRepo.find({
      where: { isPublished: true },
      select: {
        id: true,
        title: true,
        slug: true,
        sortOrder: true,
        isPublished: true,
        updatedAt: true,
      },
      order: { sortOrder: 'ASC', id: 'ASC' },
    });
    await this.attachAudienceLinks(guides);
    const [canManage, viewer] = await Promise.all([
      this.canManage(user),
      this.viewerOf(user, guides.flatMap((g) => this.permissionKeysOf(g))),
    ]);
    return guides
      .filter((g) => GuideAccessHelper.canView(this.visibilityOf(g), viewer, canManage))
      .map((g) => ({ id: g.id, title: g.title, slug: g.slug, sortOrder: g.sortOrder, updatedAt: g.updatedAt }));
  }

  /**
   * Gắn 4 mảng liên kết audience (`guideRoles/guidePositions/guideDepartments/guidePermissions`) vào từng guide bằng 4 truy vấn
   * phẳng + ghép theo `guideId`. Thay cho `relations: AUDIENCE_RELATIONS` (JOIN -> tích Descartes). Cùng dữ liệu, cùng thứ tự
   * trường hợp bình thường; `find({ where })` vẫn chạy `BooleanTransformer` của `isExcluded`.
   */
  private async attachAudienceLinks(guides: Guide[]): Promise<void> {
    if (guides.length === 0) return;
    const ids = guides.map((g) => g.id);
    const [roles, positions, departments, permissions] = await Promise.all([
      this.dataSource.getRepository(GuideRole).find({ where: { guideId: In(ids) } }),
      this.dataSource.getRepository(GuidePosition).find({ where: { guideId: In(ids) } }),
      this.dataSource.getRepository(GuideDepartment).find({ where: { guideId: In(ids) } }),
      this.dataSource.getRepository(GuidePermission).find({ where: { guideId: In(ids) } }),
    ]);
    const group = <T extends { guideId: number }>(rows: T[]): Map<number, T[]> => {
      const m = new Map<number, T[]>();
      for (const r of rows) {
        const list = m.get(r.guideId);
        if (list) list.push(r);
        else m.set(r.guideId, [r]);
      }
      return m;
    };
    const [byRole, byPosition, byDepartment, byPermission] = [group(roles), group(positions), group(departments), group(permissions)];
    for (const g of guides) {
      g.guideRoles = byRole.get(g.id) ?? [];
      g.guidePositions = byPosition.get(g.id) ?? [];
      g.guideDepartments = byDepartment.get(g.id) ?? [];
      g.guidePermissions = byPermission.get(g.id) ?? [];
    }
  }

  /** Nội dung 1 guide theo slug. Không được xem (nháp / sai role / không tồn tại) -> 404 (không lộ sự tồn tại). */
  async getBySlug(slug: string, user: GuideCaller): Promise<GuideDetail> {
    const guide = await this.guideRepo.findOne({ where: { slug }, relations: AUDIENCE_RELATIONS });
    if (!guide) throw new NotFoundException('Không tìm thấy hướng dẫn');

    const [canManage, viewer] = await Promise.all([this.canManage(user), this.viewerOf(user, this.permissionKeysOf(guide))]);
    if (!GuideAccessHelper.canView(this.visibilityOf(guide), viewer, canManage)) {
      throw new NotFoundException('Không tìm thấy hướng dẫn');
    }
    return this.toDetail(guide, await this.loadAudience([guide]), await this.updaterNameOf(guide));
  }

  // ---------------------------------------------------------------------------
  // Quản trị (@RequirePermission guides.manage ở controller)
  // ---------------------------------------------------------------------------

  /** Mọi role (hệ thống + tuỳ chỉnh) để chọn "role được xem" ở trình soạn. */
  async listRoleOptions(): Promise<GuideRoleBrief[]> {
    const roles = await this.roleRepo.find({ order: { id: 'ASC' } });
    return roles.map((r) => ({ id: r.id, code: r.code, name: r.name, color: r.color }));
  }

  /** Mọi vị trí (kèm màu) để chọn "vị trí được xem" ở trình soạn. */
  async listPositionOptions(): Promise<GuidePositionBrief[]> {
    const positions = await this.positionRepo.find({ order: { name: 'ASC' } });
    return positions.map((p) => ({ id: p.id, code: p.code, name: p.name, color: p.color }));
  }

  /** Mọi phòng ban (kèm màu) để chọn "phòng ban được xem" ở trình soạn. */
  async listDepartmentOptions(): Promise<GuideDepartmentBrief[]> {
    const departments = await this.departmentRepo.find({ order: { name: 'ASC' } });
    return departments.map((d) => ({ id: d.id, name: d.name, color: d.color }));
  }

  /**
   * Mọi permission (key + mô tả) để chọn "cần quyền" ở trình soạn. Đọc thẳng bảng `permissions` (nguồn quyền thật sự
   * được code enforce) - không cần `roles.view`, chỉ cần `guides.manage` (gác ở controller).
   */
  async listPermissionOptions(): Promise<GuidePermissionBrief[]> {
    const rows = await this.permissionRepo.find({ order: { resource: 'ASC', action: 'ASC' } });
    return rows.map((p) => ({ key: p.key, resource: p.resource, action: p.action, description: p.description }));
  }

  /**
   * Mọi key phải tồn tại trong bảng `permissions` (key ma = khoá guide vĩnh viễn với mọi người trừ guides.manage); loại trùng.
   * Mảng rỗng/undefined = không yêu cầu quyền.
   */
  private async validatePermissionKeys(keys: string[] | undefined): Promise<string[]> {
    const unique = [...new Set(keys ?? [])];
    if (unique.length === 0) return [];
    const found = await this.permissionRepo.find({ where: { key: In(unique) }, select: { key: true } });
    const known = new Set(found.map((p) => p.key));
    const missing = unique.filter((k) => !known.has(k));
    if (missing.length) throw new BadRequestException(`Permission ${missing.map((k) => `"${k}"`).join(', ')} không tồn tại`);
    return unique;
  }

  /** Danh sách quản trị: gồm cả bản nháp, kèm role + trạng thái, KHÔNG kèm nội dung. */
  async listManage(): Promise<GuideManageItem[]> {
    const guides = await this.guideRepo.find({
      select: {
        id: true,
        title: true,
        slug: true,
        sortOrder: true,
        isPublished: true,
        createdAt: true,
        updatedAt: true,
      },
      relations: AUDIENCE_RELATIONS,
      order: { sortOrder: 'ASC', id: 'ASC' },
    });
    const audience = await this.loadAudience(guides);
    return guides.map((g) => this.toManageItem(g, audience));
  }

  /** 1 guide theo id (kể cả bản nháp) - dùng cho trình soạn. */
  async getManageDetail(id: number): Promise<GuideDetail> {
    const guide = await this.guideRepo.findOne({ where: { id }, relations: AUDIENCE_RELATIONS });
    if (!guide) throw new NotFoundException('Không tìm thấy hướng dẫn');
    return this.toDetail(guide, await this.loadAudience([guide]), await this.updaterNameOf(guide));
  }

  async create(dto: CreateGuideDto, user: GuideCaller): Promise<GuideDetail> {
    const title = dto.title.trim();
    if (!title) throw new BadRequestException('Tiêu đề không được để trống');
    if (!dto.content.trim()) throw new BadRequestException('Nội dung không được để trống');

    const roleIds = await this.validateIds(this.roleRepo, dto.roleIds, 'role');
    const positionIds = await this.validateIds(this.positionRepo, dto.positionIds, 'vị trí');
    const departmentIds = await this.validateIds(this.departmentRepo, dto.departmentIds, 'phòng ban');
    const excludedRoleIds = await this.validateIds(this.roleRepo, dto.excludedRoleIds, 'role loại trừ');
    const excludedPositionIds = await this.validateIds(this.positionRepo, dto.excludedPositionIds, 'vị trí loại trừ');
    const excludedDepartmentIds = await this.validateIds(this.departmentRepo, dto.excludedDepartmentIds, 'phòng ban loại trừ');
    this.assertNoOverlap({ roleIds, excludedRoleIds, positionIds, excludedPositionIds, departmentIds, excludedDepartmentIds });
    const permissionKeys = await this.validatePermissionKeys(dto.requiredPermissions);
    const slug = await this.resolveNewSlug(dto.slug, title);

    let savedId: number;
    try {
      savedId = await this.dataSource.transaction(async (manager) => {
        const saved = await manager.save(
          Guide,
          manager.create(Guide, {
            title,
            slug,
            content: dto.content,
            sortOrder: dto.sortOrder ?? 0,
            isPublished: dto.isPublished ?? false,
            createdBy: user.id,
            updatedBy: null,
          }),
        );
        await this.insertLinks(manager, saved.id, {
          roleIds,
          positionIds,
          departmentIds,
          excludedRoleIds,
          excludedPositionIds,
          excludedDepartmentIds,
          permissionKeys,
        });
        return saved.id;
      });
    } catch (err) {
      this.rethrowSlugConflict(err);
    }

    const detail = await this.getManageDetail(savedId);
    this.auditService.logActionAsync(user.id, 'CREATE_GUIDE', 'guide', savedId, null, this.auditSnapshot(detail));
    return detail;
  }

  async update(id: number, dto: UpdateGuideDto, user: GuideCaller): Promise<GuideDetail> {
    const guide = await this.guideRepo.findOne({ where: { id }, relations: AUDIENCE_RELATIONS });
    if (!guide) throw new NotFoundException('Không tìm thấy hướng dẫn');

    const before = this.toDetail(guide, EMPTY_AUDIENCE, null);

    const patch: Partial<Guide> = {};
    if (dto.title !== undefined) {
      const title = dto.title.trim();
      if (!title) throw new BadRequestException('Tiêu đề không được để trống');
      patch.title = title;
    }
    if (dto.content !== undefined) {
      if (!dto.content.trim()) throw new BadRequestException('Nội dung không được để trống');
      patch.content = dto.content;
    }
    if (dto.sortOrder !== undefined) patch.sortOrder = dto.sortOrder;
    if (dto.isPublished !== undefined) patch.isPublished = dto.isPublished;
    if (dto.slug !== undefined && dto.slug !== guide.slug) {
      await this.assertSlugAvailable(dto.slug, guide.id);
      patch.slug = dto.slug;
    }

    // Không gửi = giữ nguyên; gửi [] = bỏ. "Được xem" và "loại trừ" của cùng 1 chiều chia chung 1 bảng (khoá chính guide+mục),
    // nên mỗi chiều: tính danh sách CUỐI CÙNG của cả 2 phía (phía không gửi lấy từ DB), kiểm tra không trùng, rồi ghi lại cả chiều.
    const cur = this.idsOf(guide);
    const pick = async (repo: Repository<{ id: number }>, sent: number[] | undefined, current: number[], label: string) =>
      sent !== undefined ? this.validateIds(repo, sent, label) : current;
    const roleIds = await pick(this.roleRepo, dto.roleIds, cur.roleIds, 'role');
    const excludedRoleIds = await pick(this.roleRepo, dto.excludedRoleIds, cur.excludedRoleIds, 'role loại trừ');
    const positionIds = await pick(this.positionRepo, dto.positionIds, cur.positionIds, 'vị trí');
    const excludedPositionIds = await pick(this.positionRepo, dto.excludedPositionIds, cur.excludedPositionIds, 'vị trí loại trừ');
    const departmentIds = await pick(this.departmentRepo, dto.departmentIds, cur.departmentIds, 'phòng ban');
    const excludedDepartmentIds = await pick(
      this.departmentRepo,
      dto.excludedDepartmentIds,
      cur.excludedDepartmentIds,
      'phòng ban loại trừ',
    );
    this.assertNoOverlap({ roleIds, excludedRoleIds, positionIds, excludedPositionIds, departmentIds, excludedDepartmentIds });
    const rewriteRoles = dto.roleIds !== undefined || dto.excludedRoleIds !== undefined;
    const rewritePositions = dto.positionIds !== undefined || dto.excludedPositionIds !== undefined;
    const rewriteDepartments = dto.departmentIds !== undefined || dto.excludedDepartmentIds !== undefined;
    // Không gửi = giữ nguyên; [] = bỏ yêu cầu quyền.
    const newPermissionKeys = dto.requiredPermissions !== undefined ? await this.validatePermissionKeys(dto.requiredPermissions) : null;

    try {
      await this.dataSource.transaction(async (manager) => {
        if (dto.expectedUpdatedAt !== undefined) {
          // Khoá dòng rồi so `updated_at`: 2 người cùng mở trình soạn, người lưu sau không được ghi đè im lặng bản của người trước.
          const locked = await manager.findOne(Guide, {
            where: { id },
            select: { id: true, updatedAt: true },
            lock: { mode: 'pessimistic_write' },
          });
          if (!locked) throw new NotFoundException('Không tìm thấy hướng dẫn');
          if (new Date(locked.updatedAt).getTime() !== new Date(dto.expectedUpdatedAt).getTime()) {
            throw new ConflictException('Hướng dẫn vừa được người khác cập nhật - hãy mở lại để xem bản mới rồi sửa tiếp');
          }
        }
        await manager.update(Guide, { id }, { ...patch, updatedBy: user.id });
        if (rewriteRoles) await manager.delete(GuideRole, { guideId: id });
        if (rewritePositions) await manager.delete(GuidePosition, { guideId: id });
        if (rewriteDepartments) await manager.delete(GuideDepartment, { guideId: id });
        if (newPermissionKeys !== null) await manager.delete(GuidePermission, { guideId: id });
        await this.insertLinks(manager, id, {
          roleIds: rewriteRoles ? roleIds : [],
          excludedRoleIds: rewriteRoles ? excludedRoleIds : [],
          positionIds: rewritePositions ? positionIds : [],
          excludedPositionIds: rewritePositions ? excludedPositionIds : [],
          departmentIds: rewriteDepartments ? departmentIds : [],
          excludedDepartmentIds: rewriteDepartments ? excludedDepartmentIds : [],
          permissionKeys: newPermissionKeys ?? [],
        });
      });
    } catch (err) {
      this.rethrowSlugConflict(err);
    }

    const after = await this.getManageDetail(id);
    this.auditService.logActionAsync(
      user.id,
      'UPDATE_GUIDE',
      'guide',
      id,
      this.auditSnapshot(before),
      { ...this.auditSnapshot(after), contentChanged: dto.content !== undefined && dto.content !== guide.content },
    );
    return after;
  }

  /**
   * Xoá mềm. Lưu NGUYÊN VĂN guide (kể cả nội dung + role) vào audit TRƯỚC khi xoá để truy vết/khôi phục.
   * Đổi slug sang `deleted-<id>-<slug>` để slug cũ dùng lại được (UNIQUE index tính cả bản ghi đã xoá mềm).
   */
  async remove(id: number, user: GuideCaller): Promise<{ success: true }> {
    const guide = await this.guideRepo.findOne({ where: { id }, relations: AUDIENCE_RELATIONS });
    if (!guide) throw new NotFoundException('Không tìm thấy hướng dẫn');

    const ids = this.idsOf(guide);
    const snapshot = {
      id: guide.id,
      title: guide.title,
      slug: guide.slug,
      content: guide.content,
      sortOrder: guide.sortOrder,
      isPublished: guide.isPublished,
      ...ids,
      requiredPermissions: this.permissionKeysOf(guide),
    };

    const freedSlug = `deleted-${guide.id}-${guide.slug}`.slice(0, SLUG_COLUMN_MAX);
    await this.dataSource.transaction(async (manager) => {
      await manager.update(Guide, { id }, { slug: freedSlug, updatedBy: user.id });
      await manager.softDelete(Guide, { id });
    });

    this.auditService.logActionAsync(user.id, 'DELETE_GUIDE', 'guide', id, snapshot, null);
    return { success: true };
  }

  // ---------------------------------------------------------------------------
  // Nội bộ
  // ---------------------------------------------------------------------------

  /** ID phải tồn tại trong bảng tương ứng; loại trùng. Mảng rỗng/undefined = không giới hạn chiều đó. */
  private async validateIds(
    repo: Repository<{ id: number }>,
    ids: number[] | undefined,
    label: string,
  ): Promise<number[]> {
    const unique = [...new Set(ids ?? [])];
    if (unique.length === 0) return [];
    const found = await repo.find({ where: { id: In(unique) }, select: { id: true } });
    if (found.length !== unique.length) {
      throw new BadRequestException(`Có ${label} không tồn tại`);
    }
    return unique;
  }

  /** Tách mỗi bảng liên kết thành 2 phía: "được xem" (isExcluded falsy, gồm cả dữ liệu cũ chưa có cột) và "loại trừ". */
  private idsOf(g: Guide) {
    const inc = <T extends { isExcluded?: boolean }>(rows: T[] | undefined) => (rows ?? []).filter((r) => !r.isExcluded);
    const exc = <T extends { isExcluded?: boolean }>(rows: T[] | undefined) => (rows ?? []).filter((r) => !!r.isExcluded);
    return {
      roleIds: inc(g.guideRoles).map((r) => r.roleId),
      positionIds: inc(g.guidePositions).map((r) => r.positionId),
      departmentIds: inc(g.guideDepartments).map((r) => r.departmentId),
      excludedRoleIds: exc(g.guideRoles).map((r) => r.roleId),
      excludedPositionIds: exc(g.guidePositions).map((r) => r.positionId),
      excludedDepartmentIds: exc(g.guideDepartments).map((r) => r.departmentId),
    };
  }

  /** Cùng 1 mục không được vừa "được xem" vừa "loại trừ" trong cùng 1 chiều (vô nghĩa vì loại trừ thắng, và trùng khoá chính). */
  private assertNoOverlap(x: {
    roleIds: number[];
    excludedRoleIds: number[];
    positionIds: number[];
    excludedPositionIds: number[];
    departmentIds: number[];
    excludedDepartmentIds: number[];
  }): void {
    const overlap = (a: number[], b: number[]) => a.some((id) => b.includes(id));
    if (overlap(x.roleIds, x.excludedRoleIds)) {
      throw new BadRequestException('Có role vừa được xem vừa bị loại trừ - mỗi role chỉ nằm ở 1 danh sách');
    }
    if (overlap(x.positionIds, x.excludedPositionIds)) {
      throw new BadRequestException('Có vị trí vừa được xem vừa bị loại trừ - mỗi vị trí chỉ nằm ở 1 danh sách');
    }
    if (overlap(x.departmentIds, x.excludedDepartmentIds)) {
      throw new BadRequestException('Có phòng ban vừa được xem vừa bị loại trừ - mỗi phòng ban chỉ nằm ở 1 danh sách');
    }
  }

  private async insertLinks(
    manager: { insert: (target: any, rows: any[]) => Promise<unknown> },
    guideId: number,
    ids: {
      roleIds: number[];
      positionIds: number[];
      departmentIds: number[];
      excludedRoleIds: number[];
      excludedPositionIds: number[];
      excludedDepartmentIds: number[];
      permissionKeys: string[];
    },
  ): Promise<void> {
    // Dòng "được xem" để cột is_excluded theo default 0; dòng "loại trừ" ghi isExcluded: true tường minh.
    const rows = <K extends string>(key: K, include: number[], exclude: number[]) => [
      ...include.map((id) => ({ guideId, [key]: id })),
      ...exclude.map((id) => ({ guideId, [key]: id, isExcluded: true })),
    ];
    const roleRows = rows('roleId', ids.roleIds, ids.excludedRoleIds);
    const positionRows = rows('positionId', ids.positionIds, ids.excludedPositionIds);
    const departmentRows = rows('departmentId', ids.departmentIds, ids.excludedDepartmentIds);
    if (roleRows.length) await manager.insert(GuideRole, roleRows);
    if (positionRows.length) await manager.insert(GuidePosition, positionRows);
    if (departmentRows.length) await manager.insert(GuideDepartment, departmentRows);
    if (ids.permissionKeys.length) {
      await manager.insert(GuidePermission, ids.permissionKeys.map((permissionKey) => ({ guideId, permissionKey })));
    }
  }

  /** Nạp nhãn + màu của mọi role/vị trí/phòng ban được tham chiếu bởi các guide (3 truy vấn, không N+1). */
  private async loadAudience(guides: Guide[]): Promise<GuideAudience> {
    const all = guides.map((g) => this.idsOf(g));
    const uniq = (pick: (x: (typeof all)[number]) => number[]) => [...new Set(all.flatMap(pick))];
    const [roles, positions, departments] = await Promise.all([
      this.loadRoles(uniq((x) => [...x.roleIds, ...x.excludedRoleIds])),
      this.loadPositions(uniq((x) => [...x.positionIds, ...x.excludedPositionIds])),
      this.loadDepartments(uniq((x) => [...x.departmentIds, ...x.excludedDepartmentIds])),
    ]);
    return { roles, positions, departments };
  }

  private async loadRoles(roleIds: number[]): Promise<GuideRoleBrief[]> {
    if (roleIds.length === 0) return [];
    const roles = await this.roleRepo.find({ where: { id: In(roleIds) } });
    return roles.map((r) => ({ id: r.id, code: r.code, name: r.name, color: r.color }));
  }

  private async loadPositions(ids: number[]): Promise<GuidePositionBrief[]> {
    if (ids.length === 0) return [];
    const rows = await this.positionRepo.find({ where: { id: In(ids) } });
    return rows.map((p) => ({ id: p.id, code: p.code, name: p.name, color: p.color }));
  }

  private async loadDepartments(ids: number[]): Promise<GuideDepartmentBrief[]> {
    if (ids.length === 0) return [];
    const rows = await this.departmentRepo.find({ where: { id: In(ids) } });
    return rows.map((d) => ({ id: d.id, name: d.name, color: d.color }));
  }

  private async isSlugTaken(slug: string, exceptId?: number): Promise<boolean> {
    // `deleted-<số>-...` là dạng slug remove() đặt cho bài đã xoá: để người dùng tự đặt thì lần xoá bài <số> sau này đụng UNIQUE -> 500.
    if (RESERVED_SLUGS.has(slug) || DELETED_SLUG_RE.test(slug)) return true;
    // withDeleted: UNIQUE index cũng tính bản ghi đã xoá mềm.
    const found = await this.guideRepo.findOne({ where: { slug }, withDeleted: true, select: { id: true } });
    return !!found && found.id !== exceptId;
  }

  private async assertSlugAvailable(slug: string, exceptId?: number): Promise<void> {
    if (await this.isSlugTaken(slug, exceptId)) {
      throw new ConflictException(`Slug "${slug}" đã được dùng, hãy chọn slug khác`);
    }
  }

  /** Slug được gửi lên -> phải rảnh (409 nếu trùng); không gửi -> sinh từ tiêu đề, trùng thì thêm -2, -3... */
  private async resolveNewSlug(explicit: string | undefined, title: string): Promise<string> {
    if (explicit) {
      await this.assertSlugAvailable(explicit);
      return explicit;
    }
    const auto = GuideAccessHelper.slugify(title, GUIDE_SLUG_MAX - 4);
    const base = DELETED_SLUG_RE.test(auto) ? `bai-${auto}`.slice(0, GUIDE_SLUG_MAX - 4).replace(/-+$/g, '') : auto;
    if (!(await this.isSlugTaken(base))) return base;
    for (let n = 2; n < SLUG_SUFFIX_TRIES + 2; n++) {
      const candidate = `${base}-${n}`;
      if (!(await this.isSlugTaken(candidate))) return candidate;
    }
    throw new ConflictException('Không tạo được slug duy nhất từ tiêu đề, hãy nhập slug thủ công');
  }

  /** Hai request tạo/sửa cùng lúc cùng slug: DB chặn bằng UNIQUE -> đổi thành 409 thay vì 500. */
  private rethrowSlugConflict(err: unknown): never {
    if (err instanceof HttpException) throw err;
    const e = err as { code?: string; errno?: number };
    if (e?.code === 'ER_DUP_ENTRY' || e?.errno === 1062) {
      throw new ConflictException('Slug đã được dùng, hãy chọn slug khác');
    }
    this.logger.error('Ghi hướng dẫn thất bại', (err as Error)?.stack);
    throw err;
  }

  /** `audience` là kho nhãn chung; ở đây chỉ lấy phần guide này tham chiếu. */
  private toManageItem(g: Guide, audience: GuideAudience): GuideManageItem {
    const { roleIds, positionIds, departmentIds, excludedRoleIds, excludedPositionIds, excludedDepartmentIds } = this.idsOf(g);
    return {
      id: g.id,
      title: g.title,
      slug: g.slug,
      sortOrder: g.sortOrder,
      isPublished: g.isPublished,
      roleIds,
      roles: audience.roles.filter((r) => roleIds.includes(r.id)),
      positionIds,
      positions: audience.positions.filter((p) => positionIds.includes(p.id)),
      departmentIds,
      departments: audience.departments.filter((d) => departmentIds.includes(d.id)),
      excludedRoleIds,
      excludedRoles: audience.roles.filter((r) => excludedRoleIds.includes(r.id)),
      excludedPositionIds,
      excludedPositions: audience.positions.filter((p) => excludedPositionIds.includes(p.id)),
      excludedDepartmentIds,
      excludedDepartments: audience.departments.filter((d) => excludedDepartmentIds.includes(d.id)),
      requiredPermissions: this.permissionKeysOf(g),
      createdAt: g.createdAt,
      updatedAt: g.updatedAt,
    };
  }

  private toDetail(g: Guide, audience: GuideAudience, updatedByName: string | null): GuideDetail {
    return { ...this.toManageItem(g, audience), content: g.content, updatedByName };
  }

  /** Tên người sửa cuối (`updated_by`). withDeleted: user đã vào thùng rác vẫn hiện tên. */
  private async updaterNameOf(g: Guide): Promise<string | null> {
    if (!g.updatedBy) return null;
    const u = await this.userRepo.findOne({
      where: { id: g.updatedBy },
      select: { id: true, name: true },
      withDeleted: true,
    });
    return u?.name ?? null;
  }

  /** Bản ghi audit gọn: không nhét nguyên nội dung (chỉ độ dài) cho create/update; delete lưu nguyên văn riêng. */
  private auditSnapshot(d: GuideDetail) {
    return {
      title: d.title,
      slug: d.slug,
      sortOrder: d.sortOrder,
      isPublished: d.isPublished,
      roleIds: d.roleIds,
      positionIds: d.positionIds,
      departmentIds: d.departmentIds,
      excludedRoleIds: d.excludedRoleIds,
      excludedPositionIds: d.excludedPositionIds,
      excludedDepartmentIds: d.excludedDepartmentIds,
      requiredPermissions: d.requiredPermissions,
      contentLength: d.content?.length ?? 0,
    };
  }
}
