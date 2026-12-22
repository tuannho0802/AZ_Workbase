import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ConflictException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, DataSource, Not, IsNull, EntityManager } from 'typeorm';
import { RoleEntity } from '../../database/entities/role.entity';
import { Department } from '../../database/entities/department.entity';
import { Permission } from '../../database/entities/permission.entity';
import { RolePermission, PermissionScope } from '../../database/entities/role-permission.entity';
import { User } from '../../database/entities/user.entity';
import { Position } from '../../database/entities/position.entity';
import { Role } from '../../common/enums/role.enum';
import { CreateRoleDto } from './dto/create-role.dto';
import { UpdateRoleDto } from './dto/update-role.dto';
import { UpdateRolePermissionsDto } from './dto/update-role-permissions.dto';
import { PermissionsService } from '../permissions/permissions.service';
import { AuditService } from '../audit/audit.service';

// Permission "chìa khoá" - phải LUÔN còn ít nhất 1 role nắm giữ, nếu không
// sẽ không còn ai (kể cả Admin) có thể tự mở lại trang Phân quyền để sửa
// sai - phải can thiệp thẳng vào DB. Đây là permission DUY NHẤT có luật an
// toàn này (không áp dụng chung cho mọi permission khác - Admin được toàn
// quyền tự khoá nhầm các quyền khác, tự chịu trách nhiệm, chỉ riêng lối
// thoát quản trị này được bảo vệ cứng).
const GUARDIAN_PERMISSION_KEY = 'roles.manage';

// [AUDIT a2] MySQL ER_DUP_ENTRY (1062) - 2 request tạo trùng mã chạy song song đều qua bước "check rồi insert", request
// sau đụng UNIQUE ở DB -> trước đây ra 500. Cùng helper với fanpages.service.ts / user-references.helper.ts.
const isDuplicateKey = (err: unknown): boolean =>
  typeof err === 'object' &&
  err !== null &&
  ((err as { code?: string }).code === 'ER_DUP_ENTRY' ||
    (err as { errno?: number }).errno === 1062 ||
    (err as { driverError?: { code?: string } }).driverError?.code ===
      'ER_DUP_ENTRY');

/**
 * [AUDIT a2] Mảng `permissions` là TOÀN BỘ trạng thái mới (replace) - 1 key xuất hiện 2 lần là dữ liệu hỏng:
 * ma trận Toàn cục (department_id/position_id NULL -> UNIQUE không chặn) sinh 2 dòng trùng, override Phòng ban
 * đụng UQ_role_permission_department -> 500. Chặn sớm bằng 400.
 */
function assertNoDuplicatePermissionKeys(
  entries: { permissionKey: string }[],
): void {
  const seen = new Set<string>();
  for (const e of entries) {
    if (seen.has(e.permissionKey)) {
      throw new BadRequestException(
        `Permission "${e.permissionKey}" bị lặp lại trong danh sách`,
      );
    }
    seen.add(e.permissionKey);
  }
}

@Injectable()
export class RolesService {
  constructor(
    @InjectRepository(RoleEntity)
    private readonly roleRepo: Repository<RoleEntity>,
    @InjectRepository(Permission)
    private readonly permissionRepo: Repository<Permission>,
    @InjectRepository(RolePermission)
    private readonly rolePermissionRepo: Repository<RolePermission>,
    @InjectRepository(User)
    private readonly userRepo: Repository<User>,
    @InjectRepository(Position)
    private readonly positionRepo: Repository<Position>,
    private readonly dataSource: DataSource,
    private readonly permissionsService: PermissionsService,
    private readonly auditService: AuditService,
  ) {}

  async findAllRoles() {
    const roles = await this.roleRepo.find({ order: { isSystem: 'DESC', id: 'ASC' } });
    // ⚠️ BUG THẬT phát hiện khi xây FE cho Department Override: PHẢI lọc
    // departmentId IS NULL - nếu không, ma trận GLOBAL sẽ trộn lẫn cả các
    // dòng override riêng theo phòng ban vào, permissionKey trùng nhau giữa
    // dòng global và dòng override khiến Map ở FE (RolePermissionsEditor)
    // ghi đè lẫn nhau không theo thứ tự xác định.
    const allPermissions = await this.rolePermissionRepo.find({
      where: { departmentId: IsNull(), positionId: IsNull() },
      relations: ['permission'],
    });

    return roles.map((role) => ({
      id: role.id,
      code: role.code,
      name: role.name,
      description: role.description,
      isSystem: role.isSystem,
      color: role.color,
      permissions: allPermissions
        .filter((rp) => rp.roleId === role.id)
        .map((rp) => ({ permissionKey: rp.permission.key, scope: rp.scope })),
    }));
  }

  // ⚠️ MỚI (2026-09-10, fix bug 403 khi Employee đăng nhập) - `findAllRoles()`
  // ở trên trả về CẢ ma trận permission đầy đủ của từng Role, nên route
  // `GET /roles` đúng đắn phải khoá sau `roles.view` (Employee/Assistant
  // không có quyền này -> xem BE gate ở RolesController). Nhưng FE lại cần
  // BIẾT `color` của mọi Role để tô đúng màu Tag (SalesUserSelect.tsx,
  // useRoleColorMap.ts) ở NHIỀU trang mà Employee vẫn truy cập bình thường
  // (vd trang Khách hàng) - trước đây các nơi đó gọi thẳng `useRoles()` (tức
  // `GET /roles`), Employee đăng nhập bị 403 ngay khi vào trang dù không bấm
  // gì, kèm toast lỗi đỏ hiện ra do interceptor Axios (xem
  // axios-instance.ts). Endpoint này CHỈ trả field không nhạy cảm
  // (id/code/name/color), KHÔNG có `permissions` - an toàn để mở cho MỌI
  // user đã đăng nhập (JwtAuthGuard) mà KHÔNG cần `roles.view`, đúng pattern
  // `roles/my-permissions` đã áp dụng ở trên.
  async findAllColors(): Promise<{ id: number; code: string; name: string; color: string }[]> {
    return this.roleRepo.find({
      order: { isSystem: 'DESC', id: 'ASC' },
      select: ['id', 'code', 'name', 'color'],
    });
  }

  async findAllPermissions() {
    const permissions = await this.permissionRepo.find({ order: { resource: 'ASC', action: 'ASC' } });
    return permissions.map((p) => ({
      key: p.key,
      resource: p.resource,
      action: p.action,
      supportsScope: p.supportsScope,
      description: p.description,
    }));
  }

  async createRole(dto: CreateRoleDto, callerId?: number) {
    const existing = await this.roleRepo.findOne({ where: { code: dto.code } });
    if (existing) {
      throw new ConflictException(`Mã role "${dto.code}" đã tồn tại`);
    }

    const role = this.roleRepo.create({
      code: dto.code,
      name: dto.name,
      description: dto.description ?? null,
      isSystem: false,
      ...(dto.color !== undefined ? { color: dto.color } : {}),
    });
    let saved: RoleEntity;
    try {
      saved = await this.roleRepo.save(role);
    } catch (err) {
      if (isDuplicateKey(err))
        throw new ConflictException(`Mã role "${dto.code}" đã tồn tại`);
      throw err;
    }
    if (callerId) {
      this.auditService.logActionAsync(callerId, 'CREATE_ROLE', 'role', saved.id, null, saved);
    }
    return saved;
  }

  async updateRole(id: number, dto: UpdateRoleDto, callerId?: number) {
    const role = await this.getRoleOrThrow(id);
    const before = { ...role };

    if (dto.name !== undefined) role.name = dto.name;
    if (dto.description !== undefined) role.description = dto.description;
    if (dto.color !== undefined) role.color = dto.color;

    const saved = await this.roleRepo.save(role);
    // Đổi `name` không ảnh hưởng logic phân quyền (chỉ đổi chữ hiển thị),
    // nhưng invalidate cho chắc - tránh 1 nhánh code nào đó lỡ cache luôn cả
    // object role (không chỉ map permission) trong tương lai.
    this.permissionsService.invalidate(role.code);
    if (callerId) {
      this.auditService.logActionAsync(callerId, 'UPDATE_ROLE', 'role', saved.id, before, saved);
    }
    return saved;
  }

  async deleteRole(id: number, callerId?: number): Promise<{ deleted: true; usersReassigned: number }> {
    const role = await this.getRoleOrThrow(id);

    if (role.isSystem) {
      throw new BadRequestException(
        `Không thể xoá role hệ thống "${role.name}" (${role.code}).`,
      );
    }

    const usersReassigned = await this.dataSource.transaction(
      async (manager) => {
        // [AUDIT a2] Xoá role cũng là 1 cách "gỡ" roles.manage (role_permissions CASCADE) - trước đây KHÔNG qua luật
        // chống khoá trang như updateRolePermissions(): xoá role tuỳ chỉnh DUY NHẤT đang giữ roles.manage là mất lối vào
        // trang Phân quyền cho mọi người (trừ Root Admin).
        await this.assertGuardianNotOrphaned(manager, role.id);
        const updateResult = await manager.update(
          User,
          { role: role.code },
          { role: Role.EMPLOYEE },
        );
        await manager.remove(role);
        return updateResult.affected ?? 0;
      },
    );

    this.permissionsService.invalidate(role.code);
    this.permissionsService.invalidate(Role.EMPLOYEE);

    if (callerId) {
      this.auditService.logActionAsync(callerId, 'DELETE_ROLE', 'role', id, role, { usersReassigned });
    }

    return { deleted: true, usersReassigned };
  }

  async updateRolePermissions(id: number, dto: UpdateRolePermissionsDto, callerId?: number) {
    const role = await this.getRoleOrThrow(id);

    const allPermissions = await this.permissionRepo.find();
    const permissionByKey = new Map(allPermissions.map((p) => [p.key, p]));

    assertNoDuplicatePermissionKeys(dto.permissions);

    // Validate từng dòng TRƯỚC khi động vào DB - fail sớm, không ghi dở dang.
    for (const entry of dto.permissions) {
      const permission = permissionByKey.get(entry.permissionKey);
      if (!permission) {
        throw new BadRequestException(`Permission "${entry.permissionKey}" không tồn tại`);
      }
      // scope='none' (TỪ CHỐI TƯỜNG MINH) CHỈ có ý nghĩa trên override theo
      // phòng ban (xem updateDepartmentOverride()) - ma trận Toàn cục không
      // có khái niệm "Toàn cục nhưng từ chối", nên chặn ngay ở đây.
      if (entry.scope === PermissionScope.NONE) {
        throw new BadRequestException(
          `Permission "${entry.permissionKey}": phạm vi "none" chỉ dùng cho Override theo phòng ban, không dùng cho ma trận Toàn cục`,
        );
      }
      if (permission.supportsScope && !entry.scope) {
        throw new BadRequestException(
          `Permission "${entry.permissionKey}" bắt buộc phải chọn phạm vi (scope)`,
        );
      }
      if (!permission.supportsScope && entry.scope) {
        throw new BadRequestException(
          `Permission "${entry.permissionKey}" không hỗ trợ phạm vi (scope) - để trống`,
        );
      }
    }

    const willHaveGuardian = dto.permissions.some((e) => e.permissionKey === GUARDIAN_PERMISSION_KEY);

    await this.dataSource.transaction(async (manager) => {
      // ⚠️ AN TOÀN CHỐNG KHOÁ TRANG: nếu update này gỡ "roles.manage" khỏi role hiện tại, phải đảm bảo còn role
      // KHÁC giữ quyền đó - nếu không, không ai (kể cả Admin) còn cách nào tự sửa lại phân quyền qua UI nữa.
      // [AUDIT a2] Kiểm tra NGAY TRONG transaction (sau khi khoá dòng permission roles.manage) thay vì trước đó: 2
      // Admin cùng lúc gỡ roles.manage khỏi 2 role khác nhau trước đây đều thấy "còn role kia giữ" -> cả 2 commit ->
      // không còn ai giữ.
      if (!willHaveGuardian && permissionByKey.has(GUARDIAN_PERMISSION_KEY)) {
        await this.assertGuardianNotOrphaned(manager, id);
      }
      // ⚠️ BUG THẬT: PHẢI kèm departmentId: IsNull() - thiếu điều kiện này
      // sẽ xoá LUÔN mọi override riêng theo phòng ban của role, mỗi lần
      // Admin lưu ma trận Global (2 khái niệm khác nhau, phải tách delete
      // riêng - xem updateDepartmentOverride() bên dưới, nó tự xoá đúng
      // phạm vi departmentId của chính nó, không đụng gì tới dòng global).
      await manager.delete(RolePermission, { roleId: id, departmentId: IsNull(), positionId: IsNull() });
      const rows = dto.permissions.map((entry) =>
        manager.create(RolePermission, {
          roleId: id,
          permissionId: permissionByKey.get(entry.permissionKey)!.id,
          scope: entry.scope ?? null,
        }),
      );
      if (rows.length > 0) {
        await manager.save(RolePermission, rows);
      }
    });

    this.permissionsService.invalidate(role.code);
    if (callerId) {
      this.auditService.logActionAsync(
        callerId,
        'UPDATE_ROLE_PERMISSIONS',
        'role',
        id,
        null,
        { roleCode: role.code, permissions: dto.permissions },
      );
    }
    return this.findAllRoles().then((roles) => roles.find((r) => r.id === id));
  }

  /**
   * [AUDIT a2] Chặn thao tác làm role `roleId` mất "roles.manage" nếu nó là role DUY NHẤT còn giữ quyền này ở ma trận
   * TOÀN CỤC. Gọi TRONG transaction của thao tác ghi.
   *
   * - Chỉ đếm dòng Toàn cục (department_id/position_id NULL) của role KHÁC: trước đây đếm mọi dòng có permission_id
   *   này, gồm cả override Phòng ban/Vị trí (kể cả dòng scope='none' = TỪ CHỐI) và dòng trùng của CHÍNH role đang sửa
   *   -> "otherHolders > 1" sai, cho gỡ quyền cuối cùng.
   * - Khoá pessimistic dòng `permissions` của roles.manage TRƯỚC khi đọc -> các thao tác gỡ/xoá đồng thời được tuần
   *   tự hoá (lệnh khoá là câu đầu tiên của transaction nên lần đọc sau thấy dữ liệu đã commit của transaction trước).
   */
  private async assertGuardianNotOrphaned(
    manager: EntityManager,
    roleId: number,
  ): Promise<void> {
    const guardian = await manager.findOne(Permission, {
      where: { key: GUARDIAN_PERMISSION_KEY },
      lock: { mode: 'pessimistic_write' },
    });
    if (!guardian) return;
    const globalWhere = {
      permissionId: guardian.id,
      departmentId: IsNull(),
      positionId: IsNull(),
    };
    const currentRoleHoldsIt = await manager.exists(RolePermission, {
      where: { ...globalWhere, roleId },
    });
    if (!currentRoleHoldsIt) return;
    const otherHolders = await manager.count(RolePermission, {
      where: { ...globalWhere, roleId: Not(roleId) },
    });
    if (otherHolders === 0) {
      throw new BadRequestException(
        'Không thể gỡ quyền "Quản lý phân quyền" khỏi role này - đây là role DUY NHẤT còn giữ quyền này. Hãy gán quyền đó cho 1 role khác trước.',
      );
    }
  }

  private async getRoleOrThrow(id: number): Promise<RoleEntity> {
    const role = await this.roleRepo.findOne({ where: { id } });
    if (!role) {
      throw new NotFoundException(`Không tìm thấy role ID ${id}`);
    }
    return role;
  }

  /**
   * Quyền của CHÍNH role đang gọi - dùng để FE tự quyết định hiện/ẩn UI
   * (sidebar, trang chủ, nút bấm...) khớp đúng những gì BE thật sự cho
   * phép, KHÔNG hardcode danh sách role ở FE. Route này KHÔNG cần
   * `roles.view` (ai cũng có quyền biết quyền của chính mình - nếu bắt
   * buộc `roles.view` thì user không có quyền đó sẽ không cách nào tự biết
   * mình thiếu quyền gì, kể cả để FE ẩn đúng những mục họ không có).
   *
   * ⚠️ LỐI THOÁT HIỂM (đồng bộ với `PermissionGuard`, xem giải thích đầy đủ
   * ở đó, ĐÃ ĐỔI theo migration `AddIsRootAdminToUsers1781000000000`): CHỈ
   * Root Admin (`roleCode === Role.ADMIN && isRootAdmin === true`) LUÔN trả
   * về ĐỦ MỌI permission hiện có với scope='all', KHÔNG đọc từ
   * `role_permissions` - nếu chỉ vá ở `PermissionGuard` (tầng BE enforce)
   * mà bỏ sót chỗ này, admin dù gọi API vẫn được (nhờ Guard) nhưng UI sẽ ẨN
   * nhầm nút/menu tương ứng vì tưởng không có quyền -> admin "có quyền
   * nhưng không thấy nút để bấm", vẫn coi là bị khoá trên thực tế. Phải
   * đồng bộ CẢ 2 nơi. Admin thường (isRootAdmin=false) đi qua nhánh tra DB
   * bên dưới như mọi role khác - CÓ THỂ bị ẩn nút/menu nếu Root Admin thu
   * hồi quyền qua trang "Phân quyền", đúng ý đồ mới.
   */
  async getMyPermissions(
    roleCode: string,
    departmentId?: number | null,
    positionId?: number | null,
    isRootAdmin?: boolean,
  ): Promise<Record<string, PermissionScope | null>> {
    if (roleCode === Role.ADMIN && isRootAdmin) {
      const allPermissions = await this.permissionRepo.find();
      return Object.fromEntries(allPermissions.map((p) => [p.key, PermissionScope.ALL]));
    }
    const map = await this.permissionsService.getRolePermissions(roleCode, departmentId, positionId);
    return Object.fromEntries(map);
  }

  async getDepartmentOverrides(roleId: number) {
    const role = await this.roleRepo.findOneBy({ id: roleId });
    if (!role) throw new NotFoundException('Role không tồn tại');

    const overrides = await this.rolePermissionRepo.find({
      where: { roleId, departmentId: Not(IsNull()) },
      relations: ['permission', 'department'],
    });

    const grouped = new Map<number, any>();
    for (const row of overrides) {
      if (row.departmentId === null) continue;
      
      if (!grouped.has(row.departmentId)) {
        grouped.set(row.departmentId, {
          departmentId: row.departmentId,
          departmentName: row.department?.name,
          permissions: [],
        });
      }
      grouped.get(row.departmentId).permissions.push({
        permissionKey: row.permission.key,
        scope: row.scope ?? null,
      });
    }

    return Array.from(grouped.values());
  }

  async updateDepartmentOverride(roleId: number, departmentId: number, dto: UpdateRolePermissionsDto, callerId?: number) {
    const role = await this.roleRepo.findOneBy({ id: roleId });
    if (!role) throw new NotFoundException('Role không tồn tại');
    assertNoDuplicatePermissionKeys(dto.permissions);

    const queryRunner = this.dataSource.createQueryRunner();
    await queryRunner.connect();
    await queryRunner.startTransaction();
    try {
      // [AUDIT a2] Phòng ban không tồn tại trước đây đi thẳng tới INSERT -> lỗi FK (500). Báo 404 như Vị trí.
      const department = await queryRunner.manager.findOne(Department, {
        where: { id: departmentId },
      });
      if (!department) throw new NotFoundException('Phòng ban không tồn tại');

      // ⚠️ FIX RACE CONDITION (2026-09-16): khoá pessimistic trên dòng role
      // để serialize 2 request PUT department-overrides trùng (roleId,
      // departmentId) tới gần nhau (double-click, StrictMode double-fire...).
      // Không có lock này, cả 2 transaction đều `delete` thấy dòng cũ, rồi
      // cả 2 đều `insert` cùng permissionId -> đụng UQ_role_permission_department
      // ở transaction commit sau (lỗi 500, dù transaction trước vẫn commit
      // đúng - đây là lý do user thấy "vẫn gỡ/lưu được" nhưng vẫn có lỗi).
      await queryRunner.manager.findOne(RoleEntity, {
        where: { id: roleId },
        lock: { mode: 'pessimistic_write' },
      });

      const permissionsList = await queryRunner.manager.find(Permission);
      const permMap = new Map(permissionsList.map((p) => [p.key, p]));

      await queryRunner.manager.delete(RolePermission, { roleId, departmentId });

      const newRows: RolePermission[] = [];
      for (const p of dto.permissions) {
        const perm = permMap.get(p.permissionKey);
        // [AUDIT a2] Trước đây `continue` - key sai/đã bị gỡ khỏi danh mục bị BỎ QUA ÂM THẦM, API vẫn trả success
        // nên Admin tưởng đã lưu. Đồng bộ với ma trận Toàn cục: báo 400.
        if (!perm)
          throw new BadRequestException(
            `Permission "${p.permissionKey}" không tồn tại`,
          );

        // 'none' (TỪ CHỐI TƯỜNG MINH) là sentinel riêng của tầng Override,
        // KHÔNG phải 1 scope thật - bỏ qua check supportsScope bình thường
        // cho giá trị này (permission nhị phân hay có scope đều dùng 'none'
        // được như nhau, ý nghĩa luôn là "phòng ban này không có quyền").
        if (p.scope !== PermissionScope.NONE && !perm.supportsScope && p.scope !== null) {
          throw new BadRequestException(`Permission ${perm.key} không hỗ trợ scope`);
        }

        const newRow = new RolePermission();
        newRow.roleId = roleId;
        newRow.permissionId = perm.id;
        newRow.departmentId = departmentId;
        newRow.scope = (p.scope as PermissionScope) ?? null;
        newRows.push(newRow);
      }

      await queryRunner.manager.save(newRows);
      await queryRunner.commitTransaction();

      this.permissionsService.invalidate(role.code, departmentId);

      if (callerId) {
        this.auditService.logActionAsync(
          callerId,
          'SET_ROLE_DEPARTMENT_OVERRIDE',
          'role',
          roleId,
          null,
          { roleCode: role.code, departmentId, permissions: dto.permissions },
        );
      }

      return { success: true, count: newRows.length };
    } catch (err) {
      await queryRunner.rollbackTransaction();
      throw err;
    } finally {
      await queryRunner.release();
    }
  }

  async deleteDepartmentOverride(roleId: number, departmentId: number, callerId?: number) {
    const role = await this.roleRepo.findOneBy({ id: roleId });
    if (!role) throw new NotFoundException('Role không tồn tại');

    await this.rolePermissionRepo.delete({ roleId, departmentId });
    this.permissionsService.invalidate(role.code, departmentId);
    if (callerId) {
      this.auditService.logActionAsync(
        callerId,
        'DELETE_ROLE_DEPARTMENT_OVERRIDE',
        'role',
        roleId,
        { roleCode: role.code, departmentId },
        null,
      );
    }
    return { success: true };
  }

  /**
   * 3 hàm dưới đây COPY GẦN NHƯ Y HỆT 3 hàm `*DepartmentOverride*` ở trên,
   * chỉ đổi `departmentId` -> `positionId` - đây là tầng override ưu tiên
   * CAO NHẤT (Position -> Department -> Global, xem PLAN mục 2.2/3.3).
   * Position KHÔNG có ràng buộc theo phòng ban của user (dòng override
   * Position được lọc `positionId = X AND departmentId IS NULL`, không cần
   * biết user thuộc phòng ban nào) - xem `PermissionsService.loadRolePermissionMap()`.
   */
  async getPositionOverrides(roleId: number) {
    const role = await this.roleRepo.findOneBy({ id: roleId });
    if (!role) throw new NotFoundException('Role không tồn tại');

    const overrides = await this.rolePermissionRepo.find({
      where: { roleId, positionId: Not(IsNull()) },
      relations: ['permission', 'position'],
    });

    const grouped = new Map<number, any>();
    for (const row of overrides) {
      if (row.positionId === null) continue;

      if (!grouped.has(row.positionId)) {
        grouped.set(row.positionId, {
          positionId: row.positionId,
          positionName: row.position?.name,
          permissions: [],
        });
      }
      grouped.get(row.positionId).permissions.push({
        permissionKey: row.permission.key,
        scope: row.scope ?? null,
      });
    }

    return Array.from(grouped.values());
  }

  async updatePositionOverride(roleId: number, positionId: number, dto: UpdateRolePermissionsDto, callerId?: number) {
    const role = await this.roleRepo.findOneBy({ id: roleId });
    if (!role) throw new NotFoundException('Role không tồn tại');

    const position = await this.positionRepo.findOneBy({ id: positionId });
    if (!position) throw new NotFoundException('Vị trí không tồn tại');
    assertNoDuplicatePermissionKeys(dto.permissions);

    const queryRunner = this.dataSource.createQueryRunner();
    await queryRunner.connect();
    await queryRunner.startTransaction();
    try {
      // ⚠️ Cùng fix race condition như updateDepartmentOverride() ở trên -
      // xem comment đầy đủ tại đó.
      await queryRunner.manager.findOne(RoleEntity, {
        where: { id: roleId },
        lock: { mode: 'pessimistic_write' },
      });

      const permissionsList = await queryRunner.manager.find(Permission);
      const permMap = new Map(permissionsList.map((p) => [p.key, p]));

      await queryRunner.manager.delete(RolePermission, { roleId, positionId });

      const newRows: RolePermission[] = [];
      for (const p of dto.permissions) {
        const perm = permMap.get(p.permissionKey);
        // [AUDIT a2] Trước đây `continue` - key sai/đã bị gỡ khỏi danh mục bị BỎ QUA ÂM THẦM, API vẫn trả success
        // nên Admin tưởng đã lưu. Đồng bộ với ma trận Toàn cục: báo 400.
        if (!perm)
          throw new BadRequestException(
            `Permission "${p.permissionKey}" không tồn tại`,
          );

        // 'none' (TỪ CHỐI TƯỜNG MINH) là sentinel riêng của tầng Override,
        // giống hệt ý nghĩa đã dùng cho Department (xem updateDepartmentOverride).
        if (p.scope !== PermissionScope.NONE && !perm.supportsScope && p.scope !== null) {
          throw new BadRequestException(`Permission ${perm.key} không hỗ trợ scope`);
        }

        const newRow = new RolePermission();
        newRow.roleId = roleId;
        newRow.permissionId = perm.id;
        newRow.positionId = positionId;
        newRow.departmentId = null;
        newRow.scope = (p.scope as PermissionScope) ?? null;
        newRows.push(newRow);
      }

      await queryRunner.manager.save(newRows);
      await queryRunner.commitTransaction();

      this.permissionsService.invalidate(role.code, undefined, positionId);

      if (callerId) {
        this.auditService.logActionAsync(
          callerId,
          'SET_ROLE_POSITION_OVERRIDE',
          'role',
          roleId,
          null,
          { roleCode: role.code, positionId, permissions: dto.permissions },
        );
      }

      return { success: true, count: newRows.length };
    } catch (err) {
      await queryRunner.rollbackTransaction();
      throw err;
    } finally {
      await queryRunner.release();
    }
  }

  async deletePositionOverride(roleId: number, positionId: number, callerId?: number) {
    const role = await this.roleRepo.findOneBy({ id: roleId });
    if (!role) throw new NotFoundException('Role không tồn tại');

    await this.rolePermissionRepo.delete({ roleId, positionId });
    this.permissionsService.invalidate(role.code, undefined, positionId);
    if (callerId) {
      this.auditService.logActionAsync(
        callerId,
        'DELETE_ROLE_POSITION_OVERRIDE',
        'role',
        roleId,
        { roleCode: role.code, positionId },
        null,
      );
    }
    return { success: true };
  }
}