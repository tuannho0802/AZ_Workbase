import { Injectable, NotFoundException, ConflictException, BadRequestException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Not, Repository } from 'typeorm';
import { Position } from '../../database/entities/position.entity';
import { User } from '../../database/entities/user.entity';
import { CreatePositionDto } from './dto/create-position.dto';
import { UpdatePositionDto } from './dto/update-position.dto';
import { AuditService } from '../audit/audit.service';

/**
 * PositionsService - CRUD "Vị trí" (xem PLAN_POSITION_FIELD_VISIBILITY_ASSIGNMENT_GROUPS.md
 * mục 3.1). Position là bảng cấu hình TOÀN CỤC (không theo phòng ban, dù có
 * cột `departmentId` chỉ mang tính gợi ý hiển thị - xem entity).
 */
@Injectable()
export class PositionsService {
  constructor(
    @InjectRepository(Position)
    private readonly positionRepo: Repository<Position>,
    @InjectRepository(User)
    private readonly userRepo: Repository<User>,
    private readonly auditService: AuditService,
  ) {}

  async findAll(): Promise<Position[]> {
    return this.positionRepo.find({
      relations: ['department'],
      order: { name: 'ASC' },
    });
  }

  // Public - dùng cho form đăng ký tài khoản (POST /auth/register), KHÔNG
  // cần đăng nhập. Position không có cột `isActive` (khác Department) nên
  // trả toàn bộ danh mục, chỉ giới hạn 2 field id/name giống đúng
  // DepartmentsService.findAllPublic() (không lộ description/isSystem).
  async findAllPublic(): Promise<{ id: number; name: string; color: string }[]> {
    return this.positionRepo.find({
      order: { name: 'ASC' },
      // ⚠️ MỚI - thêm `color` (đối xứng DepartmentsService.findAllPublic(),
      // không nhạy cảm, không lộ description/isSystem) để form đăng ký công
      // khai vẽ được Tag màu đồng bộ với dropdown chọn Vị trí khác.
      select: ['id', 'name', 'color'],
    });
  }

  async findOne(id: number): Promise<Position> {
    const position = await this.positionRepo.findOne({
      where: { id },
      relations: ['department'],
    });
    if (!position) {
      throw new NotFoundException(`Không tìm thấy vị trí với ID ${id}`);
    }
    return position;
  }

  async create(dto: CreatePositionDto, callerId?: number): Promise<Position> {
    const existing = await this.positionRepo.findOne({ where: { code: dto.code } });
    if (existing) {
      throw new ConflictException(`Mã vị trí "${dto.code}" đã tồn tại`);
    }

    const position = this.positionRepo.create({
      code: dto.code,
      name: dto.name,
      departmentId: dto.departmentId ?? null,
      description: dto.description ?? null,
      isSystem: false,
      ...(dto.color !== undefined ? { color: dto.color } : {}),
    });
    const saved = await this.positionRepo.save(position);
    if (callerId) {
      this.auditService.logActionAsync(callerId, 'CREATE_POSITION', 'position', saved.id, null, saved);
    }
    return saved;
  }

  async update(id: number, dto: UpdatePositionDto, callerId?: number): Promise<Position> {
    const position = await this.findOne(id);
    const before = { ...position };

    if (dto.name !== undefined) position.name = dto.name;
    if (dto.description !== undefined) position.description = dto.description ?? null;
    if (dto.color !== undefined) position.color = dto.color;

    // ⚠️ FIX BUG THẬT (TypeORM Relation Precedence - cùng lỗi đã sửa ở
    // `UsersService.update()`/`CustomersService.update()`, xem
    // `SKILL_NESTJS_BACKEND.md` mục 13): `findOne()` ở trên load kèm
    // `relations: ['department']`, nên `position.department` VẪN còn trỏ
    // Department CŨ trong bộ nhớ. Trước đây chỉ sửa `position.departmentId`
    // (cột FK thô) mà không đụng object quan hệ - TypeORM ưu tiên
    // `position.department` cũ khi `.save()`, ghi ĐÈ NGƯỢC `department_id`
    // xuống DB - không lỗi gì, nhưng đổi/gỡ phòng ban của 1 Vị trí bị bỏ
    // qua âm thầm. Đồng bộ CẢ 2 (cột FK + object quan hệ) trước khi save.
    if (dto.departmentId !== undefined) {
      position.departmentId = dto.departmentId ?? null;
      position.department = dto.departmentId == null ? null : ({ id: dto.departmentId } as any);
    }

    const saved = await this.positionRepo.save(position);
    if (callerId) {
      this.auditService.logActionAsync(callerId, 'UPDATE_POSITION', 'position', saved.id, before, saved);
    }
    return saved;
  }

  /**
   * ⚠️ KHÔNG xoá Position đang có User gán (dù FK `users.position_id` là
   * `ON DELETE SET NULL` nên về mặt kỹ thuật xoá vẫn không lỗi/mất dữ liệu
   * User) - chặn tường minh ở đây để Admin PHẢI chủ động gỡ/đổi Position
   * cho các User đó trước, tránh vô tình làm mất override đang áp dụng cho
   * họ mà không nhận ra (đúng nguyên tắc PLAN mục 3.1: "KHÔNG xoá cứng 1
   * Position đang có User gán").
   */
  async remove(id: number, callerId?: number): Promise<{ deleted: true }> {
    const position = await this.findOne(id);

    if (position.isSystem) {
      throw new BadRequestException(`Không thể xoá vị trí hệ thống "${position.name}"`);
    }

    // withDeleted: NV trong Thùng rác vẫn gán vị trí; bỏ sót thì xoá được, FK SET NULL lặng lẽ gỡ vị trí của họ
    // -> khôi phục ra mất vị trí (và mất override quyền theo vị trí) mà không ai biết.
    const [usersCount, trashedCount] = await Promise.all([
      this.userRepo.count({ where: { positionId: id }, withDeleted: true }),
      this.userRepo.count({ where: { positionId: id, deletedAt: Not(IsNull()) }, withDeleted: true }),
    ]);
    if (usersCount > 0) {
      throw new BadRequestException(
        `Không thể xoá vị trí "${position.name}" - đang có ${usersCount} nhân viên gán vị trí này` +
          (trashedCount > 0 ? ` (gồm ${trashedCount} trong Thùng rác). ` : '. ') +
          'Vui lòng đổi/gỡ vị trí cho các nhân viên đó trước khi xoá.',
      );
    }

    await this.positionRepo.delete(id);
    if (callerId) {
      this.auditService.logActionAsync(callerId, 'DELETE_POSITION', 'position', id, position, null);
    }
    return { deleted: true };
  }
}