import { Injectable, NotFoundException, BadRequestException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, IsNull, DataSource } from 'typeorm';
import { UiVisibilityRule } from '../../database/entities/ui-visibility-rule.entity';
import { RoleEntity } from '../../database/entities/role.entity';
import { Department } from '../../database/entities/department.entity';
import { Position } from '../../database/entities/position.entity';
import { Role } from '../../common/enums/role.enum';
import { UpdateUiVisibilityRulesDto } from './dto/update-ui-visibility-rules.dto';
import { UiVisibilityScopeQueryDto } from './dto/ui-visibility-scope-query.dto';
import { getElementKeysForResource, isValidResource } from './ui-visibility.constants';
import { PermissionsVersionService } from '../permissions/permissions-version.service';
import { AuditService } from '../audit/audit.service';
import { registerCacheProbe } from '../../common/utils/cache-probe-registry';

/**
 * ⚠️ Đọc PLAN_POSITION_FIELD_VISIBILITY_ASSIGNMENT_GROUPS.md mục 2.1/2.2/3.4
 * trước khi sửa file này. Trục "UI Visibility" HOÀN TOÀN ĐỘC LẬP với
 * `PermissionsService` (Action Permission) dù dùng CHUNG thuật toán merge 3
 * tầng tuyến tính (Position -> Department -> Global) - KHÔNG dùng chung
 * cache map với `PermissionsService` (2 trục dữ liệu độc lập, tránh nhầm lẫn
 * khi debug sau này nếu gộp chung - xem PLAN mục 4.3).
 *
 * Default NGƯỢC với PermissionsService: bảng trống = MỌI field/tab đang HIỆN
 * (opt-out), không phải "không có dòng = không có quyền" như Action
 * Permission (xem JSDoc `UiVisibilityRule` entity).
 */

// Cache theo TỪNG INSTANCE serverless - cùng TTL với PermissionsService để
// nhất quán trải nghiệm "Admin sửa xong, tối đa chờ N giây là thấy hiệu lực".
const CACHE_TTL_MS = 30_000;

interface CacheEntry {
  expiresAt: number;
  hidden: Set<string>;
  /** Epoch hệ thống lúc nạp cache (Reset hệ thống). `undefined` = lúc đó không đọc được epoch. */
  epoch?: number;
}

@Injectable()
export class UiVisibilityService {
  // key = `${roleCode}:${resource}:${departmentId ?? 'global'}:${positionId ?? 'nopos'}`
  private cache = new Map<string, CacheEntry>();
  // [AUDIT a2] Tăng mỗi lần invalidate() - query đang bay từ TRƯỚC lúc invalidate không được ghi kết quả (cũ) vào
  // cache (cùng cơ chế `gen` đã có ở PermissionsService).
  private gen = 0;
  private readonly cacheProbeKey = registerCacheProbe({ key: 'ui_visibility', label: 'Ẩn/hiện giao diện theo vai trò', ttlSeconds: CACHE_TTL_MS / 1000, size: () => this.cache.size });

  constructor(
    @InjectRepository(UiVisibilityRule)
    private readonly ruleRepo: Repository<UiVisibilityRule>,
    @InjectRepository(RoleEntity)
    private readonly roleRepo: Repository<RoleEntity>,
    @InjectRepository(Department)
    private readonly departmentRepo: Repository<Department>,
    @InjectRepository(Position)
    private readonly positionRepo: Repository<Position>,
    private readonly dataSource: DataSource,
    private readonly auditService: AuditService,
    private readonly versionService: PermissionsVersionService,
  ) {}

  /**
   * Xoá cache - CÙNG CHỮ KÝ/logic với `PermissionsService.invalidate()` (xem
   * đó để biết lý do quét toàn bộ key thay vì dựng lại đúng 1 cacheKey).
   */
  invalidate(roleCode?: string, departmentId?: number | null, positionId?: number | null): void {
    // [AGENT] NEW CODE: báo cho FE biết ẩn/hiện UI vừa đổi (qua permSig trong /notifications/poll).
    this.versionService.bump();
    this.gen++;
    if (!roleCode) {
      this.cache.clear();
      return;
    }
    if (departmentId === undefined && positionId === undefined) {
      for (const key of this.cache.keys()) {
        if (key.startsWith(`${roleCode}:`)) this.cache.delete(key);
      }
      return;
    }
    const deptSegment = departmentId === undefined ? null : String(departmentId ?? 'global');
    const posSegment = positionId === undefined ? null : String(positionId ?? 'nopos');
    for (const key of this.cache.keys()) {
      const match = key.match(/^(.*):([^:]+):([^:]+):([^:]+)$/);
      if (!match) continue;
      const [, cachedRole, , cachedDept, cachedPos] = match;
      if (cachedRole !== roleCode) continue;
      if (deptSegment !== null && cachedDept !== deptSegment) continue;
      if (posSegment !== null && cachedPos !== posSegment) continue;
      this.cache.delete(key);
    }
  }

  private async loadHiddenKeysMap(
    roleCode: string,
    resource: string,
    departmentId?: number | null,
    positionId?: number | null,
  ): Promise<Set<string>> {
    const cacheKey = `${roleCode}:${resource}:${departmentId ?? 'global'}:${positionId ?? 'nopos'}`;
    // [Reset hệ thống] Giống PermissionsService: epoch đổi = cache cũ (mọi instance), lỗi đọc epoch = coi như khớp.
    const epoch = await this.versionService.getEpoch();
    const cached = this.cache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now() && (epoch === undefined || cached.epoch === undefined || cached.epoch === epoch)) {
      return cached.hidden;
    }

    const gen = this.gen;
    // 3 tập ĐIỀU KIỆN RỜI NHAU - GIỐNG HỆT `PermissionsService.loadRolePermissionMap()`.
    const whereConditions: Array<Record<string, any>> = [
      { role: { code: roleCode }, resource, departmentId: IsNull(), positionId: IsNull() },
    ];
    if (departmentId) {
      whereConditions.push({
        role: { code: roleCode },
        resource,
        departmentId,
        positionId: IsNull(),
      });
    }
    if (positionId) {
      whereConditions.push({
        role: { code: roleCode },
        resource,
        positionId,
        departmentId: IsNull(),
      });
    }

    const rows = await this.ruleRepo.find({ where: whereConditions });

    const globalRows = rows.filter((r) => r.departmentId == null && r.positionId == null);
    const deptRows = rows.filter((r) => r.departmentId != null);
    const posRows = rows.filter((r) => r.positionId != null);

    const hidden = new Set<string>();
    // Merge TUẦN TỰ: Global -> Department -> Position (tầng sau đè tầng
    // trước) - `visible=true` XOÁ khỏi tập ẩn (mở lại), `visible=false` THÊM
    // vào tập ẩn - KHÔNG được đổi thứ tự 3 vòng lặp này.
    for (const r of [...globalRows, ...deptRows, ...posRows]) {
      if (r.visible) {
        hidden.delete(r.elementKey);
      } else {
        hidden.add(r.elementKey);
      }
    }

    // [AUDIT a2] Nếu Admin vừa lưu rule (invalidate) TRONG LÚC query này đang chạy, `rows` có thể là dữ liệu trước khi
    // lưu - trả cho request hiện tại thì được, nhưng KHÔNG cache, nếu không trạng thái cũ bị giữ thêm tới 30 s.
    if (gen === this.gen)
      this.cache.set(cacheKey, {
        hidden,
        expiresAt: Date.now() + CACHE_TTL_MS,
        epoch,
      });
    return hidden;
  }

  /**
   * Tập `element_key` đang bị ẩn của 1 (role, resource), đã tính override
   * Department + Position. ĐÃ ĐỔI theo migration
   * `AddIsRootAdminToUsers1781000000000`: CHỈ Root Admin
   * (`roleCode === Role.ADMIN && isRootAdmin === true`) LUÔN trả về rỗng
   * (bypass cứng, đúng nguyên tắc "Root Admin không tự khoá mắt chính mình"
   * - xem PLAN mục 2.4, cùng tinh thần bypass Root Admin ở `PermissionGuard`).
   * Admin THƯỜNG (`role=admin` nhưng `isRootAdmin=false`) giờ đi qua ĐÚNG
   * `loadHiddenKeysMap()` như mọi role khác - CÓ THỂ bị Root Admin ẩn field/
   * tab qua trang "Phân quyền" như bình thường.
   */
  async getHiddenElementKeys(
    roleCode: string,
    resource: string,
    departmentId?: number | null,
    positionId?: number | null,
    isRootAdmin?: boolean,
  ): Promise<Set<string>> {
    if (roleCode === Role.ADMIN && isRootAdmin) return new Set();
    if (!isValidResource(resource)) return new Set();
    return this.loadHiddenKeysMap(roleCode, resource, departmentId, positionId);
  }

  /** Dùng cho endpoint self-service `GET /ui-visibility/my-hidden`. */
  async getMyHiddenElements(
    roleCode: string,
    resource: string,
    departmentId?: number | null,
    positionId?: number | null,
    isRootAdmin?: boolean,
  ): Promise<string[]> {
    const hidden = await this.getHiddenElementKeys(roleCode, resource, departmentId, positionId, isRootAdmin);
    return Array.from(hidden);
  }

  /**
   * Xoá field bị ẩn KHỎI object trả về (không set null - xem PLAN mục 2.5).
   * Dùng chung cho `findAll()`/`findOne()` của `CustomersService`. Mutate
   * trực tiếp object truyền vào (entity TypeORM đã build xong, chuẩn bị trả
   * về controller) - KHÔNG gọi `save()` sau bước này, KHÔNG ảnh hưởng DB.
   */
  stripHiddenCustomerFields<T extends Record<string, any>>(customer: T, hiddenKeys: Set<string>): T {
    if (hiddenKeys.size === 0) return customer;
    if (hiddenKeys.has('field:sales_assignment')) {
      delete customer.salesUserId;
      delete customer.salesUser;
      delete customer.activeAssignees;
    }
    if (hiddenKeys.has('field:marketing_assignment')) {
      delete customer.marketingUserId;
      delete customer.marketingUser;
    }
    if (hiddenKeys.has('field:assigned_date')) {
      delete customer.assignedDate;
    }
    if (hiddenKeys.has('field:closed_date')) {
      delete customer.closedDate;
    }
    return customer;
  }

  // ══════════════════════════════════════════════════════════════════════
  // Admin CRUD (quyền `roles.manage`, tái dùng - xem PLAN mục 4.4) - dùng
  // cho tab "Hiển thị dữ liệu" ở trang /phan-quyen.
  // ══════════════════════════════════════════════════════════════════════

  private assertValidResource(resource: string): void {
    if (!isValidResource(resource)) {
      throw new BadRequestException(`Resource "${resource}" không hợp lệ`);
    }
  }

  private assertValidElementKeys(resource: string, elementKeys: string[]): void {
    const catalogue = getElementKeysForResource(resource) ?? [];
    for (const key of elementKeys) {
      if (!catalogue.includes(key)) {
        throw new BadRequestException(
          `element_key "${key}" không thuộc danh mục hợp lệ của resource "${resource}"`,
        );
      }
    }
  }

  private async getRoleOrThrow(roleId: number): Promise<RoleEntity> {
    const role = await this.roleRepo.findOneBy({ id: roleId });
    if (!role) throw new NotFoundException('Role không tồn tại');
    return role;
  }

  /**
   * Toàn bộ rule của 1 (role, resource) - Global + mọi override Department +
   * mọi override Position, gom sẵn theo nhóm để FE vẽ 1 lần đủ cả 3 tab,
   * không cần gọi 3 API riêng như `roles.controller.ts` đang làm cho Action
   * Permission (đơn giản hoá số lượng endpoint - xem PLAN mục 4.4).
   */
  async getRoleRules(roleId: number, resource: string) {
    await this.getRoleOrThrow(roleId);
    this.assertValidResource(resource);

    const rows = await this.ruleRepo.find({
      where: { roleId, resource },
      relations: ['department', 'position'],
    });

    const global = rows
      .filter((r) => r.departmentId == null && r.positionId == null)
      .map((r) => ({ elementKey: r.elementKey, visible: r.visible }));

    const deptGrouped = new Map<number, { departmentId: number; departmentName?: string; rules: { elementKey: string; visible: boolean }[] }>();
    for (const r of rows.filter((r) => r.departmentId != null)) {
      if (!deptGrouped.has(r.departmentId as number)) {
        deptGrouped.set(r.departmentId as number, {
          departmentId: r.departmentId as number,
          departmentName: r.department?.name,
          rules: [],
        });
      }
      deptGrouped.get(r.departmentId as number)!.rules.push({ elementKey: r.elementKey, visible: r.visible });
    }

    const posGrouped = new Map<number, { positionId: number; positionName?: string; rules: { elementKey: string; visible: boolean }[] }>();
    for (const r of rows.filter((r) => r.positionId != null)) {
      if (!posGrouped.has(r.positionId as number)) {
        posGrouped.set(r.positionId as number, {
          positionId: r.positionId as number,
          positionName: r.position?.name,
          rules: [],
        });
      }
      posGrouped.get(r.positionId as number)!.rules.push({ elementKey: r.elementKey, visible: r.visible });
    }

    return {
      resource,
      elementKeys: getElementKeysForResource(resource) ?? [],
      global,
      departmentOverrides: Array.from(deptGrouped.values()),
      positionOverrides: Array.from(posGrouped.values()),
    };
  }

  /**
   * Ghi đè TOÀN BỘ rule ở ĐÚNG 1 scope (global/1 phòng ban/1 vị trí, xác
   * định bởi `dto.departmentId`/`dto.positionId`, KHÔNG được set cả hai) -
   * cùng style "replace toàn bộ" với `RolesService.updateDepartmentOverride()`.
   */
  async upsertRoleRules(roleId: number, dto: UpdateUiVisibilityRulesDto, callerId?: number) {
    const role = await this.getRoleOrThrow(roleId);
    this.assertValidResource(dto.resource);

    if (dto.departmentId != null && dto.positionId != null) {
      throw new BadRequestException(
        '1 rule chỉ được set departmentId HOẶC positionId, không cả hai (không phải ma trận tổ hợp Phòng ban x Vị trí)',
      );
    }
    if (dto.departmentId != null) {
      const dept = await this.departmentRepo.findOneBy({ id: dto.departmentId });
      if (!dept) throw new NotFoundException('Phòng ban không tồn tại');
    }
    if (dto.positionId != null) {
      const pos = await this.positionRepo.findOneBy({ id: dto.positionId });
      if (!pos) throw new NotFoundException('Vị trí không tồn tại');
    }
    this.assertValidElementKeys(dto.resource, dto.rules.map((r) => r.elementKey));
    // [AUDIT a2] 1 elementKey lặp lại trong mảng "replace toàn bộ" = dữ liệu mâu thuẫn (vd vừa ẩn vừa hiện). Scope
    // Phòng ban/Vị trí đụng uk_ui_visibility_rule -> 500; scope Toàn cục (NULL không bị UNIQUE chặn) sinh 2 dòng trùng
    // và kết quả merge phụ thuộc thứ tự dòng DB trả về.
    const seenKeys = new Set<string>();
    for (const r of dto.rules) {
      if (seenKeys.has(r.elementKey)) {
        throw new BadRequestException(
          `element_key "${r.elementKey}" bị lặp lại trong danh sách`,
        );
      }
      seenKeys.add(r.elementKey);
    }

    const deleteCriteria: Record<string, any> = {
      roleId,
      resource: dto.resource,
      departmentId: dto.departmentId ?? IsNull(),
      positionId: dto.positionId ?? IsNull(),
    };

    const queryRunner = this.dataSource.createQueryRunner();
    await queryRunner.connect();
    await queryRunner.startTransaction();
    try {
      // [AUDIT a2] Khoá pessimistic dòng role (giống RolesService.updateDepartmentOverride) để tuần tự hoá 2 lần lưu
      // CÙNG role tới gần nhau (double-click / 2 tab): không khoá thì cả 2 cùng delete rồi cùng insert -> scope Phòng
      // ban/Vị trí đụng UNIQUE (500), scope Toàn cục nhân đôi mọi dòng rule.
      await queryRunner.manager.findOne(RoleEntity, {
        where: { id: roleId },
        lock: { mode: 'pessimistic_write' },
      });

      // [AUDIT] Chụp lại rule CŨ của đúng scope này TRƯỚC khi delete - đây là
      // thao tác "ghi đè toàn bộ" nên nếu không lưu lại thì không thể truy vết
      // được trước đó field/tab nào đang bị ẩn.
      const oldRules = await queryRunner.manager.find(UiVisibilityRule, { where: deleteCriteria });

      await queryRunner.manager.delete(UiVisibilityRule, deleteCriteria);

      const newRows = dto.rules.map((r) =>
        queryRunner.manager.create(UiVisibilityRule, {
          roleId,
          resource: dto.resource,
          departmentId: dto.departmentId ?? null,
          positionId: dto.positionId ?? null,
          elementKey: r.elementKey,
          visible: r.visible,
        }),
      );
      await queryRunner.manager.save(newRows);
      await queryRunner.commitTransaction();

      this.invalidate(role.code, dto.departmentId ?? undefined, dto.positionId ?? undefined);

      if (callerId) {
        this.auditService.logActionAsync(
          callerId,
          'SET_ROLE_UI_VISIBILITY',
          'role',
          roleId,
          this.buildVisibilityAuditPayload(role.code, dto.resource, dto.departmentId, dto.positionId, oldRules),
          this.buildVisibilityAuditPayload(role.code, dto.resource, dto.departmentId, dto.positionId, newRows),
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

  /** Reset đúng 1 scope về mặc định (không còn rule nào -> mọi thứ HIỆN hết). */
  async deleteRoleRules(roleId: number, query: UiVisibilityScopeQueryDto, callerId?: number) {
    const role = await this.getRoleOrThrow(roleId);
    this.assertValidResource(query.resource);

    if (query.departmentId != null && query.positionId != null) {
      throw new BadRequestException('Không được truyền cả departmentId lẫn positionId cùng lúc');
    }

    const criteria = {
      roleId,
      resource: query.resource,
      departmentId: query.departmentId ?? IsNull(),
      positionId: query.positionId ?? IsNull(),
    };

    // [AUDIT] Lấy rule sẽ bị xoá TRƯỚC khi delete để truy vết được sau này.
    const oldRules = await this.ruleRepo.find({ where: criteria });

    await this.ruleRepo.delete(criteria);

    this.invalidate(role.code, query.departmentId ?? undefined, query.positionId ?? undefined);

    if (callerId) {
      this.auditService.logActionAsync(
        callerId,
        'DELETE_ROLE_UI_VISIBILITY',
        'role',
        roleId,
        this.buildVisibilityAuditPayload(role.code, query.resource, query.departmentId, query.positionId, oldRules),
        null,
      );
    }
    return { success: true };
  }

  /**
   * Payload audit thống nhất cho SET/DELETE: kèm đủ scope (role/resource/
   * phòng ban/vị trí) + danh sách rule gọn (elementKey, visible) - không lưu
   * nguyên entity để log gọn và đọc được.
   */
  private buildVisibilityAuditPayload(
    roleCode: string,
    resource: string,
    departmentId: number | null | undefined,
    positionId: number | null | undefined,
    rules: Array<{ elementKey: string; visible: boolean }>,
  ) {
    return {
      roleCode,
      resource,
      departmentId: departmentId ?? null,
      positionId: positionId ?? null,
      rules: rules.map((r) => ({ elementKey: r.elementKey, visible: r.visible })),
    };
  }
}