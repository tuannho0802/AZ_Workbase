import {
  Injectable,
  NotFoundException,
  ConflictException,
  BadRequestException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, IsNull, Not, Repository } from 'typeorm';
import { CustomerStatus } from '../../database/entities/customer-status.entity';
import { Customer } from '../../database/entities/customer.entity';
import { CreateCustomerStatusDto } from './dto/create-customer-status.dto';
import { UpdateCustomerStatusDto } from './dto/update-customer-status.dto';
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

/**
 * CustomerStatusesService - CRUD "Trạng thái khách hàng", thay thế ENUM cứng
 * cũ ở `customers.status` - xem `CreateCustomerStatuses1781400000000`.
 */
@Injectable()
export class CustomerStatusesService {
  constructor(
    @InjectRepository(CustomerStatus)
    private readonly statusRepo: Repository<CustomerStatus>,
    @InjectRepository(Customer)
    private readonly customerRepo: Repository<Customer>,
    private readonly auditService: AuditService,
  ) {}

  /**
   * `inUseCount` KHÔNG lưu trong entity (chỉ tính động từ `customers.status`,
   * cột free-text sau migration, không có FK) - FE dùng số này để: (1) hiển
   * thị ngay trong bảng quản lý ("Đang dùng: N khách hàng"), (2) quyết định
   * có cần bắt buộc chọn `fallbackCode` khi xoá hay không (xem `remove()`)
   * TRƯỚC KHI user bấm Xoá, tránh phải bấm rồi mới biết cần chọn fallback.
   * 1 query GROUP BY duy nhất, không N+1 theo từng status.
   */
  async findAll(): Promise<(CustomerStatus & { inUseCount: number })[]> {
    const statuses = await this.statusRepo.find({
      order: { sortOrder: 'ASC', id: 'ASC' },
    });
    if (statuses.length === 0) return [];

    const counts = await this.customerRepo
      .createQueryBuilder('customer')
      .select('customer.status', 'status')
      .addSelect('COUNT(*)', 'count')
      .groupBy('customer.status')
      .getRawMany<{ status: string; count: string }>();
    const countMap = new Map(counts.map((c) => [c.status, Number(c.count)]));

    return statuses.map((s) => ({
      ...s,
      inUseCount: countMap.get(s.code) ?? 0,
    }));
  }

  async findOne(id: number): Promise<CustomerStatus> {
    const status = await this.statusRepo.findOne({ where: { id } });
    if (!status) {
      throw new NotFoundException(`Không tìm thấy trạng thái với ID ${id}`);
    }
    return status;
  }

  /**
   * [B2-02] Tên hiển thị trùng (khác hoa/thường hoặc dư khoảng trắng) -> dropdown "Trạng thái" có 2 mục giống hệt,
   * nhân viên chọn nhầm. Collation `utf8mb4_unicode_ci` so sánh KHÔNG phân biệt hoa/thường NHƯNG cũng không phân
   * biệt dấu ("Mới" = "Mời") -> chỉ dùng DB để lọc ứng viên, so khớp thật (giữ dấu) ở JS.
   */
  private async assertNameAvailable(
    name: string,
    excludeId?: number,
  ): Promise<void> {
    const norm = (v: string) => v.trim().toLocaleLowerCase('vi');
    const candidates = await this.statusRepo.find({ where: { name } });
    const dup = (candidates ?? []).find(
      (c) => c.id !== excludeId && norm(c.name ?? '') === norm(name),
    );
    if (dup) {
      throw new ConflictException(
        `Tên trạng thái "${name}" đã được dùng cho mã "${dup.code}"`,
      );
    }
  }

  async create(
    dto: CreateCustomerStatusDto,
    callerId?: number,
  ): Promise<CustomerStatus> {
    const existing = await this.statusRepo.findOne({
      where: { code: dto.code },
    });
    if (existing) {
      throw new ConflictException(`Mã trạng thái "${dto.code}" đã tồn tại`);
    }
    const name = dto.name.trim();
    await this.assertNameAvailable(name);

    const status = this.statusRepo.create({
      code: dto.code,
      name,
      description: dto.description ?? null,
      isSystem: false,
      color: dto.color ?? '#1890ff',
      sortOrder: dto.sortOrder ?? 0,
    });
    let saved: CustomerStatus;
    try {
      saved = await this.statusRepo.save(status);
    } catch (err) {
      // [B2-01] Double click "Lưu": cả 2 request qua bước kiểm tra, request sau đụng UNIQUE(code) -> 409 thay vì 500.
      if (isDuplicateEntry(err))
        throw new ConflictException(`Mã trạng thái "${dto.code}" đã tồn tại`);
      throw err;
    }
    if (callerId) {
      this.auditService.logActionAsync(
        callerId,
        'CREATE_CUSTOMER_STATUS',
        'customer_status',
        saved.id,
        null,
        saved,
      );
    }
    return saved;
  }

  async update(
    id: number,
    dto: UpdateCustomerStatusDto,
    callerId?: number,
  ): Promise<CustomerStatus> {
    const status = await this.findOne(id);
    const before = { ...status };

    // [B2-03] Chỉ UPDATE đúng các field có trong request. Trước đây `save(entity)` ghi lại MỌI field của bản đọc
    // ở đầu request -> 2 admin sửa song song (A đổi tên, B kéo thả thứ tự) thì request sau ghi đè tên cũ lên.
    const patch: Partial<
      Pick<CustomerStatus, 'name' | 'description' | 'color' | 'sortOrder'>
    > = {};
    if (dto.name !== undefined) {
      const name = dto.name.trim();
      if (
        name.toLocaleLowerCase('vi') !==
        (status.name ?? '').trim().toLocaleLowerCase('vi')
      ) {
        await this.assertNameAvailable(name, id);
      }
      patch.name = name;
    }
    if (dto.description !== undefined)
      patch.description = dto.description ?? null;
    if (dto.color !== undefined) patch.color = dto.color;
    if (dto.sortOrder !== undefined) patch.sortOrder = dto.sortOrder;

    if (Object.keys(patch).length > 0) {
      await this.statusRepo.update(id, patch);
    }
    const saved = await this.findOne(id);
    if (callerId) {
      this.auditService.logActionAsync(
        callerId,
        'UPDATE_CUSTOMER_STATUS',
        'customer_status',
        saved.id,
        before,
        saved,
      );
    }
    return saved;
  }

  /**
   * ⚠️ KHÔNG xoá trạng thái hệ thống (`isSystem = true`, 9 giá trị seed từ
   * migration `CreateCustomerStatuses1781400000000`) - đúng nguyên tắc
   * `PositionsService.remove()`. Với trạng thái tuỳ chỉnh (`isSystem =
   * false`) đang có customer dùng (cột `customers.status` là free-text sau
   * migration, không có FK), thay vì chặn cứng như trước, BÂY GIỜ cho phép
   * xoá kèm "fallback": mọi customer đang có `status = code cũ` sẽ được
   * chuyển sang `fallbackCode` do người dùng chọn (UI bắt buộc chọn - xem
   * `CustomerStatusesController.remove()` + modal xoá ở FE) TRƯỚC khi status
   * cũ bị xoá, tránh làm "mồ côi" dữ liệu như pattern cũ nhưng không cần
   * người dùng phải tự sửa từng khách hàng trước.
   *
   * `fallbackCode` CHƯA truyền + đang có customer dùng -> ném lỗi rõ ràng
   * (kèm số lượng) để FE hiện modal bắt chọn, KHÔNG tự ý chọn hộ 1 fallback
   * mặc định nào - đây là quyết định nghiệp vụ, phải do người xoá chọn.
   */
  async remove(
    id: number,
    fallbackCode?: string,
    callerId?: number,
  ): Promise<{ deleted: true; reassignedCount: number }> {
    const status = await this.findOne(id);

    if (status.isSystem) {
      throw new BadRequestException(
        `Không thể xoá trạng thái hệ thống "${status.name}"`,
      );
    }

    // withDeleted: KH trong Thùng rác vẫn giữ mã trạng thái (cột chữ, không FK) -> bỏ sót thì xoá được trạng thái
    // nhưng KH khôi phục ra mang mã "mồ côi" không còn trong danh mục.
    const [inUseCount, trashedCount] = await Promise.all([
      this.customerRepo.count({
        where: { status: status.code },
        withDeleted: true,
      }),
      this.customerRepo.count({
        where: { status: status.code, deletedAt: Not(IsNull()) },
        withDeleted: true,
      }),
    ]);

    let fallbackStatus: CustomerStatus | null = null;
    if (inUseCount > 0) {
      if (!fallbackCode) {
        throw this.needFallbackError(status, inUseCount, trashedCount);
      }
      if (fallbackCode === status.code) {
        throw new BadRequestException(
          'Trạng thái thay thế không được trùng với trạng thái đang xoá',
        );
      }
      fallbackStatus = await this.statusRepo.findOne({
        where: { code: fallbackCode },
      });
      if (!fallbackStatus) {
        throw new BadRequestException(
          `Trạng thái thay thế "${fallbackCode}" không tồn tại`,
        );
      }
    } else if (fallbackCode && fallbackCode !== status.code) {
      // Lúc kiểm tra chưa ai dùng, nhưng FE vẫn gửi fallback -> giữ lại để chuyển cả KH vừa được gán sau bước đếm.
      fallbackStatus = await this.statusRepo.findOne({
        where: { code: fallbackCode },
      });
    }

    // Transaction: chuyển dữ liệu customer (nếu có) + xoá status phải cùng
    // thành công hoặc cùng rollback - tránh trạng thái nửa vời (đã chuyển
    // hết customer sang fallback nhưng status cũ vẫn còn, hoặc ngược lại).
    //
    // [B2-04/B2-05] Các bước kiểm tra ở trên chạy NGOÀI transaction -> giữa lúc kiểm tra và lúc xoá có thể:
    //   - Admin khác xoá chính fallback (fallback lúc đó chưa ai dùng) -> KH bị chuyển sang mã mồ côi;
    //   - KH được gán trạng thái này (sửa đơn lẻ / đổi hàng loạt / hoàn tác) -> KH mang mã mồ côi;
    //   - 2 lần bấm Xoá đồng thời.
    // Nên khoá FOR UPDATE cả 2 dòng status (theo id tăng dần, tránh deadlock) rồi kiểm tra/đếm lại TRONG transaction.
    let reassignedCount = 0;
    await this.statusRepo.manager.transaction(async (manager) => {
      const lockIds = [
        status.id,
        ...(fallbackStatus ? [fallbackStatus.id] : []),
      ].sort((a, b) => a - b);
      const locked = await manager.find(CustomerStatus, {
        where: { id: In(lockIds) },
        order: { id: 'ASC' },
        lock: { mode: 'pessimistic_write' },
      });
      const lockedIds = new Set(locked.map((s) => s.id));
      if (!lockedIds.has(status.id)) {
        throw new NotFoundException(
          `Không tìm thấy trạng thái với ID ${id} (có thể vừa bị xoá)`,
        );
      }
      if (fallbackStatus && !lockedIds.has(fallbackStatus.id)) {
        if (inUseCount > 0) {
          throw new BadRequestException(
            `Trạng thái thay thế "${fallbackStatus.code}" vừa bị xoá, vui lòng chọn trạng thái khác`,
          );
        }
        fallbackStatus = null;
      }

      if (fallbackStatus) {
        // UPDATE không lọc deleted_at -> chuyển cả KH trong Thùng rác.
        const res = await manager.update(
          Customer,
          { status: status.code },
          { status: fallbackStatus.code },
        );
        reassignedCount =
          typeof res?.affected === 'number' ? res.affected : inUseCount;
      } else {
        // Đếm lại có khoá đọc (index customers.status -> chỉ khoá các dòng/khoảng của mã này), chặn KH được gán
        // trạng thái này chen vào giữa lúc đếm và lúc xoá.
        const nowInUse = await manager.count(Customer, {
          where: { status: status.code },
          withDeleted: true,
          lock: { mode: 'pessimistic_read' },
        });
        if (nowInUse > 0) {
          throw this.needFallbackError(status, nowInUse, 0);
        }
      }
      await manager.remove(CustomerStatus, status);
    });

    if (callerId) {
      this.auditService.logActionAsync(
        callerId,
        'DELETE_CUSTOMER_STATUS',
        'customer_status',
        id,
        status,
        { reassignedCount },
      );
    }

    return { deleted: true, reassignedCount };
  }

  private needFallbackError(
    status: CustomerStatus,
    inUseCount: number,
    trashedCount: number,
  ): BadRequestException {
    return new BadRequestException(
      `Đang có ${inUseCount} khách hàng dùng trạng thái "${status.name}"` +
        (trashedCount > 0
          ? ` (gồm ${trashedCount} khách trong Thùng rác). `
          : '. ') +
        'Vui lòng chọn trạng thái thay thế (fallbackCode) để chuyển dữ liệu trước khi xoá.',
    );
  }
}
