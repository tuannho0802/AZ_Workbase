import {
  Injectable,
  NotFoundException,
  ConflictException,
  BadRequestException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, Repository, In } from 'typeorm';
import { AssignmentGroupConfig } from '../../database/entities/assignment-group-config.entity';
import { AssignmentGroupConfigDepartment } from '../../database/entities/assignment-group-config-department.entity';
import { AssignmentGroupConfigPosition } from '../../database/entities/assignment-group-config-position.entity';
import { User } from '../../database/entities/user.entity';
import { Department } from '../../database/entities/department.entity';
import { Position } from '../../database/entities/position.entity';
import { ApprovalStatus } from '../../common/enums/approval-status.enum';
import { CreateAssignmentGroupDto } from './dto/create-assignment-group.dto';
import { UpdateAssignmentGroupDto } from './dto/update-assignment-group.dto';
import { AuditService } from '../audit/audit.service';

/** Lỗi UNIQUE của MySQL (2 request ghi cùng lúc vượt qua bước kiểm tra trước). */
function isDuplicateEntry(err: unknown): boolean {
  const e = err as {
    code?: string;
    errno?: number;
    driverError?: { code?: string; errno?: number };
  };
  return (
    e?.code === 'ER_DUP_ENTRY' ||
    e?.errno === 1062 ||
    e?.driverError?.code === 'ER_DUP_ENTRY' ||
    e?.driverError?.errno === 1062
  );
}

const uniqueIds = (ids: number[] | undefined): number[] =>
  Array.from(new Set(ids ?? []));

/**
 * AssignmentGroupsService - "Quản lý phụ trách" (xem
 * PLAN_POSITION_FIELD_VISIBILITY_ASSIGNMENT_GROUPS.md mục 3.6). Thay thế
 * hardcode FE `.find((d) => d.name.includes('kinh doanh'))` bằng bảng cấu
 * hình Admin tự sửa qua UI: "nhóm phụ trách X gồm N Phòng ban (BẮT BUỘC >=1)
 * + N Vị trí (TUỲ CHỌN)".
 *
 * ⚠️ CHƯA có nơi nào trong `customers` module gọi `resolveUsers()` - service
 * này độc lập, dùng dần khi FE chuyển đổi (xem comment đầu migration
 * 1781100000000). Không phá hành vi hardcode hiện tại.
 */
@Injectable()
export class AssignmentGroupsService {
  constructor(
    @InjectRepository(AssignmentGroupConfig)
    private readonly configRepo: Repository<AssignmentGroupConfig>,
    @InjectRepository(AssignmentGroupConfigDepartment)
    private readonly deptRepo: Repository<AssignmentGroupConfigDepartment>,
    @InjectRepository(AssignmentGroupConfigPosition)
    private readonly posRepo: Repository<AssignmentGroupConfigPosition>,
    @InjectRepository(User)
    private readonly userRepo: Repository<User>,
    private readonly auditService: AuditService,
  ) {}

  async findAll(): Promise<AssignmentGroupConfig[]> {
    return this.configRepo.find({
      relations: [
        'departments',
        'departments.department',
        'positions',
        'positions.position',
      ],
      order: { name: 'ASC' },
    });
  }

  async findOne(id: number): Promise<AssignmentGroupConfig> {
    const config = await this.configRepo.findOne({
      where: { id },
      relations: [
        'departments',
        'departments.department',
        'positions',
        'positions.position',
      ],
    });
    if (!config) {
      throw new NotFoundException(`Không tìm thấy config với ID ${id}`);
    }
    return config;
  }

  private async findByKeyOrThrow(key: string): Promise<AssignmentGroupConfig> {
    const config = await this.configRepo.findOne({ where: { key } });
    if (!config) {
      throw new NotFoundException(
        `Không tìm thấy "Quản lý phụ trách" với key "${key}"`,
      );
    }
    return config;
  }

  /**
   * [B2-07] create/update/replace trước đây KHÔNG nằm trong transaction:
   *  - departmentIds/positionIds không tồn tại -> lỗi FK SAU KHI đã lưu config (create) hoặc SAU KHI đã xoá hết
   *    phòng ban cũ (update) -> config "mồ côi" chiếm key (tạo lại báo 409) / config mất sạch phòng ban (dropdown
   *    Sales/Marketing trống trơn ở mọi trang) dù API trả 500;
   *  - mảng có id lặp `[1,1]` -> đụng UNIQUE(config_id, department_id) -> 500 + dữ liệu nửa vời;
   *  - double click "Lưu" (2 PATCH song song): cả 2 cùng xoá rồi cùng chèn -> request sau đụng UNIQUE -> 500.
   * Nay: khử trùng id, kiểm tra id tồn tại, khoá dòng config (FOR UPDATE) và làm mọi bước trong 1 transaction.
   */
  async create(
    dto: CreateAssignmentGroupDto,
    callerId?: number,
  ): Promise<AssignmentGroupConfig> {
    const existing = await this.configRepo.findOne({ where: { key: dto.key } });
    if (existing) {
      throw new ConflictException(`Key "${dto.key}" đã tồn tại`);
    }
    const departmentIds = uniqueIds(dto.departmentIds);
    const positionIds = uniqueIds(dto.positionIds);

    let configId: number;
    try {
      configId = await this.configRepo.manager.transaction(async (em) => {
        await this.assertRefsExist(em, departmentIds, positionIds);
        const config = await em.save(
          AssignmentGroupConfig,
          em.create(AssignmentGroupConfig, {
            key: dto.key,
            name: dto.name,
            description: dto.description ?? null,
            isSystem: false,
            ...(dto.color !== undefined ? { color: dto.color } : {}),
          }),
        );
        await this.replaceDepartments(em, config.id, departmentIds);
        await this.replacePositions(em, config.id, positionIds);
        return config.id;
      });
    } catch (err) {
      // Double click "Tạo": request sau đụng UNIQUE(key) -> 409 thay vì 500.
      if (isDuplicateEntry(err))
        throw new ConflictException(`Key "${dto.key}" đã tồn tại`);
      throw err;
    }

    const result = await this.findOne(configId);
    if (callerId) {
      this.auditService.logActionAsync(
        callerId,
        'CREATE_ASSIGNMENT_GROUP',
        'assignment_group',
        result.id,
        null,
        result,
      );
    }
    return result;
  }

  async update(
    id: number,
    dto: UpdateAssignmentGroupDto,
    callerId?: number,
  ): Promise<AssignmentGroupConfig> {
    const before = await this.findOne(id);
    const departmentIds = uniqueIds(dto.departmentIds);
    const positionIds = uniqueIds(dto.positionIds);

    await this.configRepo.manager.transaction(async (em) => {
      // Khoá dòng config: 2 PATCH song song chạy tuần tự, không xen kẽ "xoá - xoá - chèn - chèn".
      const locked = await em.findOne(AssignmentGroupConfig, {
        where: { id },
        lock: { mode: 'pessimistic_write' },
      });
      if (!locked) {
        throw new NotFoundException(`Không tìm thấy config với ID ${id}`);
      }
      await this.assertRefsExist(em, departmentIds, positionIds);

      // Chỉ UPDATE field có gửi lên (không ghi lại bản đọc cũ đè lên thay đổi của request khác).
      const patch: Partial<
        Pick<AssignmentGroupConfig, 'name' | 'description' | 'color'>
      > = {};
      if (dto.name !== undefined) patch.name = dto.name;
      if (dto.description !== undefined)
        patch.description = dto.description ?? null;
      if (dto.color !== undefined) patch.color = dto.color;
      if (Object.keys(patch).length > 0) {
        await em.update(AssignmentGroupConfig, { id }, patch);
      }

      await this.replaceDepartments(em, id, departmentIds);
      await this.replacePositions(em, id, positionIds);
    });

    const result = await this.findOne(id);
    if (callerId) {
      this.auditService.logActionAsync(
        callerId,
        'UPDATE_ASSIGNMENT_GROUP',
        'assignment_group',
        id,
        before,
        result,
      );
    }
    return result;
  }

  async remove(id: number, callerId?: number): Promise<{ deleted: true }> {
    const config = await this.findOne(id);
    if (config.isSystem) {
      throw new BadRequestException(
        `Không thể xoá config hệ thống "${config.name}"`,
      );
    }
    await this.configRepo.delete(id);
    if (callerId) {
      this.auditService.logActionAsync(
        callerId,
        'DELETE_ASSIGNMENT_GROUP',
        'assignment_group',
        id,
        config,
        null,
      );
    }
    return { deleted: true };
  }

  /** Mọi department/position phải tồn tại - trả 400 rõ ràng thay vì để lỗi FK thành 500. */
  private async assertRefsExist(
    em: EntityManager,
    departmentIds: number[],
    positionIds: number[],
  ): Promise<void> {
    if (departmentIds.length > 0) {
      const found = await em.find(Department, {
        where: { id: In(departmentIds) },
        select: ['id'],
      });
      const ok = new Set(found.map((d) => d.id));
      const missing = departmentIds.filter((x) => !ok.has(x));
      if (missing.length > 0)
        throw new BadRequestException(
          `Phòng ban không tồn tại: ${missing.join(', ')}`,
        );
    }
    if (positionIds.length > 0) {
      const found = await em.find(Position, {
        where: { id: In(positionIds) },
        select: ['id'],
      });
      const ok = new Set(found.map((p) => p.id));
      const missing = positionIds.filter((x) => !ok.has(x));
      if (missing.length > 0)
        throw new BadRequestException(
          `Vị trí không tồn tại: ${missing.join(', ')}`,
        );
    }
  }

  private async replaceDepartments(
    em: EntityManager,
    configId: number,
    departmentIds: number[],
  ): Promise<void> {
    await em.delete(AssignmentGroupConfigDepartment, { configId });
    if (departmentIds.length === 0) return;
    await em.insert(
      AssignmentGroupConfigDepartment,
      departmentIds.map((departmentId) => ({ configId, departmentId })),
    );
  }

  private async replacePositions(
    em: EntityManager,
    configId: number,
    positionIds: number[],
  ): Promise<void> {
    await em.delete(AssignmentGroupConfigPosition, { configId });
    if (positionIds.length === 0) return;
    await em.insert(
      AssignmentGroupConfigPosition,
      positionIds.map((positionId) => ({ configId, positionId })),
    );
  }

  /**
   * Danh sách user hợp lệ cho 1 config, theo đúng thuật toán mục 3.6 của
   * PLAN: isActive + approved + department BẮT BUỘC khớp + position TUỲ
   * CHỌN (không có dòng position nào = không lọc thêm).
   *
   * Config không có phòng ban nào (chưa cấu hình) → trả rỗng, KHÔNG fallback
   * "tất cả phòng ban" (tránh lộ data ngoài ý muốn nếu Admin quên cấu hình).
   */
  // ⚠️ SỬA (2026-09-10, rà soát GroupManagersModal.tsx): trước đây chỉ
  // `select: ['id', 'name']` -> dropdown "Nhân viên Content" ở FE thiếu hẳn
  // department/role/position để vẽ dropdown chi tiết như `SalesUserSelect`
  // (dùng chung nguồn `GET /users/all`). Đổi sang JOIN 'department'+'position'
  // đối xứng `UsersService.findEmployees()`, trả về đủ field FE cần - không
  // đổi logic lọc (department/position theo config), chỉ đổi field trả về.
  async resolveUsers(
    key: string,
  ): Promise<
    Pick<User, 'id' | 'name' | 'email' | 'role' | 'department' | 'position'>[]
  > {
    const config = await this.findByKeyOrThrow(key);

    const [deptRows, posRows] = await Promise.all([
      this.deptRepo.find({ where: { configId: config.id } }),
      this.posRepo.find({ where: { configId: config.id } }),
    ]);

    const departmentIds = deptRows.map((d) => d.departmentId);
    if (departmentIds.length === 0) {
      return [];
    }

    const where: Record<string, unknown> = {
      isActive: true,
      approvalStatus: ApprovalStatus.APPROVED,
      departmentId: In(departmentIds),
    };
    const positionIds = posRows.map((p) => p.positionId);
    if (positionIds.length > 0) {
      where.positionId = In(positionIds);
    }

    const users = await this.userRepo.find({
      where,
      relations: ['department', 'position'],
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        // ⚠️ MỚI (rà soát dropdown lọc "Sales (Phòng Kinh Doanh)"/"Marketing
        // (Phòng Marketing)" ở CustomerFilters.tsx + "Data Owner"/"Lọc theo
        // Sales" ở chia-data/page.tsx) - thêm `color` để FE vẽ Tag Phòng
        // ban/Vị trí ĐÚNG màu Admin đã cấu hình (giống hệt `userOptions` ở
        // modal Chia data, nguồn `/users/all` vốn đã có sẵn field này qua
        // full relation, không bị giới hạn bởi `select` như ở đây).
        department: { id: true, name: true, color: true },
        position: { id: true, name: true, code: true, color: true },
      },
      order: { name: 'ASC' },
    });
    return users;
  }
}
