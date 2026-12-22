import { Injectable, ForbiddenException, HttpException, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, Brackets, IsNull, In, SelectQueryBuilder } from 'typeorm';
import { Customer } from '../../database/entities/customer.entity';
import { CustomerStatus } from '../../database/entities/customer-status.entity';
import { CreateCustomerDto } from './dto/create-customer.dto';
import { UpdateCustomerDto } from './dto/update-customer.dto';
import { CustomerFiltersDto } from './dto/customer-filters.dto';
import { UpdateAssignmentDto } from './dto/update-assignment.dto';
import { Role } from '../../common/enums/role.enum';
import { PermissionScope } from '../../database/entities/role-permission.entity';
import { User } from '../../database/entities/user.entity';
import { Department } from '../../database/entities/department.entity';
import { Utm } from '../../database/entities/utm.entity';
import { DepartmentManager } from '../../database/entities/department-manager.entity';
import { DepartmentManagerHelper } from '../departments/helpers/department-manager.helper';
import {
  DuplicatePhoneException,
  CustomerNotFoundException,
  UnauthorizedCustomerAccessException,
} from './exceptions/customer.exceptions';
import { CustomerNote } from '../../database/entities/customer-note.entity';
import { Deposit } from '../../database/entities/deposit.entity';
import { Withdrawal } from '../../database/entities/withdrawal.entity';
import {
  CustomerAssignment,
  AssignmentStatus,
} from '../../database/entities/customer-assignment.entity';
import { CustomerGroupMembership } from '../../database/entities/customer-group-membership.entity';
import { CreateCustomerNoteDto } from './dto/create-customer-note.dto';
import { UpdateCustomerNoteDto } from './dto/update-customer-note.dto';
import { PermissionsService } from '../permissions/permissions.service';
import { CreateDepositDto } from './dto/create-deposit.dto';
import { UpdateDepositNoteDto } from './dto/update-deposit-note.dto';
import {
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import { todayVnStr } from '../../common/utils/date-vn.util';
import { vnDayStartUtc, shiftDateStr } from './customers-invalid-stats.service';
import { CustomerAccessHelper } from './helpers/customer-access.helper';
import { AuditService } from '../audit/audit.service';
import { normalizeSearchableText } from '../../common/utils/text-normalize.util';
import { UiVisibilityService } from '../ui-visibility/ui-visibility.service';
import { NotificationsService } from '../notifications/notifications.service';
import { randomBytes } from 'crypto';
import { UtmsService, UtmCaller } from '../utms/utms.service';
import { waitUntil } from '@vercel/functions';
import { BulkOperationsService } from '../bulk-operations/bulk-operations.service';
import { BULK_TYPE_CUSTOMER_ASSIGN } from '../bulk-operations/bulk-operations.constants';
import { toDateOnly, BulkAssignBeforeItem } from './customers-bulk.service';
import {
  DOUBLE_SUBMIT_WINDOW_SECONDS,
  lockCustomerRow,
} from './helpers/double-submit.guard';
import {
  CustomerNotifySnapshot,
  diffCustomerForNotification,
  excludeRecipients,
  groupBulkAssignForNotification,
  normalizeDateOnly,
  pickDefined,
  toRecipientCustomer,
} from './helpers/customer-notification.helper';
import { vnFilterBoundUtc } from '../../common/utils/date-ranges.util';

/**
 * Cột User dùng cho DANH SÁCH khách hàng (Sales/Marketing/Người tạo/Người sửa/Sales được chia).
 * FE danh sách chỉ đọc id, name, email, role (+ position{name,color} join riêng) - không tải cả entity User
 * (~25 cột: phone, số dư phép, lastLoginAt...) x 5 quan hệ x mỗi dòng và trả hết ra JSON.
 * Chi tiết 1 khách (`findOne`) giữ nguyên đầy đủ.
 */
const LIST_USER_COLUMNS = (alias: string): string[] => [
  `${alias}.id`,
  `${alias}.name`,
  `${alias}.email`,
  `${alias}.role`,
];

/**
 * [PERF - 3 modal thống kê: Khách mới hôm nay / Theo trạng thái chốt / Nạp tiền] Chỉ chọn cột FE thật sự đọc
 * (đã grep `StatModals.tsx`): trước đây `leftJoinAndSelect` cả entity Customer + 3 entity User (~25 cột/User) x tối đa
 * 1000 dòng rồi trả hết ra JSON. Thêm cột FE mới đọc -> thêm vào đây.
 */
const STATS_CUSTOMER_COLUMNS = (alias: string): string[] => [
  `${alias}.id`,
  `${alias}.name`,
  `${alias}.phone`,
  `${alias}.status`,
  `${alias}.createdAt`,
  `${alias}.updatedAt`,
];
const STATS_DEPOSIT_COLUMNS = (alias: string): string[] => [
  `${alias}.id`,
  `${alias}.amount`,
  `${alias}.depositDate`,
  `${alias}.broker`,
  `${alias}.note`,
  `${alias}.createdAt`,
];


/** Kỳ thống kê (ngày VN, YYYY-MM-DD, đã kiểm tra hợp lệ) cho các Modal thẻ thống kê ở /customers. */
export interface StatsDateWindow {
  from: string;
  to: string;
}

/** Số dòng tối đa trả về cho danh sách trong Modal thẻ thống kê (tổng thật trả kèm riêng). */
const STATS_LIST_CAP = 1000;

@Injectable()
export class CustomersService {
  constructor(
    @InjectRepository(Customer)
    private readonly customersRepository: Repository<Customer>,
    @InjectRepository(CustomerNote)
    private readonly notesRepository: Repository<CustomerNote>,
    @InjectRepository(Deposit)
    private readonly depositsRepository: Repository<Deposit>,
    // PLAN_WITHDRAWAL_LEAVE_EXPORT W3: chỉ dùng cho SUM "Đã rút" ở getStats() (CRUD rút tiền ở CustomersWithdrawalsService).
    @InjectRepository(Withdrawal)
    private readonly withdrawalsRepository: Repository<Withdrawal>,
    @InjectRepository(CustomerAssignment)
    private readonly assignmentRepository: Repository<CustomerAssignment>,
    @InjectRepository(CustomerGroupMembership)
    private readonly customerGroupMembershipRepository: Repository<CustomerGroupMembership>,
    // ⚠️ MỚI (Setup dynamic Customer Status - CreateCustomerStatuses1781400000000):
    // dùng để validate `dto.status` khi create()/update() đối chiếu với bảng
    // `customer_statuses` thay vì ENUM cứng cũ - mirror đúng cách
    // `salesUserId`/`marketingUserId` được validate tồn tại ở 2 hàm đó.
    @InjectRepository(CustomerStatus)
    private readonly customerStatusRepository: Repository<CustomerStatus>,
    private readonly auditService: AuditService,
    private readonly permissionsService: PermissionsService,
    // ⚠️ Trục "UI Visibility" (field ẨN/HIỆN) - ĐỘC LẬP với PermissionsService
    // (action permission). Chỉ strip field ở findAll()/findOne() - đây là 2
    // nơi DUY NHẤT trả object Customer đầy đủ ra ngoài response (xem PLAN
    // mục 2.5, JSDoc `UiVisibilityService.stripHiddenCustomerFields()`).
    private readonly uiVisibilityService: UiVisibilityService,
    // ⚠️ MỚI (Notification Phase 3): NotificationsModule là @Global() (mirror
    // AuditModule) nên không cần import module - tránh phụ thuộc vòng.
    private readonly notificationsService: NotificationsService,
    // UTM (PLAN 7.3): resolve utmId/campaign -> utm_id + snapshot campaign.
    private readonly utmsService: UtmsService,
    // P7: ghi ảnh chụp để Hoàn tác thao tác hàng loạt trong 5 phút.
    private readonly bulkOperations: BulkOperationsService,
  ) {}

  private readonly logger = new Logger(CustomersService.name);

  // ═════════════════ THÔNG BÁO TỰ ĐỘNG (Notification Phase 3) ═════════════════
  // Nguyên tắc (PLAN mục 3): (1) KHÔNG BAO GIỜ làm hỏng nghiệp vụ chính - mọi
  // đoạn chuẩn bị thông báo bọc try/catch + Logger.error; (2) chỉ emit SAU KHI
  // đã ghi DB nghiệp vụ thành công; (3) khi `NOTIFICATIONS_ENABLED` tắt thì
  // KHÔNG thêm bất kỳ query nào vào luồng cũ.

  /**
   * Chạy phần chuẩn bị + `emit()` thông báo trong `waitUntil()` (như
   * `AuditService.logActionAsync`), nuốt mọi lỗi. Phần code đồng bộ bên trong
   * `task` chạy NGAY (trước `await` đầu tiên), nên emit từ dữ liệu có sẵn
   * trong bộ nhớ không bị trễ. Trả về Promise CHỈ để test `await`.
   */
  private notifySafely(label: string, task: () => void | Promise<void>): Promise<void> {
    const run = (async () => {
      try {
        if (!this.notificationsService.isEnabled()) return;
        await task();
      } catch (error) {
        const err = error as Error;
        this.logger.error(`Chuẩn bị thông báo thất bại (${label}): ${err?.message}`, err?.stack);
      }
    })();
    try {
      waitUntil(run);
    } catch {
      // Ngoài môi trường Vercel: promise vẫn chạy, không cần waitUntil.
    }
    return run;
  }

  /** Đọc lượt gán ACTIVE (Sales được chia) + các field cần thiết - KHÔNG lấy SĐT/email. */
  private async loadNotifySnapshot(customerId: number): Promise<CustomerNotifySnapshot | null> {
    const row = await this.customersRepository.findOne({
      where: { id: customerId },
      select: {
        id: true,
        name: true,
        salesUserId: true,
        marketingUserId: true,
        createdById: true,
        status: true,
        closedDate: true,
        departmentId: true,
      },
    });
    if (!row) return null;
    const active = await this.assignmentRepository.find({
      where: { customerId, status: AssignmentStatus.ACTIVE },
      select: { assignedToId: true },
    });
    return {
      id: row.id,
      name: row.name,
      salesUserId: row.salesUserId ?? null,
      marketingUserId: row.marketingUserId ?? null,
      createdById: row.createdById ?? null,
      status: row.status ?? null,
      closedDate: normalizeDateOnly(row.closedDate),
      departmentId: row.departmentId ?? null,
      sharedSalesUserIds: active.map((a) => a.assignedToId),
    };
  }

  /**
   * Chụp trạng thái TRƯỚC khi sửa/xoá (chỉ khi flag bật, lỗi → null). Không dùng
   * object `findOne()` của `update()`/`remove()` vì `UiVisibilityService` có thể
   * đã xoá `salesUserId`/`marketingUserId`/`closedDate` khỏi object đó.
   */
  private async captureNotifySnapshot(customerId: number): Promise<CustomerNotifySnapshot | null> {
    if (!this.notificationsService.isEnabled()) return null;
    try {
      return await this.loadNotifySnapshot(customerId);
    } catch (error) {
      const err = error as Error;
      this.logger.error(`Chụp snapshot thông báo thất bại (customer ${customerId}): ${err?.message}`, err?.stack);
      return null;
    }
  }

  /** `customer.owner_changed` + `customer.updated` (allowlist) sau `update()`. */
  private emitCustomerUpdateNotifications(
    before: CustomerNotifySnapshot,
    saved: Customer,
    actorId: number,
  ): void {
    const after = {
      salesUserId: pickDefined(saved.salesUserId, before.salesUserId),
      marketingUserId: pickDefined(saved.marketingUserId, before.marketingUserId),
      status: pickDefined(saved.status, before.status),
      closedDate: normalizeDateOnly(pickDefined<unknown>(saved.closedDate, before.closedDate)),
      departmentId: pickDefined(saved.departmentId, before.departmentId),
    };
    const diff = diffCustomerForNotification(before, after);
    const entityName = saved.name ?? before.name;
    const entity = { type: 'customer' as const, id: before.id };
    const current = toRecipientCustomer({ ...before, ...after });

    if (diff.newOwnerIds.length > 0 || diff.previousOwnerIds.length > 0) {
      this.notificationsService.emit({
        type: 'customer.owner_changed',
        actorId,
        entity,
        entityName,
        recipients: { newUserIds: diff.newOwnerIds, previousUserIds: diff.previousOwnerIds },
      });
    }

    if (diff.changedFields.length > 0) {
      this.notificationsService.emit({
        type: 'customer.updated',
        actorId,
        entity,
        entityName,
        // Người vừa nhận `owner_changed` không nhận thêm `customer.updated`.
        recipients: { customer: excludeRecipients(current, diff.newOwnerIds) },
        params: { changedFields: diff.changedFields },
      });
    }
  }

  private getTodayVn(): Date {
    const now = new Date();
    // Offset for UTC+7 (Vietnam time)
    const vnTime = new Date(now.getTime() + 7 * 60 * 60 * 1000);
    return vnTime;
  }

  /**
   * Đối chiếu `status` với bảng `customer_statuses` (nguồn sự thật động,
   * thay ENUM cứng cũ - xem CreateCustomerStatuses1781400000000). Chỉ gọi
   * khi `status` THẬT SỰ có trong DTO (undefined = không đổi/dùng default
   * DB 'pending', không cần query) - mirror đúng cách `salesUserId`/
   * `marketingUserId` được validate tồn tại ở create()/update().
   */
  private async assertValidStatus(code: string | undefined): Promise<void> {
    if (code === undefined) return;
    const exists = await this.customerStatusRepository.findOne({ where: { code } });
    if (!exists) {
      throw new BadRequestException(
        `Trạng thái "${code}" không tồn tại. Vui lòng kiểm tra lại ở Quản lý status Khách.`,
      );
    }
  }

  async create(createCustomerDto: CreateCustomerDto, userId: number, caller?: UtmCaller) {
    const userRepo = this.customersRepository.manager.getRepository(User);

    // ⚠️ Giữ lại kết quả tra cứu (trước đây chỉ dùng để validate rồi bỏ) -
    // tái dùng thẳng cho `buildCustomerAuditSnapshot()` bên dưới, tránh phải
    // query lại lần 2 (mirror `PeriodicTasksService.create()`).
    let salesUserEntity: User | null = null;
    if (createCustomerDto.salesUserId) {
      salesUserEntity = await userRepo.findOneBy({
        id: createCustomerDto.salesUserId,
        isActive: true,
      });
      if (!salesUserEntity) {
        throw new BadRequestException(
          `Nhân viên ID ${createCustomerDto.salesUserId} không tồn tại hoặc đã bị khóa`,
        );
      }
    }

    let marketingUserEntity: User | null = null;
    if (createCustomerDto.marketingUserId) {
      marketingUserEntity = await userRepo.findOneBy({
        id: createCustomerDto.marketingUserId,
        isActive: true,
      });
      if (!marketingUserEntity) {
        throw new BadRequestException(
          `Nhân viên ID ${createCustomerDto.marketingUserId} không tồn tại hoặc đã bị khóa`,
        );
      }
    }

    // Chỉ để dựng audit snapshot đọc được (KHÔNG throw nếu không tồn tại -
    // departmentId chưa từng được validate tồn tại ở create(), không đổi
    // hành vi cũ, chỉ best-effort lấy tên hiển thị).
    const departmentEntity = createCustomerDto.departmentId
      ? await this.customersRepository.manager
        .getRepository(Department)
        .findOneBy({ id: createCustomerDto.departmentId })
      : null;

    await this.assertValidStatus(createCustomerDto.status);

    // UTM: có `caller` -> resolve + validate (tồn tại/khoá/được dùng); thiếu caller (gọi nội bộ) -> giữ hành vi cũ.
    const utmResolved = caller
      ? await this.utmsService.resolveForCustomer(
          { utmId: createCustomerDto.utmId, campaign: createCustomerDto.campaign },
          caller,
        )
      : null;

    try {
      const today = this.getTodayVn();
      const customer = this.customersRepository.create({
        ...createCustomerDto,
        // FIX (2026-09-23): chặn NBSP/zero-width space... lọt vào DB ngay từ
        // lúc tạo mới - lớp phòng thủ đầu tiên trong 3 lớp fix bug search.
        name:
          normalizeSearchableText(createCustomerDto.name) ??
          createCustomerDto.name,
        email: normalizeSearchableText(createCustomerDto.email),
        campaign: utmResolved
          ? utmResolved.campaign
          : normalizeSearchableText(createCustomerDto.campaign),
        utmId: utmResolved ? utmResolved.utmId : (createCustomerDto.utmId ?? null),
        phone:
          createCustomerDto.phone?.trim() === ''
            ? null
            : createCustomerDto.phone,
        createdById: userId,
        createdBy_OLD: userId, // ← Populate legacy NOT NULL column
        inputDate: createCustomerDto.inputDate
          ? new Date(createCustomerDto.inputDate)
          : today,
        assignedDate: createCustomerDto.assignedDate
          ? new Date(createCustomerDto.assignedDate)
          : createCustomerDto.salesUserId
            ? today
            : null,
        // STATS-SYNC-02: tạo khách ở trạng thái "Đã chốt" mà không nhập Ngày chốt -> lấy hôm nay (giống update()),
        // nếu không khách sẽ KHÔNG BAO GIỜ được đếm vào "Chốt thành công" của kỳ nào (thống kê theo closedDate).
        closedDate: createCustomerDto.closedDate
          ? new Date(createCustomerDto.closedDate)
          : createCustomerDto.status === 'closed'
            ? today
            : null,
      } as any);
      const saved = await this.customersRepository.save(customer);

      this.auditService.logActionAsync(
        userId,
        'CREATE_CUSTOMER',
        'customer',
        (saved as any).id,
        null,
        this.buildCustomerAuditSnapshot(saved as unknown as Customer, {
          salesUser: salesUserEntity,
          marketingUser: marketingUserEntity,
          department: departmentEntity,
        }),
      );

      // Thông báo (Phase 3): sales chính + marketing phụ trách (≠ người tạo).
      void this.notifySafely('create', () =>
        this.notificationsService.emit({
          type: 'customer.created',
          actorId: userId,
          entity: { type: 'customer', id: (saved as any).id },
          entityName: (saved as any).name,
          recipients: {
            customer: {
              salesUserId: (saved as any).salesUserId,
              marketingUserId: (saved as any).marketingUserId,
            },
          },
        }),
      );

      return saved;
    } catch (error: any) {
      if (error.code === 'ER_DUP_ENTRY') {
        throw new DuplicatePhoneException();
      }
      throw error;
    }
  }

  /**
   * ⚠️ MỚI: Kiểm tra SĐT/Email đã tồn tại ở khách hàng NÀO ĐÓ trong hệ
   * thống chưa - phục vụ Modal cảnh báo trước khi tạo khách hàng mới, theo
   * đúng use case người dùng mô tả: "Employee chỉ thấy data của mình (scope
   * own) nên vô tình nhập trùng khách của Employee khác - cần cảnh báo
   * TRƯỚC khi tạo, thay vì để lọt vào DB rồi mới rà soát sau ở report".
   *
   * ⚠️ CỐ TÌNH BYPASS `CustomerAccessHelper.applyViewFilter()` (KHÔNG lọc
   * theo scope/RBAC như mọi query khác trong service này) - đây LÀ đúng
   * "exception tạm thời" người dùng yêu cầu, vì mục đích của endpoint này
   * là phát hiện trùng lặp XUYÊN SUỐT mọi phạm vi (kể cả khách hàng nằm
   * ngoài quyền xem của người gọi), không thì Employee A sẽ không bao giờ
   * biết khách đã tồn tại ở Employee B - đúng nguyên nhân gốc gây trùng data.
   *
   * ĐỂ AN TOÀN (không biến đây thành lỗ hổng lộ data ngoài phạm vi quyền):
   * hàm này CHỈ trả về đúng 3 thứ tối thiểu cần cho câu cảnh báo - tên
   * người tạo, tên sales phụ trách, tên các nhóm liên kết đã join - TUYỆT
   * ĐỐI KHÔNG trả `id`/SĐT/Email đầy đủ/note hay bất kỳ field nhạy cảm nào
   * khác của bản ghi khách hàng đã tồn tại đó. Không có `id` nghĩa là FE
   * cũng không thể lợi dụng response này để suy ra rồi gọi tiếp
   * `GET /customers/:id` xem full - endpoint đó vẫn tự kiểm tra
   * `applyViewFilter` riêng như bình thường, không bị ảnh hưởng bởi đây.
   *
   * `excludeCustomerId`: dùng khi SỬA 1 khách hàng đã tồn tại (đổi SĐT/Email
   * của chính nó) - loại trừ chính bản ghi đang sửa ra khỏi kết quả trùng,
   * tránh báo "trùng với chính nó".
   */
  async checkDuplicateContact(
    phone?: string | null,
    email?: string | null,
    excludeCustomerId?: number,
  ): Promise<{
    hasDuplicate: boolean;
    phoneMatch: { creatorName: string; salesUserName: string | null; groupNames: string[] } | null;
    emailMatch: { creatorName: string; salesUserName: string | null; groupNames: string[] } | null;
  }> {
    const result: {
      hasDuplicate: boolean;
      phoneMatch: { creatorName: string; salesUserName: string | null; groupNames: string[] } | null;
      emailMatch: { creatorName: string; salesUserName: string | null; groupNames: string[] } | null;
    } = { hasDuplicate: false, phoneMatch: null, emailMatch: null };

    const trimmedPhone = phone?.trim();
    if (trimmedPhone) {
      const qb = this.customersRepository
        .createQueryBuilder('customer')
        // [AGENT] OLD CODE (Plan CPU 14A-3): .leftJoinAndSelect('customer.createdBy', 'createdBy') + .leftJoinAndSelect('customer.salesUser', 'salesUser')
        .leftJoin('customer.createdBy', 'createdBy')
        .leftJoin('customer.salesUser', 'salesUser')
        .select(['customer.id', 'createdBy.id', 'createdBy.name', 'salesUser.id', 'salesUser.name'])
        .where('customer.deletedAt IS NULL')
        .andWhere('customer.phone = :phone', { phone: trimmedPhone });
      if (excludeCustomerId) {
        qb.andWhere('customer.id != :excludeId', { excludeId: excludeCustomerId });
      }
      const existing = await qb.getOne();
      if (existing) {
        result.hasDuplicate = true;
        result.phoneMatch = await this.buildDuplicateMatchInfo(existing);
      }
    }

    // Chuẩn hoá LOWER/TRIM giống hệt `getDuplicateContactReport()` -
    // "A@Gmail.com" và "a@gmail.com" phải tính là 1 địa chỉ.
    const normalizedEmail = email?.trim().toLowerCase();
    if (normalizedEmail) {
      const qb = this.customersRepository
        .createQueryBuilder('customer')
        // [AGENT] OLD CODE (Plan CPU 14A-3): .leftJoinAndSelect('customer.createdBy', 'createdBy') + .leftJoinAndSelect('customer.salesUser', 'salesUser')
        .leftJoin('customer.createdBy', 'createdBy')
        .leftJoin('customer.salesUser', 'salesUser')
        .select(['customer.id', 'createdBy.id', 'createdBy.name', 'salesUser.id', 'salesUser.name'])
        .where('customer.deletedAt IS NULL')
        .andWhere('LOWER(TRIM(customer.email)) = :email', { email: normalizedEmail });
      if (excludeCustomerId) {
        qb.andWhere('customer.id != :excludeId', { excludeId: excludeCustomerId });
      }
      const existing = await qb.getOne();
      if (existing) {
        result.hasDuplicate = true;
        result.emailMatch = await this.buildDuplicateMatchInfo(existing);
      }
    }

    return result;
  }

  /** Helper của checkDuplicateContact() - dựng thông tin TỐI THIỂU (không
   * có id/SĐT/Email/note) để hiển thị trong Modal cảnh báo. */
  private async buildDuplicateMatchInfo(
    existing: Customer,
  ): Promise<{ creatorName: string; salesUserName: string | null; groupNames: string[] }> {
    const memberships = await this.customersRepository.manager
      .getRepository(CustomerGroupMembership)
      .createQueryBuilder('membership')
      // [AGENT] OLD CODE (Plan CPU 14A-3): .leftJoinAndSelect('membership.group', 'group')
      .leftJoin('membership.group', 'group')
      .select(['membership.id', 'group.id', 'group.name'])
      .where('membership.customerId = :customerId', { customerId: existing.id })
      .andWhere('membership.joined = true')
      .getMany();

    return {
      creatorName: existing.createdBy?.name ?? 'Không xác định',
      salesUserName: existing.salesUser?.name ?? null,
      groupNames: memberships
        .map((m) => m.group?.name)
        .filter((name): name is string => !!name),
    };
  }

  /**
   * ⚠️ CẢI TIẾN AUDIT LOG (mirror ĐÚNG `PeriodicTasksService.
   * buildAuditSnapshot()` - báo lỗi thật từ người dùng: trang "Nhật ký hệ
   * thống" hiển thị "Nhân viên sales: 3" / "Dữ liệu phức hợp" thay vì tên đọc
   * được): dựng 1 snapshot "sạch" cho `oldData`/`newData` của audit log, THAY
   * THẾ việc trước đây log thẳng cả entity `Customer` (raw `salesUserId`
   * dạng số + relation object cồng kềnh lẫn lộn, có nơi chỉ có ID không có
   * quan hệ nào được load).
   *
   * `createdBy`/`updatedBy` KHÔNG đưa vào đây - luôn TRÙNG với cột "Người
   * thực hiện" mà chính dòng audit log đã hiển thị riêng (`log.user`), mirror
   * đúng lý do đã áp dụng ở `PeriodicTasksService.buildAuditSnapshot()`.
   * `deposits`/`notes` cũng KHÔNG đưa vào - đó là bảng con có audit riêng của
   * chính nó (`CREATE_DEPOSIT`/`CREATE_NOTE`...), lặp lại ở đây chỉ gây rối.
   */
  private buildCustomerAuditSnapshot(
    customer: Customer,
    overrides?: {
      salesUser?: User | null;
      marketingUser?: User | null;
      department?: Department | null;
    },
  ): Record<string, unknown> {
    const salesUser =
      overrides && 'salesUser' in overrides ? overrides.salesUser : (customer.salesUser ?? null);
    const marketingUser =
      overrides && 'marketingUser' in overrides ? overrides.marketingUser : (customer.marketingUser ?? null);
    const department =
      overrides && 'department' in overrides ? overrides.department : (customer.department ?? null);

    return {
      name: customer.name,
      phone: customer.phone,
      email: customer.email,
      source: customer.source,
      campaign: customer.campaign,
      utmId: customer.utmId ?? null,
      status: customer.status,
      broker: customer.broker,
      closedDate: customer.closedDate,
      note: customer.note,
      inputDate: customer.inputDate,
      assignedDate: customer.assignedDate,
      salesUser: salesUser ? { id: salesUser.id, name: salesUser.name } : null,
      marketingUser: marketingUser ? { id: marketingUser.id, name: marketingUser.name } : null,
      department: department ? { id: department.id, name: department.name } : null,
    };
  }

  /**
   * ⚠️ TỐI ƯU TÌM KIẾM (thay thế cho LIKE '%x%'):
   * Trước đây search dùng `LOWER(customer.name) LIKE '%x%'` (và tương tự cho
   * email/campaign) — có % ở ĐẦU chuỗi nên MySQL không thể dùng bất kỳ index
   * nào, luôn phải full table scan. Càng nhiều khách hàng, search càng chậm.
   *
   * Sửa: dùng FULLTEXT index (parser `ngram`, đã tạo qua migration
   * AddFulltextSearchToCustomers) cho name/email/campaign — ngram cho phép
   * khớp cả theo từ lẫn giữa từ, gần với hành vi cũ nhất trong khi vẫn dùng
   * được index thật. Riêng SĐT đổi sang "bắt đầu bằng" (không còn % ở đầu)
   * để tận dụng index B-tree có sẵn trên cột phone.
   *
   * Đánh đổi đã thống nhất với người dùng: không còn tìm SĐT theo số ở giữa
   * hay 4 số cuối, chỉ tìm theo đầu số.
   */
  private applyCustomerSearch(
    queryBuilder: ReturnType<Repository<Customer>['createQueryBuilder']>,
    search: string,
  ) {
    // FIX (2026-09-23): normalize trước khi trim - né NBSP/zero-width space/
    // ideographic space dính khi paste từ Excel/Zalo/FB Ads. Không normalize
    // ở đây thì query "test lại" (dấu cách ASCII) không khớp được data đã lỡ
    // lưu "test<NBSP>lại" (2 chuỗi ngram hoá khác nhau dù nhìn giống hệt).
    const trimmed = normalizeSearchableText(search) ?? '';
    if (!trimmed) return;

    // ⚠️ QUAN TRỌNG: dùng BOOLEAN MODE, KHÔNG dùng NATURAL LANGUAGE MODE.
    // NATURAL LANGUAGE MODE tách chuỗi thành từ và khớp kiểu OR có trọng số
    // (relevance) — chỉ cần khớp 1 từ trong chuỗi là ra kết quả, không lọc
    // theo đúng cụm người dùng gõ. Với cụm nhiều từ như "Nguyễn Văn Haha",
    // hành vi này khiến kết quả trông như gần như không lọc (bất kỳ dòng nào
    // chứa "Nguyễn" HOẶC "Văn" HOẶC mảnh trùng khác đều lọt vào). Ngoài ra
    // còn dính luật ngưỡng 50% (đã kiểm chứng qua tài liệu MySQL chính thức).
    // BOOLEAN MODE + ép phrase (bọc "...") buộc khớp đúng cụm liên tục, né
    // được cả 2 vấn đề trên.
    const safeSearch = trimmed.replace(/"/g, '');
    const searchPhrase = `"${safeSearch}"`;

    // ⚠️ BUG THẬT (2026-09-23, verify trực tiếp trên Aiven production bằng
    // MATCH...AGAINST + OPTIMIZE TABLE): InnoDB FULLTEXT với parser `ngram`
    // KHÔNG sync ngay hàng vừa INSERT vào on-disk index - phải đợi
    // `innodb_ft_cache_size` đầy tự flush, server restart, hoặc OPTIMIZE
    // TABLE thủ công (nặng, recreate cả bảng - KHÔNG chạy cron thường
    // xuyên). Trước optimize: match cả 1 từ đơn "test" cũng ra score 0 dù
    // row tồn tại rõ ràng trong bảng. Sau optimize: score = 12.05.
    //
    // Fix: thêm fallback LIKE riêng cho hàng MỚI TẠO/SỬA gần đây (dùng index
    // có sẵn trên createdAt để giới hạn phạm vi quét, không full-scan cả
    // bảng), đảm bảo hàng mới luôn tìm được trong lúc chờ ngram index sync,
    // trong khi phần data lớn/ổn định vẫn hưởng hiệu năng FULLTEXT như cũ.
    // 72h là biên an toàn (không có cách nào query trực tiếp "row này đã
    // sync index chưa" trên managed hosting không có quyền SUPER/PROCESS để
    // đọc INFORMATION_SCHEMA.INNODB_FT_INDEX_CACHE).
    const recentFallbackSince = new Date(Date.now() - 72 * 60 * 60 * 1000);
    const likeSearch = `%${safeSearch}%`;

    queryBuilder.andWhere(
      new Brackets((qb) => {
        qb.where(
          'MATCH(customer.name, customer.email, customer.campaign) AGAINST(:searchPhrase IN BOOLEAN MODE)',
          { searchPhrase },
        )
          .orWhere('customer.phone LIKE :phonePrefix', {
            phonePrefix: `${trimmed}%`,
          })
          .orWhere(
            new Brackets((qb2) => {
              // ⚠️ FIX BUG THẬT (2026-09-23, tái hiện bằng ts-node +
              // better-sqlite3, dùng ĐÚNG hàm applyCustomerSearch() gốc,
              // xem sqltest/repro.ts): bản trước gọi
              // qb2.where(createdAt).orWhere(updatedAt) rồi qb2.andWhere(...)
              // NGAY TRÊN CÙNG qb2 — TypeORM không tự nhóm 2 điều kiện đầu
              // lại, nên SQL sinh ra là:
              //   createdAt >= ? OR updatedAt >= ? AND (name LIKE ...)
              // AND mạnh hơn OR trong SQL nên tách thành:
              //   createdAt >= ? OR (updatedAt >= ? AND (name LIKE ...))
              // => Chỉ cần customer có createdAt trong 72h gần đây là toàn
              // bộ nhánh OR này TRUE, bất kể có khớp search hay không. Vì
              // production liên tục có khách mới trong 72h, gần như MỌI
              // khách mới đều lọt vào kết quả search bất kể gõ gì (đúng
              // triệu chứng "KHANH DUONG" lọt vào khi tìm "Test lai", và
              // list kết quả trên production không liên quan gì đến từ
              // khoá tìm kiếm). Fix: bọc (createdAt OR updatedAt) vào 1
              // Brackets RIÊNG (qbTime) trước khi andWhere nhóm LIKE, y hệt
              // cách đã làm đúng cho qb3 bên dưới.
              qb2
                .where(
                  new Brackets((qbTime) => {
                    qbTime
                      .where('customer.createdAt >= :recentFallbackSince', {
                        recentFallbackSince,
                      })
                      .orWhere('customer.updatedAt >= :recentFallbackSince', {
                        recentFallbackSince,
                      });
                  }),
                )
                .andWhere(
                  new Brackets((qb3) => {
                    qb3
                      .where('customer.name LIKE :likeSearch', { likeSearch })
                      .orWhere('customer.email LIKE :likeSearch', {
                        likeSearch,
                      })
                      .orWhere('customer.campaign LIKE :likeSearch', {
                        likeSearch,
                      });
                  }),
                );
            }),
          );
      }),
    );
  }

  /**
   * Khung ngày cho SUM(deposit.amount) - NGUỒN DUY NHẤT dùng cho cả cột
   * "Nạp tiền" (findAll) lẫn thẻ "Tổng nạp" (getStats). Có dateFrom/dateTo
   * thì lọc theo depositDate; không có gì thì mặc định 30 ngày gần nhất.
   * Alias bắt buộc là `deposit`.
   */
  private applyDepositDateRange(
    qb: { andWhere: (cond: string, params?: Record<string, any>) => any },
    dateFrom?: string,
    dateTo?: string,
    // [W3] Cột ngày cần lọc. Mặc định = cột ngày nạp (hành vi cũ KHÔNG đổi); "Đã rút" truyền
    // 'withdrawal.withdrawalDate' để dùng CHUNG đúng 1 quy tắc khung ngày với "Tổng nạp".
    dateColumn: string = 'deposit.depositDate',
  ) {
    if (dateFrom) {
      qb.andWhere(`${dateColumn} >= :dateFrom`, { dateFrom });
    }
    if (dateTo) {
      qb.andWhere(`${dateColumn} <= :dateTo`, { dateTo });
    } else if (!dateFrom) {
      const thirtyDays = new Date();
      thirtyDays.setDate(thirtyDays.getDate() - 30);
      const thirtyDaysAgo = thirtyDays.toISOString().split('T')[0];
      qb.andWhere(`${dateColumn} >= :thirtyDaysAgo`, { thirtyDaysAgo });
    }
  }

  /**
   * Áp dụng các điều kiện lọc (search/source/status/salesUser/department/date)
   * dùng chung cho cả query lấy dữ liệu và query đếm số lượng (COUNT).
   * Tách riêng để tránh lặp code và đảm bảo 2 query luôn đồng bộ điều kiện.
   */
  /**
   * Filter "Đã tham gia nhóm" - DÙNG CHUNG cho `applyCustomerListFilters()`
   * và 2 nhánh của `getInvalidDataReport()` (trước đây copy y hệt 3 nơi).
   * Dùng EXISTS/NOT EXISTS (không JOIN) để 1 customer join nhiều nhóm
   * không bị nhân dòng làm sai phân trang/COUNT.
   * - Không có `groupId`: "đã join >=1 nhóm bất kỳ" / "chưa join nhóm nào".
   * - Có `groupId` (chọn CỤ THỂ 1 nhóm): `joined`/không truyền = "đã join
   *   ĐÚNG nhóm này"; `not_joined` = "chưa join nhóm này".
   */
  private buildJoinedGroupsCondition(
    joinedGroups?: 'joined' | 'not_joined',
    groupId?: number,
  ): { sql: string; params?: Record<string, unknown> } | null {
    if (!joinedGroups && !groupId) return null;
    const groupCond = groupId ? ' AND cgm.group_id = :cgmGroupId' : '';
    const exists =
      'EXISTS (SELECT 1 FROM customer_group_memberships cgm ' +
      `WHERE cgm.customer_id = customer.id AND cgm.joined = true${groupCond})`;
    return {
      sql: joinedGroups === 'not_joined' ? `NOT ${exists}` : exists,
      params: groupId ? { cgmGroupId: groupId } : undefined,
    };
  }

  private applyJoinedGroupsFilter(
    qb: { andWhere: (where: string, params?: Record<string, unknown>) => unknown },
    joinedGroups?: 'joined' | 'not_joined',
    groupId?: number,
  ) {
    const cond = this.buildJoinedGroupsCondition(joinedGroups, groupId);
    if (cond) qb.andWhere(cond.sql, cond.params);
  }

  private applyCustomerListFilters(
    queryBuilder: ReturnType<Repository<Customer>['createQueryBuilder']>,
    filters: Pick<
      CustomerFiltersDto,
      | 'search'
      | 'source'
      | 'status'
      | 'salesUserId'
      | 'marketingUserId'
      | 'creatorId'
      | 'departmentId'
      | 'dateFrom'
      | 'dateTo'
      | 'joinedGroups'
      | 'groupId'
      | 'utmId'
      | 'depositStatus'
    >,
  ) {
    const {
      search,
      source,
      status,
      salesUserId,
      marketingUserId,
      creatorId,
      departmentId,
      dateFrom,
      dateTo,
      joinedGroups,
      groupId,
      utmId,
      depositStatus,
    } = filters;

    // Search
    if (search) {
      this.applyCustomerSearch(queryBuilder, search);
    }

    // Basic Filters
    if (source) {
      queryBuilder.andWhere('customer.source = :source', { source });
    }
    if (utmId) {
      queryBuilder.andWhere('customer.utmId = :utmId', { utmId });
    }
    if (status) {
      queryBuilder.andWhere('customer.status = :status', { status });
    }
    if (salesUserId) {
      queryBuilder.andWhere('customer.salesUserId = :salesUserId', {
        salesUserId,
      });
    }
    if (marketingUserId) {
      queryBuilder.andWhere('customer.marketingUserId = :marketingUserId', {
        marketingUserId,
      });
    }
    // "Người nhập Data" - tách riêng khỏi marketingUserId, lọc theo người
    // THỰC SỰ tạo bản ghi (createdById), vì người nhập data có thể ở
    // phòng ban khác Marketing.
    if (creatorId) {
      queryBuilder.andWhere('customer.createdById = :creatorId', {
        creatorId,
      });
    }
    if (departmentId) {
      queryBuilder.andWhere('customer.departmentId = :departmentId', {
        departmentId,
      });
    }

    // Date Filters
    // ⚠️ FIX BUG THẬT: trước đây lọc theo `customer.createdAt` (thời điểm
    // RECORD được ghi vào DB) trong khi cột hiển thị trên bảng + label bộ
    // lọc là "Ngày nhập" (`inputDate`) - 2 giá trị lệch nhau khi Import
    // Excel hàng loạt (createdAt = lúc import hôm nay, inputDate = ngày
    // nhập liệu thật, có thể là quá khứ xa). Kết quả: chọn "8/9 → 9/9" vẫn
    // trả về cả khách có "Ngày nhập" hiển thị là tháng trước, miễn createdAt
    // rơi đúng khoảng đó - đúng hiện tượng "lố ra ngày trước đó" đã báo.
    // `inputDate` là cột kiểu DATE thuần (không có giờ - xem
    // customer.entity.ts), nên so sánh trực tiếp chuỗi 'YYYY-MM-DD' là
    // CHÍNH XÁC và ĐÃ inclusive ở cả 2 đầu, không cần cộng thêm 23:59:59.
    // Đồng thời đã có sẵn index @Index(['inputDate']) nên không tốn thêm
    // chi phí quét bảng so với trước.
    if (dateFrom) {
      queryBuilder.andWhere('customer.inputDate >= :dateFrom', { dateFrom });
    }
    if (dateTo) {
      queryBuilder.andWhere('customer.inputDate <= :dateTo', { dateTo });
    }

    // "Đã joined nhóm liên kết" - dùng EXISTS/NOT EXISTS thay vì JOIN để
    // không nhân bản dòng customer (1 customer có thể join nhiều nhóm cùng
    // lúc - nếu JOIN thẳng vào customer_group_memberships, 1 customer sẽ
    // xuất hiện lặp lại N lần theo N nhóm đã join, làm sai cả phân trang
    // lẫn COUNT). EXISTS chỉ trả về true/false, không nhân dòng.
    this.applyJoinedGroupsFilter(queryBuilder, joinedGroups, groupId);

    // DEP-FILTER-01: "Đã nạp" = khách có ÍT NHẤT 1 phiếu nạp (toàn bộ lịch sử, không theo khung ngày của cột
    // "Nạp tiền"); "Chưa nạp" = chưa có phiếu nạp nào. EXISTS (không JOIN) để không nhân dòng / sai COUNT.
    if (depositStatus === 'deposited' || depositStatus === 'not_deposited') {
      const exists = 'EXISTS (SELECT 1 FROM deposits dep_f WHERE dep_f.customer_id = customer.id)';
      queryBuilder.andWhere(depositStatus === 'deposited' ? exists : `NOT ${exists}`);
    }
  }

  /**
   * Danh sách user dùng cho dropdown filter "Người nhập Data" (tách riêng
   * khỏi "Marketing" - người nhập data thực tế có thể ở phòng ban khác,
   * không nhất thiết thuộc Phòng Marketing). CHỈ trả về user nào đã từng
   * tạo ÍT NHẤT 1 khách hàng còn tồn tại (chưa bị soft-delete) - tránh
   * dropdown dài vô ích với những người chưa từng nhập data nào.
   *
   * ⚠️ MỚI - trước đây chỉ SELECT id/name, khiến dropdown FE không có Tag
   * màu Vai trò/Phòng ban/Vị trí như các dropdown chọn nhân viên khác
   * (salesUsers/marketingUsers ở CustomerFilters.tsx, nguồn từ /users/all đã
   * JOIN sẵn - xem findEmployees() ở users.service.ts). Thêm JOIN
   * department/position + SELECT role để FE dùng chung 1 pattern optionRender.
   */
  async getCreatorsList(): Promise<
    { id: number; name: string; role: string; department: { id: number; name: string; color: string } | null; position: { id: number; name: string; color: string } | null }[]
  > {
    const rows = await this.customersRepository
      .createQueryBuilder('customer')
      .innerJoin('customer.createdBy', 'creator')
      .leftJoin('creator.department', 'department')
      .leftJoin('creator.position', 'position')
      .select('creator.id', 'id')
      .addSelect('creator.name', 'name')
      .addSelect('creator.role', 'role')
      .addSelect('department.id', 'departmentId')
      .addSelect('department.name', 'departmentName')
      .addSelect('department.color', 'departmentColor')
      .addSelect('position.id', 'positionId')
      .addSelect('position.name', 'positionName')
      .addSelect('position.color', 'positionColor')
      .where('customer.deletedAt IS NULL')
      .groupBy('creator.id')
      .addGroupBy('creator.name')
      .addGroupBy('creator.role')
      .addGroupBy('department.id')
      .addGroupBy('department.name')
      .addGroupBy('department.color')
      .addGroupBy('position.id')
      .addGroupBy('position.name')
      .addGroupBy('position.color')
      .orderBy('creator.name', 'ASC')
      .getRawMany();

    return rows.map((r) => ({
      id: Number(r.id),
      name: r.name,
      role: r.role,
      department: r.departmentId ? { id: Number(r.departmentId), name: r.departmentName, color: r.departmentColor } : null,
      position: r.positionId ? { id: Number(r.positionId), name: r.positionName, color: r.positionColor } : null,
    }));
  }

  /**
   * Sắp xếp danh sách khách hàng - DÙNG CHUNG cho `findAll()` và
   * `locateInList()` để 2 nơi LUÔN cho ra đúng cùng 1 thứ tự (nếu lệch, vị
   * trí/trang tính ở `locateInList` sẽ sai so với bảng thật).
   * `customer.id DESC` luôn là tiêu chí phụ cuối cùng (tie-break ổn định).
   * Riêng `totalDeposit30Days` cần queryBuilder đã có `addSelect(..., 'totalDepositSum')`.
   */
  private applyCustomerListSort(
    qb: SelectQueryBuilder<Customer>,
    sortField: string,
    sortOrder: 'ASC' | 'DESC',
  ) {
    if (sortField === 'name') {
      qb.orderBy('customer.name', sortOrder);
    } else if (sortField === 'status') {
      qb.orderBy('customer.status', sortOrder);
    } else if (sortField === 'phone') {
      qb.orderBy('customer.phone', sortOrder);
    } else if (sortField === 'totalDeposit30Days') {
      qb.orderBy('totalDepositSum', sortOrder);
    } else if (sortField === 'inputDate') {
      qb.orderBy('customer.inputDate', sortOrder);
    } else if (sortField === 'closedDate') {
      qb.orderBy('customer.closedDate', sortOrder);
    } else {
      qb.orderBy('customer.createdAt', sortOrder);
    }
    qb.addOrderBy('customer.id', 'DESC');
  }

  /**
   * Xác định khách hàng `customerId` đang nằm ở TRANG nào của bảng /customers
   * với đúng bộ lọc + sắp xếp + phân quyền hiện tại. Dùng cho deep-link
   * `/customers?id=X` (từ thông báo, audit-logs, /chia-data...): trước đây FE
   * chỉ mở Drawer, còn bảng luôn ở trang 1 nên khách nằm từ trang 2 trở đi
   * không bao giờ được highlight/cuộn tới.
   * Chỉ SELECT id (không join, không phân trang) rồi tìm vị trí - nhẹ hơn
   * nhiều so với tải cả dữ liệu; `found=false` nếu khách không thuộc tập kết
   * quả (bị lọc mất / không có quyền xem / đã xoá mềm).
   */
  async locateInList(
    customerId: number,
    filters: CustomerFiltersDto,
    userId: number,
    userRole: string,
    scope?: string | null,
  ): Promise<{ found: boolean; position: number | null; page: number; limit: number }> {
    const {
      limit = 20,
      sortField = 'inputDate',
      sortOrder = 'DESC',
      search,
      source,
      status,
      salesUserId,
      marketingUserId,
      creatorId,
      departmentId,
      dateFrom,
      dateTo,
      joinedGroups,
      groupId,
      utmId,
      depositStatus,
    } = filters;

    const qb = this.customersRepository
      .createQueryBuilder('customer')
      .select('customer.id', 'id')
      .where('customer.deletedAt IS NULL');

    CustomerAccessHelper.applyViewFilter(qb, userId, userRole, scope);
    this.applyCustomerListFilters(qb, {
      search,
      source,
      status,
      salesUserId,
      marketingUserId,
      creatorId,
      departmentId,
      dateFrom,
      dateTo,
      joinedGroups,
      groupId,
      utmId,
      depositStatus,
    });

    if (sortField === 'totalDeposit30Days') {
      const depositSubQuery = this.depositsRepository
        .createQueryBuilder('deposit')
        .select('SUM(deposit.amount)')
        .where('deposit.customerId = customer.id');
      this.applyDepositDateRange(depositSubQuery, dateFrom, dateTo);
      qb.addSelect(`(${depositSubQuery.getQuery()})`, 'totalDepositSum');
      qb.setParameters(depositSubQuery.getParameters());
    }
    this.applyCustomerListSort(qb, sortField, sortOrder);

    const rows = await qb.getRawMany<{ id: number | string }>();
    const index = rows.findIndex((r) => Number(r.id) === customerId);
    if (index < 0) {
      return { found: false, position: null, page: 1, limit };
    }
    return {
      found: true,
      position: index + 1,
      page: Math.floor(index / limit) + 1,
      limit,
    };
  }

  async findAll(
    filters: CustomerFiltersDto,
    userId: number,
    userRole: string,
    scope?: string | null,
    // ⚠️ MỚI (UI Visibility Phase 3) - optional để KHÔNG phá các lời gọi cũ
    // (test/service khác gọi findAll() chưa truyền 2 tham số này) - thiếu
    // thì coi như không có override Phòng ban/Vị trí, dùng đúng rule Global.
    // Đặt tên `callerDepartmentId`/`callerPositionId` (không phải
    // `departmentId`) vì `departmentId` đã bị `filters` destructure bên dưới
    // dùng cho mục đích KHÁC (lọc DANH SÁCH theo phòng ban của KHÁCH HÀNG,
    // không phải phòng ban của NGƯỜI GỌI).
    callerDepartmentId?: number | null,
    callerPositionId?: number | null,
    // ⚠️ MỚI (isRootAdmin) - optional để KHÔNG phá lời gọi cũ, xem
    // JSDoc `UiVisibilityService.getHiddenElementKeys()`. Thiếu -> coi như
    // KHÔNG phải Root Admin (an toàn hơn: có thể bị strip field nhầm chứ
    // không lộ field lẽ ra phải ẩn).
    callerIsRootAdmin?: boolean,
  ) {
    const {
      page = 1,
      limit = 20,
      // ⚠️ Khớp default ở FE (customers/page.tsx) - "Ngày nhập" (inputDate)
      // là cột hiển thị mặc định trên bảng, không phải `createdAt` (thời
      // điểm ghi DB, có thể lệch xa so với ngày nhập liệu thật khi Import
      // Excel hàng loạt dữ liệu cũ). Đổi default ở đây để phòng trường hợp
      // 1 nơi gọi API khác (Postman, integration khác) không tự truyền
      // sortField vẫn nhận đúng hành vi mong đợi.
      sortField = 'inputDate',
      sortOrder = 'DESC',
      search,
      source,
      status,
      salesUserId,
      marketingUserId,
      creatorId,
      departmentId,
      dateFrom,
      dateTo,
      joinedGroups,
      groupId,
      utmId,
      depositStatus,
    } = filters;

    // NEW (PLAN_CPU_OPTIMIZATION_ROUND2 - Mục 7A): đo từng bước, CHỈ khi CPU_TIMING=true (mặc định TẮT -> hành vi y như cũ).
    const timing = process.env.CPU_TIMING === 'true';
    const tStart = timing ? Date.now() : 0;
    const steps: Record<string, number> = {};
    let tMark = tStart;
    const mark = (name: string) => {
      if (!timing) return;
      const now = Date.now();
      steps[name] = now - tMark;
      tMark = now;
    };

    // ===== Query chính: lấy dữ liệu (có joins + subquery deposit) =====
    const queryBuilder =
      this.customersRepository.createQueryBuilder('customer');

    // [AGENT] OLD CODE (giữ để rollback): 4 quan hệ User dùng leftJoinAndSelect (tải ~25 cột User/quan hệ/dòng và trả hết ra JSON):
    //   queryBuilder.leftJoinAndSelect('customer.salesUser', 'salesUser');
    //   queryBuilder.leftJoinAndSelect('customer.marketingUser', 'marketingUser');
    //   queryBuilder.leftJoinAndSelect('customer.createdBy', 'createdBy');
    //   queryBuilder.leftJoinAndSelect('customer.updatedBy', 'updatedBy');
    // NEW: chỉ chọn cột FE danh sách thật sự đọc (id, name, email, role) - đã grep FE: UserMiniCard/CustomerCells/
    // CustomerInfoTab/chia-data chỉ dùng name, role, email, position{name,color}.
    queryBuilder.leftJoin('customer.salesUser', 'salesUser').addSelect(LIST_USER_COLUMNS('salesUser'));
    // ⚠️ MỚI - rà soát Vị trí 2026-09-10: FE (CustomerInfoTab.tsx) hiện Tag
    // Role cho "Sales phụ trách chính" nhưng chưa từng có Vị trí vì quan hệ
    // `salesUser.position`/`marketingUser.position` chưa bao giờ được JOIN
    // ở đây - object `salesUser`/`marketingUser` trả ra luôn thiếu field
    // `position` dù DB có dữ liệu đúng.
    queryBuilder.leftJoinAndSelect('salesUser.position', 'salesUserPosition');
    queryBuilder.leftJoin('customer.marketingUser', 'marketingUser').addSelect(LIST_USER_COLUMNS('marketingUser'));
    queryBuilder.leftJoinAndSelect('marketingUser.position', 'marketingUserPosition');
    queryBuilder.leftJoinAndSelect('customer.department', 'department');
    // UTM: chỉ chọn id/name/color (không kéo cả entity + quản lý)
    queryBuilder.leftJoin('customer.utm', 'utm').addSelect(['utm.id', 'utm.name', 'utm.color']);
    queryBuilder.leftJoin('customer.createdBy', 'createdBy').addSelect(LIST_USER_COLUMNS('createdBy'));
    queryBuilder.leftJoin('customer.updatedBy', 'updatedBy').addSelect(LIST_USER_COLUMNS('updatedBy'));

    queryBuilder.where('customer.deletedAt IS NULL');

    // RBAC
    CustomerAccessHelper.applyViewFilter(
      queryBuilder,
      userId,
      userRole,
      scope,
    );

    this.applyCustomerListFilters(queryBuilder, {
      search,
      source,
      status,
      salesUserId,
      marketingUserId,
      creatorId,
      departmentId,
      dateFrom,
      dateTo,
      joinedGroups,
      groupId,
      utmId,
      depositStatus,
    });

    // Calculate and alias the deposit sum based on date range (or default 30 days)
    const depositSubQuery = this.depositsRepository
      .createQueryBuilder('deposit')
      .select('SUM(deposit.amount)')
      .where('deposit.customerId = customer.id');

    // [AGENT] Khung ngày deposit dùng CHUNG với getStats() để cột "Nạp tiền"
    // và thẻ "Tổng nạp" luôn khớp nhau (xem applyDepositDateRange()).
    this.applyDepositDateRange(depositSubQuery, dateFrom, dateTo);

    queryBuilder.addSelect(
      `(${depositSubQuery.getQuery()})`,
      'totalDepositSum',
    );
    queryBuilder.setParameters(depositSubQuery.getParameters());

    // Sorting
    // ⚠️ FIX BUG THẬT: MySQL KHÔNG đảm bảo thứ tự ổn định cho các dòng
    // TRÙNG giá trị cột sort khi dùng LIMIT/OFFSET (đặc biệt `inputDate` -
    // kiểu DATE, không có giờ - rất nhiều khách hàng nhập cùng 1 ngày sẽ
    // trùng tuyệt đối). Không có tiêu chí phụ để phá vỡ trùng lặp
    // (tie-break), thứ tự các dòng trùng ngày có thể đảo lộn ngẫu nhiên
    // giữa các lần gọi/F5/chuyển trang - đúng hiện tượng "ngày hiển thị
    // lung tung" đã báo. Luôn thêm `customer.id DESC` làm tiêu chí phụ SAU
    // CÙNG (id là khoá duy nhất, tăng dần theo thời gian tạo) để đảm bảo
    // thứ tự luôn nhất quán, deterministic - mới nhất theo id lên trước khi
    // 2 dòng trùng giá trị cột sort chính.
    this.applyCustomerListSort(queryBuilder, sortField, sortOrder);

    // Pagination
    queryBuilder.offset((page - 1) * limit).limit(limit);

    // ===== Query đếm: KHÔNG joins, KHÔNG subquery deposit =====
    // Trước đây COUNT chạy trên cùng queryBuilder có 4 leftJoinAndSelect + subquery
    // deposit, khiến MySQL phải join/scan nhiều bảng chỉ để đếm số dòng.
    // Tách riêng giúp câu COUNT nhẹ hơn đáng kể khi dữ liệu lớn dần.
    const countQueryBuilder = this.customersRepository
      .createQueryBuilder('customer')
      .where('customer.deletedAt IS NULL');

    CustomerAccessHelper.applyViewFilter(
      countQueryBuilder,
      userId,
      userRole,
      scope,
    );
    this.applyCustomerListFilters(countQueryBuilder, {
      search,
      source,
      status,
      salesUserId,
      marketingUserId,
      creatorId,
      departmentId,
      dateFrom,
      dateTo,
      joinedGroups,
      groupId,
      utmId,
      depositStatus,
    });

    mark('build');
    // Chạy song song 2 query độc lập thay vì tuần tự -> giảm tổng thời gian chờ
    // (đo từng nhánh riêng khi bật CPU_TIMING; Promise.all giữ nguyên)
    let mainMs = 0;
    let countMs = 0;
    const [{ entities, raw }, count] = await Promise.all([
      queryBuilder.getRawAndEntities().then((r) => {
        if (timing) mainMs = Date.now() - tMark;
        return r;
      }),
      countQueryBuilder.getCount().then((r) => {
        if (timing) countMs = Date.now() - tMark;
        return r;
      }),
    ]);
    if (timing) {
      steps['main'] = mainMs;
      steps['count'] = countMs;
      tMark = Date.now();
    }

    // Map the raw sum back to each entity
    // [PERF] Dựng Map 1 lần thay vì raw.find() trong forEach (O(n²)).
    const rawById = new Map<number, any>();
    raw.forEach((r) => rawById.set(Number(r.customer_id || r.id), r));
    entities.forEach((customer) => {
      const rawRow = rawById.get(Number(customer.id));
      if (rawRow) {
        (customer as any).totalDeposit30Days = parseFloat(
          rawRow.totalDepositSum || '0',
        );
      } else {
        (customer as any).totalDeposit30Days = 0;
      }
    });

    mark('mapDeposit');
    // Populate activeAssignees for 1:N feature
    // (Đã xoá 1 query thừa ở đây: trước đây có 1 lần gọi assignmentRepository.find()
    // với where customerId = undefined -> load TOÀN BỘ bảng customer_assignments
    // vào RAM mỗi lần gọi API nhưng không hề dùng kết quả đó ở đâu cả.)
    if (entities.length > 0) {
      // [AGENT] OLD CODE: .leftJoinAndSelect('assignment.assignedTo', 'assignedTo') (cả entity User) + filter() theo từng customer (O(n*m)).
      const activeAssignments = await this.assignmentRepository
        .createQueryBuilder('assignment')
        .leftJoin('assignment.assignedTo', 'assignedTo')
        .addSelect(LIST_USER_COLUMNS('assignedTo'))
        // ⚠️ MỚI - đối xứng salesUser/marketingUser ở trên: "Sales được
        // chia" (CustomerInfoTab.tsx) cũng hiện Tag Role, cần thêm Vị trí.
        .leftJoinAndSelect('assignedTo.position', 'assignedToPosition')
        .where('assignment.status = :status', { status: 'active' })
        .andWhere('assignment.customer_id IN (:...ids)', {
          ids: entities.map((e) => e.id),
        })
        .getMany();

      mark('assignees');
      // [PERF] Gom 1 lần theo customerId (Map) thay vì filter() toàn bộ assignment cho từng dòng.
      const assigneesByCustomerId = new Map<number, User[]>();
      for (const a of activeAssignments) {
        const list = assigneesByCustomerId.get(a.customerId) ?? [];
        list.push(a.assignedTo);
        assigneesByCustomerId.set(a.customerId, list);
      }
      entities.forEach((customer) => {
        (customer as any).activeAssignees = this.mergePrimarySalesIntoAssignees(
          customer,
          assigneesByCustomerId.get(customer.id) ?? [],
        );
      });

      // "Đã joined nhóm" cho cột hiển thị trên bảng danh sách - 1 query
      // JOIN duy nhất cho CẢ TRANG (không phải N query/khách hàng), cùng
      // nguyên tắc với activeAssignees ở trên. Lấy kèm TÊN nhóm (không chỉ
      // đếm số lượng) để FE hiển thị theo đúng pattern "Sales chính/phụ"
      // (tên nhóm đầu tiên + "+N" cho các nhóm còn lại, hover xem chi tiết).
      const joinedGroupsRaw = await this.customerGroupMembershipRepository
        .createQueryBuilder('cgm')
        .innerJoin('cgm.group', 'grp')
        .select('cgm.customer_id', 'customerId')
        .addSelect('grp.id', 'groupId')
        .addSelect('grp.name', 'groupName')
        .where('cgm.customer_id IN (:...ids)', {
          ids: entities.map((e) => e.id),
        })
        .andWhere('cgm.joined = true')
        .orderBy('grp.name', 'ASC')
        .getRawMany();

      mark('joinedGroups');
      const joinedGroupsByCustomerId = new Map<number, Array<{ id: number; name: string }>>();
      for (const row of joinedGroupsRaw) {
        const customerId = Number(row.customerId);
        if (!joinedGroupsByCustomerId.has(customerId)) {
          joinedGroupsByCustomerId.set(customerId, []);
        }
        joinedGroupsByCustomerId.get(customerId)!.push({ id: Number(row.groupId), name: row.groupName });
      }

      entities.forEach((customer) => {
        const groups = joinedGroupsByCustomerId.get(customer.id) ?? [];
        (customer as any).joinedGroups = groups;
        (customer as any).joinedGroupsCount = groups.length;
      });

      // "Ghi chú gần nhất" cho cột mới trên bảng danh sách - 1 query duy nhất cho CẢ TRANG.
      // [PERF 14A-2] Dùng helper chung `loadRecentNotesMap()` (top-5/khách ngay trong SQL, User chỉ `name`).
      // [AGENT] OLD CODE (giữ lại để rollback): tải TOÀN BỘ note của trang rồi cắt 5/khách bằng JS:
      // const MAX_RECENT_NOTES = 5;
      // // [AGENT] OLD CODE: .leftJoinAndSelect('note.createdByUser', 'noteCreator') - kéo cả entity User chỉ để lấy `name`.
      // const noteRows = await this.notesRepository
      //   .createQueryBuilder('note')
      //   .leftJoin('note.createdByUser', 'noteCreator')
      //   .addSelect(['noteCreator.id', 'noteCreator.name'])
      //   .where('note.customer_id IN (:...ids)', {
      //     ids: entities.map((e) => e.id),
      //   })
      //   .orderBy('note.customer_id', 'ASC')
      //   .addOrderBy('note.created_at', 'DESC')
      //   .getMany();
      //
      // mark('notes');
      // const recentNotesByCustomerId = new Map<
      //   number,
      //   Array<{ id: number; note: string; createdAt: Date; createdByName: string | null }>
      // >();
      // for (const noteRow of noteRows) {
      //   const list = recentNotesByCustomerId.get(noteRow.customerId) ?? [];
      //   if (list.length < MAX_RECENT_NOTES) {
      //     list.push({
      //       id: noteRow.id,
      //       note: noteRow.note,
      //       createdAt: noteRow.createdAt,
      //       createdByName: noteRow.createdByUser?.name ?? null,
      //     });
      //   }
      //   recentNotesByCustomerId.set(noteRow.customerId, list);
      // }
      //
      const recentNotesByCustomerId = await this.loadRecentNotesMap(entities.map((e) => e.id));
      mark('notes');

      entities.forEach((customer) => {
        (customer as any).recentNotes = recentNotesByCustomerId.get(customer.id) ?? [];
      });
    }

    // ⚠️ UI Visibility (Phase 3) - xoá field bị ẩn KHỎI từng customer trước
    // khi trả về, KHÔNG set null (xem `UiVisibilityService` JSDoc). Tính 1
    // LẦN cho cả trang (`hiddenKeys` giống nhau cho mọi customer vì phụ
    // thuộc role/phòng ban/vị trí của NGƯỜI GỌI, không phải của customer).
    const hiddenKeys = await this.uiVisibilityService.getHiddenElementKeys(
      userRole,
      'customers',
      callerDepartmentId,
      callerPositionId,
      callerIsRootAdmin,
    );
    if (hiddenKeys.size > 0) {
      entities.forEach((customer) =>
        this.uiVisibilityService.stripHiddenCustomerFields(customer as any, hiddenKeys),
      );
    }

    if (timing) {
      mark('visibility');
      this.logger.log(
        `[Cust-List] total=${Date.now() - tStart}ms ` +
          Object.entries(steps).map(([k, v]) => `${k}=${v}ms`).join(' ') +
          ` rows=${entities.length} limit=${limit} search=${search ? 1 : 0}`,
      );
    }

    return {
      data: entities,
      total: count,
      page,
      limit,
      totalPages: Math.ceil(count / limit),
    };
  }

  async getStats(
    userId: number,
    userRole: string,
    scope?: string | null,
    filters?: CustomerFiltersDto,
  ) {
    const queryBuilder = this.customersRepository
      .createQueryBuilder('customer')
      .where('customer.deletedAt IS NULL');

    // RBAC
    CustomerAccessHelper.applyViewFilter(
      queryBuilder,
      userId,
      userRole,
      scope,
    );

    // [AGENT] OLD CODE (giữ lại để rollback): 5 query getCount() riêng (total/newToday/closed/pending/potential);
    // newToday dùng DATE(CONVERT_TZ(customer.createdAt,'+00:00','+07:00')) = CURDATE() -> bọc hàm trên cột nên
    // KHÔNG dùng được index created_at, và CURDATE() phụ thuộc timezone session MySQL.
    // [AGENT] NEW CODE: 1 query duy nhất (COUNT có điều kiện) + "hôm nay" theo giờ VN tính ở JS thành
    // khoảng [00:00 hôm nay, 00:00 ngày mai) quy về UTC (cùng quy ước created_at lưu UTC như vnDayStartUtc).
    const todayVn = todayVnStr();
    const statsRaw = await queryBuilder
      .clone()
      .select('COUNT(DISTINCT customer.id)', 'total')
      .addSelect(
        'COUNT(DISTINCT CASE WHEN customer.createdAt >= :statsTodayFrom AND customer.createdAt < :statsTodayTo THEN customer.id END)',
        'newToday',
      )
      .addSelect("COUNT(DISTINCT CASE WHEN customer.status = 'closed' THEN customer.id END)", 'closedTotal')
      .addSelect("COUNT(DISTINCT CASE WHEN customer.status = 'pending' THEN customer.id END)", 'pendingTotal')
      .addSelect("COUNT(DISTINCT CASE WHEN customer.status = 'potential' THEN customer.id END)", 'potentialTotal')
      .setParameters({
        statsTodayFrom: vnDayStartUtc(todayVn),
        statsTodayTo: vnDayStartUtc(shiftDateStr(todayVn, 1)),
      })
      .getRawOne<Record<string, string | number | null>>();
    const total = Number(statsRaw?.total ?? 0);
    const newToday = Number(statsRaw?.newToday ?? 0);
    const closedTotal = Number(statsRaw?.closedTotal ?? 0);
    const pendingTotal = Number(statsRaw?.pendingTotal ?? 0);
    const potentialTotal = Number(statsRaw?.potentialTotal ?? 0);

    // [W3] FIX BUG THẬT: trước đây `.leftJoin(...)` + `.where('customer.deletedAt IS NULL')`. TypeORM tự thêm
    // `AND customer.deleted_at IS NULL` vào ĐIỀU KIỆN JOIN nên với khách đã xoá mềm, LEFT JOIN trả customer = NULL
    // và `customer.deleted_at IS NULL` ở WHERE lại ĐÚNG -> phiếu nạp của khách đã xoá VẪN bị cộng vào "Tổng nạp"
    // (chỉ bị che khi có filter khác trên customer như status). innerJoin loại hẳn các dòng đó.
    // [AGENT] OLD CODE: .leftJoin('deposit.customer', 'customer')
    const depositsQuery = this.depositsRepository
      .createQueryBuilder('deposit')
      .innerJoin('deposit.customer', 'customer')
      .where('customer.deletedAt IS NULL');

    CustomerAccessHelper.applyViewFilter(
      depositsQuery,
      userId,
      userRole,
      scope,
    );

    // ⚠️ FIX BUG THẬT (mismatch "Tổng nạp" ở Dashboard vs cột "Nạp tiền" trên
    // bảng danh sách - ảnh chụp màn hình đã báo): trước đây "Tổng nạp" cộng
    // dồn TOÀN BỘ deposit từ trước tới giờ (không giới hạn ngày) của các
    // customer trong phạm vi Xem, trong khi cột "Nạp tiền (30 ngày gần đây)"
    // trên bảng CHỈ tính 30 ngày gần nhất (xem findAll()/getAllDepositsStats())
    // - 2 con số vì vậy không khớp nhau (vd Employee thấy $40 ở thẻ tổng
    // nhưng cộng tay các dòng trên bảng chỉ ra $10), khiến người dùng tưởng
    // nhầm là lỗi rò rỉ dữ liệu ngoài phạm vi RBAC trong khi thực chất chỉ
    // lệch khung thời gian tính toán. `getStats()` hiện KHÔNG nhận filter gì
    // từ Frontend (xem `customersApi.getStats()` - gọi trơn không kèm query
    // param), nên áp thẳng mặc định "30 ngày gần đây" giống hệt cách
    // findAll()/getAllDepositsStats() tự fallback khi thiếu dateFrom, để 2
    // con số luôn khớp nhau.
    // [AGENT] OLD CODE (giữ lại để rollback): luôn cứng 30 ngày + KHÔNG áp
    // filter danh sách -> lọc "Đã chốt" thì cột Nạp tiền chỉ còn nạp của
    // khách đã chốt nhưng thẻ vẫn cộng cả pending/potential/lost => lệch.
    // const thirtyDaysAgoDate = new Date(); ... depositDate >= :thirtyDaysAgo
    // [AGENT] NEW CODE: áp CÙNG bộ lọc + CÙNG khung ngày với findAll().
    if (filters) {
      this.applyCustomerListFilters(depositsQuery as any, filters);
    }
    this.applyDepositDateRange(depositsQuery, filters?.dateFrom, filters?.dateTo);

    // [W3] "Đã rút": CÙNG phạm vi xem + CÙNG bộ lọc khách + CÙNG khung ngày với "Tổng nạp" (chỉ khác bảng/cột ngày)
    // -> "Nạp thực" = Tổng nạp - Đã rút luôn cùng 1 khung. Hai SUM độc lập nên chạy song song.
    const withdrawalsQuery = this.withdrawalsRepository
      .createQueryBuilder('withdrawal')
      .innerJoin('withdrawal.customer', 'customer') // innerJoin (không leftJoin): xem chú thích FIX BUG ở depositsQuery
      .where('customer.deletedAt IS NULL');
    CustomerAccessHelper.applyViewFilter(withdrawalsQuery, userId, userRole, scope);
    if (filters) {
      this.applyCustomerListFilters(withdrawalsQuery as any, filters);
    }
    this.applyDepositDateRange(withdrawalsQuery, filters?.dateFrom, filters?.dateTo, 'withdrawal.withdrawalDate');

    const [totalDepositRaw, totalWithdrawalRaw] = await Promise.all([
      depositsQuery.select('SUM(deposit.amount)', 'total').getRawOne(),
      withdrawalsQuery.select('SUM(withdrawal.amount)', 'total').getRawOne(),
    ]);
    const totalDepositAmount = parseFloat(totalDepositRaw?.total || '0');
    const totalWithdrawalAmount = parseFloat(totalWithdrawalRaw?.total || '0');

    return {
      totalCustomers: total,
      newToday: newToday,
      closedTotal: closedTotal,
      pendingTotal,
      potentialTotal,
      // "Tổng nạp" (KHÔNG tính rút) - giá trị & ý nghĩa giữ nguyên như trước.
      totalDepositAmount,
      // "Đã rút" (chỉ tính rút) và "Nạp thực" (= nạp - rút, có thể ÂM). Làm tròn 2 số lẻ tránh lỗi dấu phẩy động.
      totalWithdrawalAmount,
      netDepositAmount: Math.round((totalDepositAmount - totalWithdrawalAmount) * 100) / 100,
    };
  }

  /**
   * Cổng gác quyền dùng CHUNG cho các sub-resource (note, deposit,
   * assignment-history, group-memberships) - đảm bảo dùng ĐÚNG 1 nguồn
   * filter với findOne()/findAll() (gọi thẳng CustomerAccessHelper.
   * applyViewFilter(), không viết điều kiện phân quyền riêng dễ lệch nhau)
   * theo PERMISSIONS.md mục 1, quy tắc kỹ thuật #2. Chỉ SELECT id (không
   * load quan hệ) để nhẹ - ném CustomerNotFoundException nếu customer
   * không tồn tại HOẶC không thuộc phạm vi Xem của người gọi (403/404 gộp
   * làm 1, không lộ thông tin "có tồn tại nhưng không có quyền" - đúng
   * pattern findOne() đang dùng).
   */
  private async assertCustomerAccessible(
    customerId: number,
    userId: number,
    userRole: string,
    scope?: string | null,
  ): Promise<void> {
    const qb = this.customersRepository
      .createQueryBuilder('customer')
      .select('customer.id')
      .where('customer.id = :id', { id: customerId })
      .andWhere('customer.deletedAt IS NULL');

    CustomerAccessHelper.applyViewFilter(qb, userId, userRole, scope);

    const found = await qb.getOne();
    if (!found) {
      throw new CustomerNotFoundException();
    }
  }

  /**
   * [PERF 14A-1] Bản NHẸ cho thao tác ghi (`update()`/`remove()`): chỉ customer + salesUser/marketingUser/
   * department/utm (đúng field `buildCustomerAuditSnapshot()` + notify đọc). KHÔNG deposits/notes/assignees.
   * Cùng phạm vi xem (`applyViewFilter`) và cùng lỗi `CustomerNotFoundException` như `findOne()`.
   */
  private async findForMutation(id: number, userId: number, userRole: string, scope?: string | null): Promise<Customer> {
    const qb = this.customersRepository
      .createQueryBuilder('customer')
      .leftJoin('customer.salesUser', 'salesUser')
      .addSelect(['salesUser.id', 'salesUser.name'])
      .leftJoinAndSelect('customer.department', 'department')
      .leftJoin('customer.marketingUser', 'marketingUser')
      .addSelect(['marketingUser.id', 'marketingUser.name'])
      .leftJoin('customer.utm', 'utm')
      .addSelect(['utm.id', 'utm.name', 'utm.color'])
      .where('customer.id = :id', { id })
      .andWhere('customer.deletedAt IS NULL');
    CustomerAccessHelper.applyViewFilter(qb, userId, userRole, scope);
    const customer = await qb.getOne();
    if (!customer) throw new CustomerNotFoundException();
    return customer;
  }

  async findOne(
    id: number,
    userId: number,
    userRole: string,
    scope?: string | null,
    // ⚠️ MỚI (UI Visibility Phase 3) - xem chú thích trong findAll().
    callerDepartmentId?: number | null,
    callerPositionId?: number | null,
    // ⚠️ MỚI (isRootAdmin) - xem chú thích trong findAll().
    callerIsRootAdmin?: boolean,
  ) {
    // [PERF 14A-1] Bản detail: KHÔNG join deposits/notes (D×N dòng) + User chỉ cột FE đọc.
    // deposits -> chỉ trả `depositCount`; notes -> truy vấn riêng bên dưới.
    // [AGENT] OLD CODE (giữ lại để rollback):
    // const queryBuilder = this.customersRepository
    //   .createQueryBuilder('customer')
    //   .leftJoinAndSelect('customer.salesUser', 'salesUser')
    //   // ⚠️ MỚI - đối xứng findAll() (xem chú thích tương ứng ở đó).
    //   .leftJoinAndSelect('salesUser.position', 'salesUserPosition')
    //   .leftJoinAndSelect('customer.marketingUser', 'marketingUser')
    //   .leftJoinAndSelect('marketingUser.position', 'marketingUserPosition')
    //   .leftJoinAndSelect('customer.department', 'department')
    //   .leftJoin('customer.utm', 'utm')
    //   .addSelect(['utm.id', 'utm.name', 'utm.color'])
    //   .leftJoinAndSelect('customer.deposits', 'deposits')
    //   .leftJoinAndSelect('customer.notes', 'notes')
    //   .leftJoinAndSelect('notes.createdByUser', 'noteCreator')
    //   .leftJoinAndSelect('notes.updatedByUser', 'noteUpdater')
    //   .leftJoinAndSelect('customer.createdBy', 'createdBy')
    //   .leftJoinAndSelect('customer.updatedBy', 'updatedBy');
    const queryBuilder = this.customersRepository
      .createQueryBuilder('customer')
      .leftJoin('customer.salesUser', 'salesUser')
      .addSelect(['salesUser.id', 'salesUser.name', 'salesUser.role'])
      .leftJoin('salesUser.position', 'salesUserPosition')
      .addSelect(['salesUserPosition.id', 'salesUserPosition.name', 'salesUserPosition.color'])
      .leftJoin('customer.marketingUser', 'marketingUser')
      .addSelect(['marketingUser.id', 'marketingUser.name', 'marketingUser.role'])
      .leftJoin('marketingUser.position', 'marketingUserPosition')
      .addSelect(['marketingUserPosition.id', 'marketingUserPosition.name', 'marketingUserPosition.color'])
      .leftJoinAndSelect('customer.department', 'department')
      .leftJoin('customer.utm', 'utm')
      .addSelect(['utm.id', 'utm.name', 'utm.color'])
      .leftJoin('customer.createdBy', 'createdBy')
      .addSelect(['createdBy.id', 'createdBy.name', 'createdBy.role'])
      .leftJoin('customer.updatedBy', 'updatedBy')
      .addSelect(['updatedBy.id', 'updatedBy.name']);

    queryBuilder.where('customer.id = :id', { id });
    queryBuilder.andWhere('customer.deletedAt IS NULL');

    CustomerAccessHelper.applyViewFilter(
      queryBuilder,
      userId,
      userRole,
      scope,
    );

    const customer = await queryBuilder.getOne();

    if (!customer) {
      throw new CustomerNotFoundException();
    }

    // [PERF 14A-1] 3 truy vấn độc lập chạy song song (pool nhỏ nhưng đều rất nhẹ).
    // [AGENT] OLD CODE: deposits/notes join chung query chính + sort trong JS + assignedTo User đầy đủ.
    const [notes, depositCount, activeAssignments] = await Promise.all([
      this.notesRepository
        .createQueryBuilder('note')
        .leftJoin('note.createdByUser', 'noteCreator')
        .addSelect(['noteCreator.id', 'noteCreator.name'])
        .leftJoin('note.updatedByUser', 'noteUpdater')
        .addSelect(['noteUpdater.id', 'noteUpdater.name'])
        .where('note.customerId = :id', { id })
        .orderBy('note.createdAt', 'DESC')
        .getMany(),
      this.depositsRepository.count({ where: { customerId: id } }),
      this.assignmentRepository
        .createQueryBuilder('assignment')
        .leftJoin('assignment.assignedTo', 'assignedTo')
        .addSelect(['assignedTo.id', 'assignedTo.name', 'assignedTo.role'])
        .leftJoin('assignedTo.position', 'assignedToPosition')
        .addSelect(['assignedToPosition.id', 'assignedToPosition.name', 'assignedToPosition.color'])
        .where('assignment.status = :status', { status: 'active' })
        .andWhere('assignment.customer_id = :id', { id })
        .getMany(),
    ]);
    customer.notes = notes;
    (customer as any).depositCount = depositCount;

    (customer as any).activeAssignees = this.mergePrimarySalesIntoAssignees(
      customer,
      activeAssignments.map((a) => a.assignedTo),
    );

    // ⚠️ UI Visibility (Phase 3) - GIỐNG HỆT findAll(), phải xoá SAU khi gán
    // `activeAssignees` ở trên (field:sales_assignment strip luôn cả
    // activeAssignees - xem `stripHiddenCustomerFields()`), nếu xoá trước sẽ
    // bị gán đè lại field vừa xoá.
    const hiddenKeys = await this.uiVisibilityService.getHiddenElementKeys(
      userRole,
      'customers',
      callerDepartmentId,
      callerPositionId,
      callerIsRootAdmin,
    );
    if (hiddenKeys.size > 0) {
      this.uiVisibilityService.stripHiddenCustomerFields(customer as any, hiddenKeys);
    }

    return customer;
  }

  /**
   * ⚠️ FIX BUG THẬT (đợt rà soát toàn bộ audit log theo yêu cầu người dùng -
   * cùng lớp bug `positionId`/`targetUserId` raw ở `UsersService`): trước
   * đây `CREATE_NOTE`/`UPDATE_NOTE`/`DELETE_NOTE` log thẳng cả entity
   * `CustomerNote` (`{ ...note }`/`savedNote`) - `createdBy`/`updatedBy` ở
   * entity này là cột FK THÔ (`number`, KHÔNG phải relation `createdByUser`/
   * `updatedByUser`) nên luôn hiện ra dạng ID số vô nghĩa. Bỏ HẲN 2 field
   * này khỏi snapshot (không chỉ resolve tên) vì luôn TRÙNG với "Người thực
   * hiện" mà chính dòng audit log đã hiển thị riêng (`log.user`) - đúng
   * nguyên tắc đã áp dụng cho `createdBy`/`updatedBy` ở
   * `PeriodicTasksService.buildAuditSnapshot()`/`lock()`. `customerId` cũng
   * bỏ luôn - đang xem lịch sử của 1 ghi chú NGAY TRONG trang chi tiết
   * khách hàng đó, biết trước customer nào, số ID không thêm thông tin gì.
   */
  private buildNoteAuditSnapshot(note: CustomerNote): Record<string, unknown> {
    return {
      note: note.note,
      noteType: note.noteType,
      isImportant: note.isImportant,
    };
  }

  /**
   * ⚠️ FIX BUG THẬT (đợt rà soát toàn bộ audit log - cùng lớp bug
   * `positionId`/note ở trên): `CREATE_DEPOSIT`/`DELETE_DEPOSIT` trước đây
   * log thẳng cả entity `Deposit` (`savedDeposit`/`deposit`) - entity này có
   * CẢ cột FK thô (`customerId`, `createdById`, `createdBy_OLD`) LẪN quan hệ
   * `customer` (chỉ có `{id}` rút gọn vì tạo bằng `{ id: customerId }`, dễ
   * rơi vào nhánh "Dữ liệu phức hợp") - không field nào trong số này có ý
   * nghĩa khi xem lại lịch sử nạp tiền của 1 customer (đang xem NGAY TRONG
   * trang chi tiết customer đó). `createdBy`/`createdById` bỏ hẳn - luôn
   * TRÙNG "Người thực hiện" đã hiển thị riêng (`log.user`), đúng nguyên tắc
   * đã áp dụng cho `buildNoteAuditSnapshot()`/`buildCustomerAuditSnapshot()`.
   */
  private buildDepositAuditSnapshot(deposit: Deposit): Record<string, unknown> {
    return {
      amount: deposit.amount,
      depositDate: deposit.depositDate,
      broker: deposit.broker,
      note: deposit.note,
    };
  }

  /**
   * [PERF 14A-5] Nạp lại 1 ghi chú sau khi tạo/sửa để trả về FE - User chỉ `id,name`
   * (FE chỉ đọc `createdByUser.name` và `updatedByUser.fullName || name`; entity User không có fullName).
   */
  private loadNoteWithUsers(id: number, withUpdater: boolean) {
    const qb = this.notesRepository
      .createQueryBuilder('note')
      .leftJoin('note.createdByUser', 'createdByUser')
      .addSelect(['createdByUser.id', 'createdByUser.name']);
    if (withUpdater) {
      qb.leftJoin('note.updatedByUser', 'updatedByUser').addSelect(['updatedByUser.id', 'updatedByUser.name']);
    }
    return qb.where('note.id = :id', { id }).getOne();
  }

  /** [PERF 14A-5] Như trên cho deposit: `createdBy` chỉ `id,name` (FE chỉ đọc `createdBy?.name`). */
  private loadDepositWithCreator(id: number) {
    return this.depositsRepository
      .createQueryBuilder('deposit')
      .leftJoin('deposit.createdBy', 'createdBy')
      .addSelect(['createdBy.id', 'createdBy.name'])
      .where('deposit.id = :id', { id })
      .getOne();
  }

  async createNote(
    customerId: number,
    dto: CreateCustomerNoteDto,
    userId: number,
    userRole: string,
    scope?: string | null,
  ) {
    // ⚠️ FIX PERMISSIONS.md mục 2.1/4.0b: trước đây chỉ query đơn giản
    // (không qua CustomerAccessHelper) - BẤT KỲ role nào đăng nhập cũng
    // ghi note được vào customer bất kỳ, không riêng phạm vi của mình.
    await this.assertCustomerAccessible(customerId, userId, userRole, scope);

    const note = this.notesRepository.create({
      ...dto,
      customerId,
      createdBy: userId,
    });

    const savedNote = await this.notesRepository.save(note);

    this.auditService.logActionAsync(
      userId,
      'CREATE_NOTE',
      'customer_note',
      (savedNote as any).id,
      null,
      this.buildNoteAuditSnapshot(savedNote as any),
      undefined,
      undefined,
      { customerId },
    );

    // Thông báo (Phase 3): KHÔNG kèm nội dung ghi chú (có thể chứa PII). Cần
    // đọc tên khách + người liên quan nên chạy nền, không làm chậm response.
    void this.notifySafely('createNote', async () => {
      const snap = await this.loadNotifySnapshot(customerId);
      if (!snap) return;
      this.notificationsService.emit({
        type: 'customer.note_created',
        actorId: userId,
        entity: { type: 'customer', id: customerId },
        subEntity: { type: 'customer_note', id: (savedNote as any).id },
        entityName: snap.name,
        recipients: { customer: toRecipientCustomer(snap) },
      });
    });

    // [AGENT] OLD CODE (Plan CPU 14A-5): return this.notesRepository.findOne({ where: { id }, relations: ['createdByUser'] });
    return this.loadNoteWithUsers((savedNote as any).id, false);
  }

  /**
   * Cổng gác DUY NHẤT cho sửa/xoá 1 ghi chú khách hàng (customer_notes.edit
   * / customer_notes.delete) - thay thế hoàn toàn bypass cứng cũ "ghi chú
   * của chính mình luôn sửa/xoá được bất kể permission". Giờ đây HOÀN TOÀN
   * Dynamic theo `role_permissions` (Admin tự bật/tắt qua trang "Phân
   * quyền" - KHÔNG cần migration để thêm/bớt cho role nào):
   *
   *  - KHÔNG có dòng permission nào cho role này -> luôn bị chặn, KỂ CẢ với
   *    ghi chú do chính mình tạo (khác hẳn thiết kế cũ). Admin có thể chủ
   *    động tắt hẳn quyền sửa/xoá ghi chú của 1 Role qua UI nếu muốn.
   *  - scope='own': chỉ sửa/xoá được ghi chú CHÍNH MÌNH tạo
   *    (`note.createdBy === userId`).
   *  - scope='department': sửa/xoá được ghi chú của KHÁCH HÀNG thuộc phòng
   *    ban mình quản lý (`department.manager_user_id = mình`), bất kể ai
   *    tạo ra ghi chú đó.
   *  - scope='all': sửa/xoá được MỌI ghi chú.
   *
   * Admin luôn bypass tuyệt đối (đúng nguyên tắc 3 lối thoát hiểm bắt buộc
   * của dự án: PermissionGuard, RolesService.getMyPermissions(), và mọi
   * helper tự check quyền như hàm này).
   */
  private async assertNoteManageable(
    note: CustomerNote,
    customerId: number,
    userId: number,
    userRole: string,
    departmentId: number | null,
    permissionKey: 'customer_notes.edit' | 'customer_notes.delete',
    forbiddenMessage: string,
  ): Promise<void> {
    if (userRole === Role.ADMIN) {
      await this.assertCustomerAccessible(customerId, userId, userRole, PermissionScope.ALL);
      return;
    }

    const { allowed, scope } = await this.permissionsService.hasPermission(
      userRole,
      permissionKey,
      departmentId,
    );

    if (!allowed) {
      throw new ForbiddenException(forbiddenMessage);
    }

    if (scope === PermissionScope.OWN) {
      if (note.createdBy !== userId) {
        throw new ForbiddenException(forbiddenMessage);
      }
      // ⚠️ FIX BUG THẬT (báo cáo 2026-09-08: Employee được cấp
      // `customer_notes.edit` scope='own' bị 404 "Không tìm thấy khách hàng
      // này" khi Lưu sửa ĐÚNG ghi chú do chính mình tạo):
      //
      // Nguyên nhân gốc: trước đây dòng dưới đây gọi cứng
      // `assertCustomerAccessible(customerId, userId, userRole, null)` -
      // `null` rơi vào nhánh mặc định của `CustomerAccessHelper.
      // applyViewFilter()`, tức là bắt buộc user phải là NGƯỜI TẠO/SALES
      // CHÍNH/đang được GÁN CHIA SẺ của chính khách hàng đó thì mới qua
      // được. Nhưng `customer_notes.create` (permission dùng để TẠO ra ghi
      // chú ban đầu) hoàn toàn có thể có scope RỘNG HƠN (vd 'department'/
      // 'all') - Admin cấp cho Employee được viết note trên MỌI khách hàng
      // trong phòng ban, không chỉ khách của riêng mình. Hệ quả: Employee
      // tạo note thành công trên 1 khách hàng KHÔNG PHẢI của mình (do
      // scope tạo note rộng), nhưng khi quay lại SỬA đúng note đó (scope
      // sửa note = 'own', đã tự kiểm tra `note.createdBy === userId` ở
      // trên - ĐÚNG rồi) thì bị chặn nhầm bởi recheck khách hàng quá hẹp
      // (own-only) - không nhất quán với quyền họ thực sự có.
      //
      // Sửa: recheck khách hàng bằng CHÍNH scope thật của `customers.view`
      // (tra động qua PermissionsService, KHÔNG hardcode 'own'/null nữa) -
      // đây mới là nguồn chân lý đúng cho câu hỏi "user này có được đụng
      // vào khách hàng này không", nhất quán với cách `findOne()`/
      // `createNote()` đang xác định phạm vi truy cập khách hàng.
      const { scope: viewScope } = await this.permissionsService.hasPermission(
        userRole,
        'customers.view',
        departmentId,
      );
      await this.assertCustomerAccessible(customerId, userId, userRole, viewScope);
      return;
    }

    // 'department' hoặc 'all' - áp ĐÚNG scope này vào việc xác nhận truy
    // cập khách hàng chứa ghi chú (tái dùng CustomerAccessHelper sẵn có
    // qua assertCustomerAccessible, cùng 1 nguồn chân lý với view/manage
    // khách hàng).
    await this.assertCustomerAccessible(customerId, userId, userRole, scope);
  }

  async updateNote(
    customerId: number,
    noteId: number,
    dto: UpdateCustomerNoteDto,
    userId: number,
    userRole: string,
    departmentId: number | null,
  ) {
    const note = await this.notesRepository.findOne({ where: { id: noteId, customerId } });
    if (!note) throw new NotFoundException('Không tìm thấy ghi chú');

    await this.assertNoteManageable(
      note,
      customerId,
      userId,
      userRole,
      departmentId,
      'customer_notes.edit',
      'Bạn không có quyền sửa ghi chú này',
    );

    const before = this.buildNoteAuditSnapshot(note);
    this.notesRepository.merge(note, dto);
    // ⚠️ MỚI: luôn ghi nhận người SỬA CUỐI (kể cả khi người này chính là
    // người tạo - vẫn set để nhất quán, FE chỉ hiển thị TÊN người sửa khi
    // `updatedBy !== createdBy`, xem CustomerNotesTab.tsx) - phục vụ yêu
    // cầu "khi A tạo, B sửa thì phải có dòng ghi chú nhỏ hệ thống tự tạo
    // báo ai là người sửa cuối cùng".
    note.updatedBy = userId;
    // Đếm số lần đã sửa - tăng mỗi lần PATCH thành công, bất kể ai sửa
    // (kể cả tự sửa ghi chú của chính mình) - phục vụ yêu cầu hiển thị
    // "Đã sửa N lần" trên UI.
    note.editCount = (note.editCount ?? 0) + 1;
    const savedNote = await this.notesRepository.save(note);

    this.auditService.logActionAsync(
      userId,
      'UPDATE_NOTE',
      'customer_note',
      savedNote.id,
      before,
      this.buildNoteAuditSnapshot(savedNote),
      undefined,
      undefined,
      { customerId },
    );

    // [AGENT] OLD CODE (Plan CPU 14A-5): return this.notesRepository.findOne({ where: { id }, relations: ['createdByUser', 'updatedByUser'] });
    return this.loadNoteWithUsers(savedNote.id, true);
  }

  async deleteNote(
    customerId: number,
    noteId: number,
    userId: number,
    userRole: string,
    departmentId: number | null,
  ) {
    const note = await this.notesRepository.findOne({ where: { id: noteId, customerId } });
    if (!note) throw new NotFoundException('Không tìm thấy ghi chú');

    await this.assertNoteManageable(
      note,
      customerId,
      userId,
      userRole,
      departmentId,
      'customer_notes.delete',
      'Bạn không có quyền xoá ghi chú này',
    );

    const oldData = this.buildNoteAuditSnapshot(note);
    await this.notesRepository.remove(note);

    this.auditService.logActionAsync(
      userId,
      'DELETE_NOTE',
      'customer_note',
      noteId,
      oldData,
      null,
      undefined,
      undefined,
      { customerId },
    );

    return { message: 'Đã xoá ghi chú' };
  }

  async createDeposit(
    customerId: number,
    dto: CreateDepositDto,
    userId: number,
    userRole: string,
    scope?: string | null,
  ) {
    // ⚠️ FIX PERMISSIONS.md mục 2.1/4.0b: trước đây chỉ check tồn tại,
    // KHÔNG check phạm vi -> Manager tạo được deposit cho customer NGOÀI
    // phòng ban mình quản lý. Dùng chung cổng gác với findOne(), đồng thời
    // giờ cho phép Employee gọi endpoint này (trước đây bị loại hẳn khỏi
    // @Roles dù có thể đang là sales chính của customer đó) - phạm vi thực
    // tế vẫn bị giới hạn đúng bởi assertCustomerAccessible ngay dưới đây.
    await this.assertCustomerAccessible(customerId, userId, userRole, scope);

    // [AGENT] OLD CODE (Plan CPU 14A-5): findOne({ id, deletedAt: IsNull() }) + throw NotFoundException -
    // THỪA: assertCustomerAccessible() ngay trên đã lọc deletedAt IS NULL và ném CustomerNotFoundException.
    if (dto.amount <= 0) {
      throw new BadRequestException('Số tiền phải lớn hơn 0');
    }

    // [B1] Cột `date`: chỉ lấy YYYY-MM-DD (IsDateString cho phép cả chuỗi ISO có giờ/offset) - giống phiếu rút.
    const depositDate = String(dto.depositDate).slice(0, 10);
    const broker = dto.broker ?? null;
    const note = dto.note ?? null;

    // [B1] FIX double-submit: bấm "Lưu" 2 lần (hoặc FE retry) trước đây tạo 2 phiếu nạp y hệt -> Tổng nạp bị nhân đôi.
    // Khoá hàng khách (FOR UPDATE) để các request cùng khách chạy tuần tự, rồi nếu phiếu GIỐNG HỆT của CHÍNH người
    // này vừa được tạo trong DOUBLE_SUBMIT_WINDOW_SECONDS giây thì trả lại phiếu đó (idempotent) thay vì tạo thêm.
    const depositManager = this.depositsRepository.manager;
    const tx = await depositManager.transaction(async (em) => {
      await lockCustomerRow(em, customerId);
      const repo = em.getRepository(Deposit);
      const dup = await repo
        .createQueryBuilder('deposit')
        .where('deposit.customerId = :customerId', { customerId })
        .andWhere('deposit.createdById = :userId', { userId })
        .andWhere('deposit.amount = :amount', { amount: dto.amount })
        .andWhere('deposit.depositDate = :depositDate', { depositDate })
        .andWhere('deposit.broker <=> :broker', { broker })
        .andWhere('deposit.note <=> :note', { note })
        .andWhere(
          `deposit.createdAt >= (NOW() - INTERVAL ${DOUBLE_SUBMIT_WINDOW_SECONDS} SECOND)`,
        )
        .orderBy('deposit.id', 'DESC')
        .getOne();
      if (dup) return { saved: dup, replayed: true };

      const deposit = repo.create({
        ...dto,
        depositDate: depositDate as unknown as Date,
        customer: { id: customerId } as Customer,
        createdById: userId,
        createdBy_OLD: userId, // ← Populate legacy NOT NULL column
      });
      return { saved: await repo.save(deposit), replayed: false };
    });

    const { saved: savedDeposit, replayed } = tx;
    if (replayed) {
      return savedDeposit;
    }

    this.auditService.logActionAsync(
      userId,
      'CREATE_DEPOSIT',
      'deposit',
      (savedDeposit as any).id,
      null,
      this.buildDepositAuditSnapshot(savedDeposit),
      undefined,
      undefined,
      { customerId },
    );

    return savedDeposit;
  }

  async getDeposits(customerId: number, userId: number, userRole: string, scope?: string | null) {
    // ⚠️ FIX PERMISSIONS.md mục 2.1/4.0b: trước đây KHÔNG check phạm vi -
    // bất kỳ role nào cũng xem được lịch sử nạp tiền (dữ liệu tài chính)
    // của customer bất kỳ. Mức độ nghiêm trọng: Cao.
    await this.assertCustomerAccessible(customerId, userId, userRole, scope);

    return this.depositsRepository
      .createQueryBuilder('deposit')
      .where('deposit.customerId = :customerId', { customerId })
      // [AGENT] OLD CODE (Plan CPU 14A-5): .leftJoinAndSelect('deposit.createdBy', 'createdBy')
      .leftJoin('deposit.createdBy', 'createdBy')
      .addSelect(['createdBy.id', 'createdBy.name'])
      .orderBy('deposit.depositDate', 'DESC')
      .addOrderBy('deposit.createdAt', 'DESC')
      .limit(5)
      .getMany();
  }

  /**
   * Sửa GHI CHÚ phiếu nạp. Số tiền/ngày/sàn cố định (DTO không nhận).
   * Không có cột `updated_by` trên `deposits` (và không thêm - tránh migration),
   * nên "ai sửa" được ghi ở audit log (`UPDATE_DEPOSIT_NOTE`, kèm note cũ/mới);
   * `updated_at` tự cập nhật nhờ @UpdateDateColumn.
   */
  async updateDepositNote(
    depositId: number,
    dto: UpdateDepositNoteDto,
    userId: number,
    userRole: string,
    scope?: string | null,
  ) {
    const deposit = await this.depositsRepository.findOne({ where: { id: depositId } });
    if (!deposit) {
      throw new NotFoundException('Không tìm thấy bản ghi nạp tiền');
    }

    // Cùng cổng gác phạm vi với createDeposit(): ngoài phạm vi -> 404 như findOne().
    await this.assertCustomerAccessible(deposit.customerId, userId, userRole, scope);

    const before = this.buildDepositAuditSnapshot(deposit);
    const newNote = (dto.note ?? '').trim();
    deposit.note = newNote === '' ? (null as unknown as string) : newNote;
    await this.depositsRepository.save(deposit);

    this.auditService.logActionAsync(
      userId,
      'UPDATE_DEPOSIT_NOTE',
      'deposit',
      depositId,
      before,
      this.buildDepositAuditSnapshot(deposit),
      undefined,
      undefined,
      { customerId: deposit.customerId },
    );

    // [AGENT] OLD CODE (Plan CPU 14A-5): return this.depositsRepository.findOne({ where: { id: depositId }, relations: ['createdBy'] });
    return this.loadDepositWithCreator(depositId);
  }

  async deleteDeposit(
    id: number,
    userId?: number,
    userRole?: string,
    scope?: string | null,
  ) {
    const deposit = await this.depositsRepository.findOne({ where: { id } });
    if (!deposit) {
      throw new NotFoundException('Không tìm thấy bản ghi nạp tiền');
    }
    // [B1] FIX IDOR: `customers.delete` cấu hình được cho role khác Admin (scope own/department) nhưng trước đây
    // xoá phiếu nạp KHÔNG kiểm phạm vi -> xoá được phiếu nạp (dữ liệu tài chính) của khách NGOÀI phạm vi chỉ
    // bằng cách đoán id. Cùng cổng phạm vi với createDeposit()/updateDepositNote() và xoá phiếu rút.
    if (userRole !== undefined) {
      await this.assertCustomerAccessible(
        deposit.customerId,
        userId as number,
        userRole,
        scope,
      );
    }
    const result = await this.depositsRepository.remove(deposit);

    if (userId) {
      this.auditService.logActionAsync(
        userId,
        'DELETE_DEPOSIT',
        'deposit',
        id,
        this.buildDepositAuditSnapshot(deposit),
        null,
        undefined,
        undefined,
        { customerId: deposit.customerId },
      );
    }
    return result;
  }

  async update(
    id: number,
    updateCustomerDto: UpdateCustomerDto,
    userId: number,
    userRole: string,
    scope?: string | null,
    caller?: UtmCaller,
  ) {
    // [PERF 14A-1] OLD CODE: const customer = await this.findOne(id, userId, userRole, scope);
    const customer = await this.findForMutation(id, userId, userRole, scope);

    // Không cần check quyền sửa riêng ở đây: findOne() ở trên đã áp dụng
    // CustomerAccessHelper.applyViewFilter() - nếu user không có quyền
    // XEM khách hàng này, findOne() đã ném CustomerNotFoundException rồi,
    // code sẽ không chạy tới được dòng này. Với app này, phạm vi Xem và
    // phạm vi Sửa là một (xem chú thích đầu file customer-access.helper.ts).

    // ⚠️ FIX BUG THẬT (audit log "oldData" không phải dữ liệu CŨ): trước đây
    // `oldData = { ...customer }` được chụp SAU khi Step 1/1b/2 bên dưới đã
    // tự sửa thẳng `customer.salesUser`/`marketingUser`/`departmentId` trong
    // bộ nhớ - lúc chụp thì "cũ" đã lẫn "mới", audit log không bao giờ thấy
    // được sales/marketing/phòng ban THẬT SỰ đổi từ đâu. Chụp `before` NGAY
    // ở đây - TRƯỚC bất kỳ mutation nào - dùng `buildCustomerAuditSnapshot()`
    // (mirror `PeriodicTasksService.update()`, biến `before`/`beforeStatusId`).
    const before = this.buildCustomerAuditSnapshot(customer);

    // Thông báo (Phase 3): chụp trạng thái "trước" TRƯỚC mọi mutation bên dưới
    // (null nếu flag tắt → không thêm query nào vào luồng cũ).
    const notifyBefore = await this.captureNotifySnapshot(id);

    const today = this.getTodayVn();
    const todayStr = today.toISOString().split('T')[0];

    // Step 1: Handle salesUserId assignment explicitly (Case B)
    if (updateCustomerDto.salesUserId === null) {
      customer.salesUser = null;
      customer.salesUserId = null;
    } else if (
      updateCustomerDto.salesUserId !== undefined &&
      updateCustomerDto.salesUserId !== customer.salesUserId
    ) {
      const userRepo = this.customersRepository.manager.getRepository(User);
      const salesUser = await userRepo.findOneBy({
        id: updateCustomerDto.salesUserId,
        isActive: true,
      });
      if (!salesUser) {
        throw new BadRequestException(
          `Nhân viên ID ${updateCustomerDto.salesUserId} không tồn tại hoặc đã bị khóa`,
        );
      }
      customer.salesUser = salesUser;
      customer.salesUserId = salesUser.id;
    }

    // Step 1b: Handle marketingUserId assignment explicitly (giống Step 1,
    // nhưng độc lập với Sales — Marketing phụ trách là 1 quan hệ riêng)
    if (updateCustomerDto.marketingUserId === null) {
      customer.marketingUser = null;
      customer.marketingUserId = null;
    } else if (
      updateCustomerDto.marketingUserId !== undefined &&
      updateCustomerDto.marketingUserId !== customer.marketingUserId
    ) {
      const userRepo = this.customersRepository.manager.getRepository(User);
      const marketingUser = await userRepo.findOneBy({
        id: updateCustomerDto.marketingUserId,
        isActive: true,
      });
      if (!marketingUser) {
        throw new BadRequestException(
          `Nhân viên ID ${updateCustomerDto.marketingUserId} không tồn tại hoặc đã bị khóa`,
        );
      }
      customer.marketingUser = marketingUser;
      customer.marketingUserId = marketingUser.id;
    }

    // Step 2: Handle departmentId assignment explicitly
    // ⚠️ FIX BUG THẬT (TypeORM Relation Precedence - xem
    // `SKILL_NESTJS_BACKEND.md` mục 13): nhánh else-if trước đây CHỈ sửa
    // `customer.departmentId` (cột FK thô) mà KHÔNG sửa `customer.department`
    // (relation object đã được `findOne()` load ĐẦY ĐỦ ở trên) - object cũ
    // vẫn còn nguyên trong bộ nhớ nên (1) audit log "sau khi sửa" vẫn hiện
    // tên phòng ban CŨ, và (2) có rủi ro TypeORM ưu tiên relation object đã
    // load khi `.save()`, ghi ĐÈ `department_id` về giá trị cũ xuống DB. Gán
    // `{ id }` tạm (mirror ĐÚNG cách `customer.updatedBy` đã fix bên dưới),
    // để `buildCustomerAuditSnapshot()` tự fetch lại tên đầy đủ sau khi save
    // (xem `newDepartment` ở dưới).
    let departmentChanged = false;
    if (updateCustomerDto.departmentId === null) {
      customer.department = null;
      customer.departmentId = null;
      departmentChanged = true;
    } else if (
      updateCustomerDto.departmentId !== undefined &&
      updateCustomerDto.departmentId !== customer.departmentId
    ) {
      customer.departmentId = updateCustomerDto.departmentId;
      customer.department = { id: updateCustomerDto.departmentId } as Department;
      departmentChanged = true;
    }

    // Logic cho assignedDate: Tự động set khi salesUserId được gán lần đầu
    if (
      updateCustomerDto.salesUserId &&
      !customer.assignedDate &&
      !updateCustomerDto.assignedDate
    ) {
      (updateCustomerDto as any).assignedDate = todayStr;
    }

    // Logic cho closedDate: Tự động set khi status chuyển sang 'closed' lần đầu
    if (
      updateCustomerDto.status === 'closed' &&
      !customer.closedDate &&
      !updateCustomerDto.closedDate
    ) {
      (updateCustomerDto as any).closedDate = todayStr;
    }

    await this.assertValidStatus(updateCustomerDto.status);

    try {
      // FIX (2026-09-23): chỉ normalize field THẬT SỰ có gửi lên (tránh
      // normalizeSearchableText(undefined) === null ghi đè mất field người
      // dùng không hề đụng tới - PATCH là partial update).
      const normalizedFields: {
        name?: string;
        email?: string | null;
        campaign?: string | null;
        utmId?: number | null;
      } = {};
      if (updateCustomerDto.name !== undefined) {
        normalizedFields.name =
          normalizeSearchableText(updateCustomerDto.name) ??
          updateCustomerDto.name;
      }
      if (updateCustomerDto.email !== undefined) {
        normalizedFields.email = normalizeSearchableText(
          updateCustomerDto.email,
        );
      }
      if (updateCustomerDto.campaign !== undefined) {
        normalizedFields.campaign = normalizeSearchableText(
          updateCustomerDto.campaign,
        );
      }
      // UTM: chỉ validate khi utmId THAY ĐỔI so với hiện tại (UTM đã khoá/restricted vẫn giữ được, PLAN case 8-9).
      if (caller && (updateCustomerDto.utmId !== undefined || updateCustomerDto.campaign !== undefined)) {
        const resolved = await this.utmsService.resolveForCustomer(
          { utmId: updateCustomerDto.utmId, campaign: updateCustomerDto.campaign },
          caller,
          customer.utmId ?? null,
        );
        if (resolved) {
          normalizedFields.campaign = resolved.campaign;
          normalizedFields.utmId = resolved.utmId;
        }
      }

      this.customersRepository.merge(customer, {
        ...updateCustomerDto,
        ...normalizedFields,
        phone:
          updateCustomerDto.phone?.trim() === ''
            ? null
            : updateCustomerDto.phone,
        updatedById: userId,
        updatedBy_OLD: userId, // ← Populate legacy nullable or NOT NULL column
      } as any);

      // TypeORM relation precedence (SKILL_NESTJS_BACKEND §13): findOne() đã nạp `utm` -> gán relation tường minh.
      if ('utmId' in normalizedFields) {
        customer.utm = normalizedFields.utmId ? ({ id: normalizedFields.utmId } as Utm) : null;
      }

      // FIX For TypeORM relation precedence: Ensure the actual relation is updated
      customer.updatedBy = { id: userId } as User;

      const saved = await this.customersRepository.save(customer);

      // `saved.department` ở đây có thể chỉ còn `{ id }` (rút gọn tạm ở Step 2
      // để persist đúng FK) - fetch lại ĐẦY ĐỦ nếu vừa đổi, để audit snapshot
      // "sau khi sửa" có tên phòng ban đọc được (mirror `PeriodicTasksService.
      // update()` - biến `newDepartment`/`newStatus`). Không đổi -> tái dùng
      // đúng entity đã load sẵn từ `findOne()` (đã có tên).
      const newDepartment = departmentChanged
        ? saved.departmentId != null
          ? await this.customersRepository.manager
            .getRepository(Department)
            .findOneBy({ id: saved.departmentId })
          : null
        : (saved.department ?? null);

      this.auditService.logActionAsync(
        userId,
        'UPDATE_CUSTOMER',
        'customer',
        (saved as any).id,
        before,
        this.buildCustomerAuditSnapshot(saved, { department: newDepartment }),
      );

      if (notifyBefore) {
        void this.notifySafely('update', () =>
          this.emitCustomerUpdateNotifications(notifyBefore, saved, userId),
        );
      }
      return saved;
    } catch (error: any) {
      if (error.code === 'ER_DUP_ENTRY') {
        throw new DuplicatePhoneException();
      }
      throw error;
    }
  }

  /**
   * ⚠️ FIX BUG THẬT (báo lỗi trực tiếp từ người dùng: cấp permission
   * `customers.delete` cho 1 role KHÔNG PHẢI admin qua trang "Phân quyền"
   * xong vẫn bị chặn không xoá được). Nguyên nhân: hàm này gọi
   * `CustomerAccessHelper.canDelete()` - hàm đó HARDCODE
   * `userRole === Role.ADMIN`, hoàn toàn phớt lờ `role_permissions` mà
   * `PermissionGuard`/`@RequirePermission('customers.delete')` ở controller
   * ĐÃ kiểm tra động rồi. Kết quả: guard cho qua (vì role_permissions đã
   * cấp `customers.delete` cho role đó), nhưng xuống tới service lại bị
   * chặn lần 2 bởi 1 rào cản KHÔNG đọc DB, luôn luôn từ chối mọi role khác
   * admin - mâu thuẫn trực tiếp với chính hệ thống phân quyền động của dự án
   * (xem PERMISSIONS.md, và nguyên tắc "role==='admin' hardcode CHỈ được
   * dùng làm lối thoát hiểm, KHÔNG được dùng để CHẶN thêm 1 permission đã
   * được cấp qua role_permissions").
   *
   * SỬA: bỏ hẳn rào cản `canDelete()` thừa này. `findOne()` phía trên ĐÃ ĐỦ
   * để gác quyền xoá - đúng nguyên tắc xuyên suốt module này ("phạm vi XEM
   * và SỬA là MỘT", xem JSDoc đầu `CustomerAccessHelper`): PermissionGuard
   * xác nhận caller CÓ quyền `customers.delete`, `findOne()` xác nhận
   * khách hàng này nằm trong phạm vi XEM (scope) của caller - nếu không,
   * `findOne()` tự ném `CustomerNotFoundException` trước khi chạy tới đây.
   * Không cần thêm 1 bộ điều kiện riêng dễ bị lệch khỏi applyViewFilter.
   *
   * Việc "Xoá vĩnh viễn" (irreversible) vẫn tách RIÊNG hoàn toàn - đã đổi
   * sang permission `customers.hard_delete` (khác `customers.delete`) ở
   * `hardDelete()`/`customers.controller.ts`, xem migration
   * `SplitCustomersHardDeletePermission`.
   */
  async remove(id: number, userId: number, userRole: string, scope?: string | null) {
    // [PERF 14A-1] OLD CODE: const customer = await this.findOne(id, userId, userRole, scope);
    const customer = await this.findForMutation(id, userId, userRole, scope);
    if (!customer) {
      throw new CustomerNotFoundException();
    }

    // Thông báo (Phase 3): phải chụp TRƯỚC khi xoá (người liên quan + Sales được chia).
    const notifyBefore = await this.captureNotifySnapshot(id);

    await this.customersRepository.softDelete(id);
    // ⚠️ MỚI: `softDelete()` ở trên chỉ tự set `deleted_at` (hành vi mặc
    // định của TypeORM cho DeleteDateColumn) - KHÔNG có cách nào truyền
    // thêm `deletedById` qua `softDelete()`. Ghi riêng ngay sau đó để cột
    // "Người xóa" ở trang Thùng rác (`getTrash()`) có dữ liệu.
    await this.customersRepository.update(id, { deletedById: userId } as any);

    // ⚠️ FIX BUG THẬT (báo lỗi trực tiếp: xoá khách hàng - dù mềm hay cứng -
    // KHÔNG lưu lại khách hàng đó là ai, dòng audit chỉ có `id` số thô, xem
    // trong app phải mở "Chi tiết hành động" mới thấy "Dữ liệu chính không
    // thay đổi" vì `logActionAsync()` trước đây được gọi KHÔNG kèm `oldData`/
    // `newData` gì cả). `hardDelete()` bên dưới đã làm ĐÚNG (chụp snapshot
    // TRƯỚC khi xoá) từ trước - `remove()` (soft delete) lại bị bỏ sót, dùng
    // đúng `customer` đã load kèm relations `salesUser`/`marketingUser`/
    // `department` sẵn có ở `findOne()` phía trên (KHÔNG cần query lại) để
    // đồng nhất với `buildCustomerAuditSnapshot()` chung.
    this.auditService.logActionAsync(
      userId,
      'DELETE_CUSTOMER',
      'customer',
      id,
      this.buildCustomerAuditSnapshot(customer),
      null,
    );

    if (notifyBefore) {
      void this.notifySafely('remove', () =>
        this.notificationsService.emit({
          type: 'customer.deleted',
          actorId: userId,
          entity: { type: 'customer', id },
          entityName: notifyBefore.name,
          recipients: { customer: toRecipientCustomer(notifyBefore) },
          // Bản ghi đã vào thùng rác → FE không điều hướng (PLAN 7.6)
          params: { unavailable: true },
        }),
      );
    }
    return { message: 'Xóa khách hàng thành công' };
  }

  /**
   * Gỡ UTM hàng loạt: đi qua `update(id, { utmId: null })` từng khách nên giữ nguyên scope `customers.edit`,
   * snapshot `campaign` và audit như sửa tay. Khách không còn thuộc `utmId` (danh sách UI đã cũ) bị bỏ qua
   * vào `failed` thay vì gỡ nhầm UTM khác. Lỗi HTTP từng khách chỉ ghi vào `failed`.
   */
  async bulkRemoveUtm(
    utmId: number,
    customerIds: number[],
    user: { id: number; role: string; [k: string]: unknown },
    scope?: string | null,
  ): Promise<{ succeeded: number[]; failed: Array<{ id: number; reason: string }> }> {
    const ids = Array.from(new Set(customerIds));
    const current = await this.customersRepository.find({ where: { id: In(ids) }, select: ['id', 'utmId'] });
    const currentUtm = new Map(current.map((c) => [c.id, c.utmId ?? null]));
    const result: { succeeded: number[]; failed: Array<{ id: number; reason: string }> } = { succeeded: [], failed: [] };
    for (const id of ids) {
      if (!currentUtm.has(id)) {
        result.failed.push({ id, reason: 'Không tìm thấy khách hàng (có thể đã vào Thùng rác)' });
        continue;
      }
      if (currentUtm.get(id) !== utmId) {
        result.failed.push({ id, reason: 'Khách không còn thuộc UTM này' });
        continue;
      }
      try {
        await this.update(id, { utmId: null } as UpdateCustomerDto, user.id, user.role, scope, user as never);
        result.succeeded.push(id);
      } catch (e) {
        if (!(e instanceof HttpException)) throw e;
        result.failed.push({ id, reason: e.message });
      }
    }
    return result;
  }

  async bulkAssign(
    customerIds: number[],
    salesUserIds: number[],
    callerId: number,
    callerRole: string,
    reason?: string,
    scope?: string | null,
  ) {
    // [B1] FIX: DTO không có @ArrayUnique -> `customerIds: [1, 1]` (FE gửi trùng khi chọn cùng dòng ở 2 trang /
    // bấm chọn-tất-cả 2 lần) chèn 2 dòng assignment ACTIVE trùng cặp + đếm "Thành công" gấp đôi; `salesUserIds: [5, 5]`
    // làm số user tìm thấy (1) ≠ số id gửi lên (2) -> 400 "không tồn tại hoặc bị khóa: " với danh sách RỖNG.
    // Khử trùng tại đây (giữ thứ tự: sales ĐẦU TIÊN vẫn là Sales chính) thay vì đổi API thành 400.
    customerIds = Array.from(new Set(customerIds));
    salesUserIds = Array.from(new Set(salesUserIds));

    const userRepo = this.customersRepository.manager.getRepository(User);

    // Validate target users exist and are active
    const targetUsers = await userRepo.find({
      where: salesUserIds.map((id) => ({ id, isActive: true })),
    });

    if (targetUsers.length !== salesUserIds.length) {
      const foundIds = targetUsers.map((u) => u.id);
      const missing = salesUserIds.filter((id) => !foundIds.includes(id));
      throw new BadRequestException(
        `Cảnh báo: Một số Sales User không tồn tại hoặc bị khóa: ${missing.join(', ')}`,
      );
    }

    // Removed department check for bulk assign as visibility is strictly owned
    // Managers and Assistants can assign customers they own to anyone.

    // Thuần theo `scope` PermissionGuard đã tra từ role_permissions - KHÔNG
    // còn fallback cứng theo Role.MANAGER/ASSISTANT. Ngoại lệ duy nhất là
    // Role.ADMIN (đã tính trong isAllScope bên dưới, đồng bộ pattern với
    // các nơi khác giữ Admin làm lối thoát hiểm tường minh).
    const isDepartmentScope = scope === PermissionScope.DEPARTMENT;
    const isAllScope = scope === PermissionScope.ALL || callerRole === Role.ADMIN;

    let callerManagedDepartmentIds: number[] = [];
    if (isDepartmentScope) {
      const departmentManagerRepo = this.customersRepository.manager.getRepository(DepartmentManager);
      callerManagedDepartmentIds = await DepartmentManagerHelper.getManagedDepartmentIds(
        departmentManagerRepo,
        callerId,
      );
    }

    const results = { success: 0, failed: 0, errors: [] as string[] };
    const today = this.getTodayVn();

    // ============================================================
    // ⚠️ TỐI ƯU PERFORMANCE (không đổi logic nghiệp vụ):
    // Code cũ chạy 1 vòng lặp `for (customerId of customerIds)` và bên trong
    // lại có 1 vòng lặp `for (targetUserId of salesUserIds)`, mỗi vòng đều
    // `await` 1 query riêng lẻ (findOne, findOneBy, save...). Với N khách
    // hàng và M sales, tổng cộng có thể lên tới N*M*3 round-trip DB TUẦN TỰ
    // -> chọn vài trăm khách hàng để "Chia Data" có thể mất hàng chục giây
    // hoặc timeout.
    // Cách sửa: gom các bước thành các query hàng loạt (batch), giữ nguyên
    // 100% quy tắc phân quyền, thông điệp lỗi, và cách đếm success/failed
    // như bản gốc.
    // ============================================================

    // Authorization check theo đúng bảng phân quyền (xem
    // CustomerAccessHelper): Admin/Assistant được gán mọi khách hàng;
    // Manager chỉ được gán khách hàng thuộc phòng ban mình quản lý.
    // Employee: GIỮ NGUYÊN quy tắc gốc chặt hơn 1 chút so với phạm vi
    // xem/sửa thông thường - chỉ được khởi tạo gán khi khách hàng CHƯA
    // có ai (customer.salesUserId === null) và chính họ là người tạo,
    // HOẶC khi chính họ đang là sales chính hiện tại (re-delegate lead
    // của mình cho đồng nghiệp) - KHÔNG cho phép "giật" 1 khách hàng đã
    // thuộc về người khác chỉ vì họ là người tạo ra data ban đầu.
    // Trả null = được phép; chuỗi = thông điệp lỗi (giữ nguyên format bản gốc).
    const denyReason = (customer: Customer): string | null => {
      const msg = `Khách hàng ID ${customer.id}: Bạn không có quyền chia khách hàng ID ${customer.id} không thuộc quản lý của bạn.`;
      if (isAllScope) return null;
      if (isDepartmentScope) {
        return customer.departmentId == null ||
          !callerManagedDepartmentIds.includes(customer.departmentId)
          ? msg
          : null;
      }
      const isUnassignedCreator =
        customer.salesUserId === null && customer.createdById === callerId;
      const isPrimarySales = customer.salesUserId === callerId;
      return !isUnassignedCreator && !isPrimarySales ? msg : null;
    };

    // Bước 1: Lấy TẤT CẢ customer liên quan trong 1 query duy nhất
    // (thay vì N query findOne riêng lẻ)
    const customers = await this.customersRepository.find({
      where: { id: In(customerIds), deletedAt: IsNull() },
    });
    const customerMap = new Map(customers.map((c) => [c.id, c]));

    // Bước 2: Duyệt qua từng customerId để check tồn tại + phân quyền
    // (thuần in-memory, không còn query trong vòng lặp này)
    let authorizedCustomers: Customer[] = [];

    for (const customerId of customerIds) {
      const customer = customerMap.get(customerId);

      if (!customer) {
        results.errors.push(`Khách hàng ID ${customerId} không tồn tại`);
        results.failed++;
        continue;
      }

      const deny = denyReason(customer);
      if (deny) {
        results.errors.push(deny);
        results.failed++;
        continue;
      }

      authorizedCustomers.push(customer);
    }

    let operation: { operationId: number; undoExpiresInSeconds: number } | null = null;
    // Các cặp (khách, người) vừa tạo mới - dùng gộp thông báo ở Bước 6.
    const createdPairKeys = new Set<string>();
    if (authorizedCustomers.length > 0) {
      const primaryUserId = salesUserIds[0];

      // [AGENT] OLD CODE (giữ để rollback): Bước 4-5 chạy lẻ ngoài transaction:
      //   if (newAssignments.length > 0) { await this.assignmentRepository.insert(newAssignments); }
      //   if (salesUserIds.length > 0) { ...2 câu createQueryBuilder().update(Customer) đặt Sales chính... }
      // [P7] Bước 4-5 + ghi `bulk_operations` cùng 1 transaction: ảnh chụp luôn khớp thay đổi; lỗi = rollback hết.
      //
      // [B1] FIX RACE (double-click "Chia data" / 2 quản lý chia CÙNG khách cùng lúc): trước đây Bước 3 (đọc lượt
      // gán ACTIVE đang có) và "khách đã có Sales chính chưa" đọc NGOÀI transaction, không khoá -> 2 request song
      // song cùng thấy "chưa có" -> (1) chèn 2 dòng ACTIVE trùng cặp (khách, sales), (2) request sau GHI ĐÈ Sales
      // chính request trước vừa đặt (lost update), (3) khách bị xoá mềm / đổi chủ giữa chừng vẫn bị chia. Giờ khoá
      // các hàng `customers` (SELECT ... FOR UPDATE, theo thứ tự PK) rồi ĐỌC LẠI + kiểm quyền lại trên dữ liệu đã khoá.
      const manager = this.customersRepository.manager;
      const outcome = await manager.transaction(async (em) => {
        const lockedRows = await em.getRepository(Customer).find({
          where: {
            id: In(authorizedCustomers.map((c) => c.id)),
            deletedAt: IsNull(),
          },
          lock: { mode: 'pessimistic_write' },
        });
        const lockedMap = new Map(lockedRows.map((c) => [c.id, c]));
        const finalCustomers: Customer[] = [];
        const lateErrors: string[] = [];
        for (const c of authorizedCustomers) {
          const fresh = lockedMap.get(c.id);
          if (!fresh) {
            lateErrors.push(`Khách hàng ID ${c.id} không tồn tại`);
            continue;
          }
          const deny = denyReason(fresh);
          if (deny) {
            lateErrors.push(deny);
            continue;
          }
          finalCustomers.push(fresh);
        }
        if (finalCustomers.length === 0) {
          return { finalCustomers, lateErrors, operation: null };
        }
        const authorizedIds = finalCustomers.map((c) => c.id);

        // Bước 3: Lấy TẤT CẢ assignment "active" đã tồn tại cho các cặp
        // (customer, sales) liên quan trong 1 query duy nhất (thay vì
        // N*M query findOneBy riêng lẻ) - TRONG transaction, sau khi đã khoá khách.
        const existingAssignments = await em
          .getRepository(CustomerAssignment)
          .find({
            where: {
              customerId: In(authorizedIds),
              assignedToId: In(salesUserIds),
              status: AssignmentStatus.ACTIVE,
            },
          });
        const existingSet = new Set(
          existingAssignments.map((a) => `${a.customerId}-${a.assignedToId}`),
        );

        // Bước 4: Gom toàn bộ assignment mới cần tạo, insert 1 lần (bulk insert)
        // thay vì N*M lệnh save() riêng lẻ. Điều kiện "chỉ tạo nếu chưa tồn
        // tại" giữ nguyên y hệt bản gốc (kiểm tra qua existingSet).
        const newAssignments: Partial<CustomerAssignment>[] = [];
        for (const customer of finalCustomers) {
          for (const targetUserId of salesUserIds) {
            const key = `${customer.id}-${targetUserId}`;
            if (!existingSet.has(key) && !createdPairKeys.has(key)) {
              createdPairKeys.add(key);
              newAssignments.push({
                customerId: customer.id,
                assignedById: callerId,
                assignedToId: targetUserId,
                previousAssigneeId: customer.salesUserId || null,
                status: AssignmentStatus.ACTIVE,
                reason: reason || 'Bulk assign',
              });
            }
          }
        }

        const needPrimary =
          salesUserIds.length > 0
            ? finalCustomers.filter((c) => !c.salesUserId)
            : [];
        const idsNeedAssignedDate = needPrimary
          .filter((c) => !c.assignedDate)
          .map((c) => c.id);
        const idsKeepAssignedDate = needPrimary
          .filter((c) => c.assignedDate)
          .map((c) => c.id);
        const touchedIds = new Set(needPrimary.map((c) => c.id));
        const beforeItems: BulkAssignBeforeItem[] = finalCustomers.map((c) => ({
          id: c.id,
          salesUserId: c.salesUserId ?? null,
          assignedDate: toDateOnly(c.assignedDate),
          updatedById: c.updatedById ?? null,
          touched: touchedIds.has(c.id),
        }));

        // Bước 4: bulk insert các assignment mới.
        if (newAssignments.length > 0) {
          await em.getRepository(CustomerAssignment).insert(newAssignments);
        }

        // Bước 5: set Sales chính nếu khách chưa có; chỉ set assignedDate nếu CHƯA có.
        if (idsNeedAssignedDate.length > 0) {
          await em
            .createQueryBuilder()
            .update(Customer)
            .set({ salesUserId: primaryUserId, assignedDate: today, updatedById: callerId })
            .whereInIds(idsNeedAssignedDate)
            .execute();
        }
        if (idsKeepAssignedDate.length > 0) {
          await em
            .createQueryBuilder()
            .update(Customer)
            .set({ salesUserId: primaryUserId, updatedById: callerId })
            .whereInIds(idsKeepAssignedDate)
            .execute();
        }

        // Dấu vết SAU: id các lượt chia vừa tạo + `updated_at` của khách bị ghi vào hàng `customers`.
        let createdAssignments: Array<{ id: number; customerId: number }> = [];
        if (createdPairKeys.size > 0) {
          const activeNow = await em.getRepository(CustomerAssignment).find({
            where: { customerId: In(authorizedIds), assignedToId: In(salesUserIds), status: AssignmentStatus.ACTIVE },
          });
          createdAssignments = activeNow
            .filter((a) => createdPairKeys.has(`${a.customerId}-${a.assignedToId}`))
            .map((a) => ({ id: a.id, customerId: a.customerId }));
        }
        const stamps = await this.bulkOperations.readCustomerStamps(em, [...touchedIds]);
        const recorded = await this.bulkOperations.record(em, {
          type: BULK_TYPE_CUSTOMER_ASSIGN,
          actorId: callerId,
          payloadBefore: { items: beforeItems },
          payloadAfter: {
            assignments: createdAssignments,
            stamps: [...touchedIds].map((id) => ({ id, ut: stamps.get(id) ?? null })),
          },
          affectedCount: finalCustomers.length,
        });
        return { finalCustomers, lateErrors, operation: recorded };
      });

      operation = outcome.operation;
      authorizedCustomers = outcome.finalCustomers;
      for (const err of outcome.lateErrors) {
        results.errors.push(err);
        results.failed++;
      }
    }

    if (authorizedCustomers.length > 0) {
      // Bước 6: Ghi audit log cho từng customer thành công - vẫn 1 dòng log
      // / customer y hệt bản gốc. Dùng logActionAsync() (fire-and-forget qua
      // waitUntil()) thay vì await Promise.all(...) — response không còn
      // phải chờ ghi xong audit log cho toàn bộ customer trong batch.
      //
      // ⚠️ FIX BUG THẬT (đợt rà soát toàn bộ audit log - báo lỗi trực tiếp:
      // UI hiện "assignedToIds: Trống -> 1 mục" thay vì tên Sales) - trước
      // đây log thẳng `salesUserIds` (mảng ID số thô), generic diff viewer ở
      // FE không biết đọc mảng số thuần nên chỉ đếm số lượng ("N mục"),
      // không hiển thị được TÊN sales nào vừa được gán. `targetUsers` đã
      // được validate/fetch ĐẦY ĐỦ ở đầu hàm - map sẵn 1 lần ra ngoài vòng
      // lặp, tái dùng cho mọi customer trong batch (không query lại).
      const assignedToSnapshot = targetUsers.map((u) => ({ id: u.id, name: u.name }));
      authorizedCustomers.forEach((customer) => {
        this.auditService.logActionAsync(
          callerId,
          'ASSIGN_CUSTOMER',
          'customer',
          customer.id,
          null,
          { assignedTo: assignedToSnapshot },
        );
      });

      // Thông báo (Phase 3): GỘP THEO NGƯỜI NHẬN, ngoài vòng lặp audit ở trên
      // (không 1 thông báo / khách - PLAN 0.6).
      void this.notifySafely('bulkAssign', () => {
        const groups = groupBulkAssignForNotification({
          customers: authorizedCustomers,
          salesUserIds,
          createdPairKeys,
        });
        // Token riêng mỗi lần gọi: 2 lần chia liên tiếp trong cùng ms không
        // bị `dedupe_key` nuốt mất.
        const token = `${Date.now()}-${randomBytes(3).toString('hex')}`;
        groups.forEach((group, index) => {
          const single = group.customers.length === 1;
          this.notificationsService.emit({
            type: 'customer.assigned',
            actorId: callerId,
            entity: { type: 'customer', id: single ? group.customers[0].id : null },
            entityName: single ? group.customers[0].name : '',
            count: group.customers.length,
            recipients: { newUserIds: [group.targetUserId] },
            params: {
              isPrimary: group.isPrimary,
              ...(single ? {} : { entityIds: group.customers.map((c) => c.id) }),
            },
            dedupeSuffix: `${token}-${index}`,
          });
        });
      });

      results.success += authorizedCustomers.length;
    }

    return {
      ...results,
      message: `Đã xử lý xong gán data. Thành công: ${results.success}, Thất bại: ${results.failed}`,
      // P7: có khách được chia -> FE hiện nút Hoàn tác (5 phút).
      operationId: operation?.operationId ?? null,
      undoExpiresInSeconds: operation?.undoExpiresInSeconds ?? null,
    };
  }

  /**
   * Gắn `recentNotes` (tối đa 5 ghi chú gần nhất, mới nhất trước) vào từng
   * customer trong mảng truyền vào - batch 1 query duy nhất cho CẢ MẢNG
   * (không N+1), ĐÚNG NGUYÊN VĂN logic đã dùng ở `findAll()` (xem comment
   * đầy đủ ở đó). Tách thành helper riêng để dùng LẠI cho `getUnassigned()`
   * và `getAssigned()` (trang /chia-data) - trước đây 2 hàm này KHÔNG có
   * cột "Ghi chú gần nhất" như /customers, theo yêu cầu người dùng "Lấy ghi
   * chú từ customer_note... làm y chang page customers".
   */
  private async attachRecentNotes(customers: Customer[]): Promise<void> {
    if (customers.length === 0) return;

    // [PERF 14A-2] Dùng helper chung (trước đây bản trùng với findAll và đã lệch: join User đầy đủ).
    // [AGENT] OLD CODE: leftJoinAndSelect('note.createdByUser') + tải toàn bộ note rồi cắt 5/khách bằng JS.
    const recentNotesByCustomerId = await this.loadRecentNotesMap(customers.map((c) => c.id));
    customers.forEach((customer) => {
      (customer as any).recentNotes = recentNotesByCustomerId.get(customer.id) ?? [];
    });
  }

  /**
   * [PERF 14A-2] Top `MAX_RECENT_NOTES` ghi chú mới nhất / khách, cắt ngay trong SQL (`ROW_NUMBER() OVER
   * PARTITION BY customer_id`) - không tải toàn bộ note (cột TEXT) của cả trang. Yêu cầu MySQL ≥ 8.0 /
   * MariaDB ≥ 10.2 (README: MySQL 8.0+; production 8.4.8). Tie-break `id DESC` để thứ tự ổn định khi
   * cùng giây. Vẫn chốt cứng 5 dòng ở JS phòng khi driver trả dư. Chỉ lấy `users.name` (không User đầy đủ).
   */
  private async loadRecentNotesMap(
    customerIds: number[],
  ): Promise<Map<number, Array<{ id: number; note: string; createdAt: Date; createdByName: string | null }>>> {
    const MAX_RECENT_NOTES = 5;
    const result = new Map<number, Array<{ id: number; note: string; createdAt: Date; createdByName: string | null }>>();
    if (customerIds.length === 0) return result;

    const placeholders = customerIds.map(() => '?').join(',');
    const rows: Array<{ id: number; note: string; createdAt: Date; customerId: number; createdByName: string | null }> =
      await this.notesRepository.query(
        `SELECT n.id AS id, n.note AS note, n.created_at AS createdAt, n.customer_id AS customerId, u.name AS createdByName
         FROM (
           SELECT id, note, created_at, customer_id, created_by,
                  ROW_NUMBER() OVER (PARTITION BY customer_id ORDER BY created_at DESC, id DESC) AS rn
           FROM customer_notes
           WHERE customer_id IN (${placeholders})
         ) n
         LEFT JOIN users u ON u.id = n.created_by
         WHERE n.rn <= ${MAX_RECENT_NOTES}
         ORDER BY n.customer_id ASC, n.rn ASC`,
        customerIds,
      );

    for (const r of rows) {
      const cid = Number(r.customerId);
      const list = result.get(cid) ?? [];
      if (list.length < MAX_RECENT_NOTES) {
        list.push({ id: Number(r.id), note: r.note, createdAt: r.createdAt, createdByName: r.createdByName ?? null });
      }
      result.set(cid, list);
    }
    return result;
  }

  /** Lấy danh sách khách chưa assign (salesUserId IS NULL) */
  async getUnassigned(
    filters: CustomerFiltersDto,
    userId: number,
    userRole: string,
    scope?: string | null,
  ) {
    const { page = 1, limit = 20, search, source, creatorId, status, dateFrom, dateTo, createdAtFrom, createdAtTo } = filters;

    const qb = this.customersRepository
      .createQueryBuilder('customer')
      // [AGENT] OLD CODE (Plan CPU 14A-4): leftJoinAndSelect cả entity User cho salesUser/createdBy/updatedBy
      .leftJoin('customer.salesUser', 'salesUser')
      .addSelect(LIST_USER_COLUMNS('salesUser'))
      .leftJoin('customer.createdBy', 'createdBy')
      .addSelect(LIST_USER_COLUMNS('createdBy'))
      .leftJoin('customer.updatedBy', 'updatedBy')
      .addSelect(LIST_USER_COLUMNS('updatedBy'))
      .where('customer.deletedAt IS NULL');

    // Khách hàng chưa có Primary HOẶC người dùng đang là Primary Sales
    qb.andWhere(
      new Brackets((q) => {
        q.where('customer.salesUserId IS NULL').orWhere(
          'customer.salesUserId = :userId',
          { userId },
        );
      }),
    );

    // Thuần theo `scope` PermissionGuard đã tra từ role_permissions - KHÔNG
    // còn fallback cứng theo Role.ASSISTANT/MANAGER. Ngoại lệ duy nhất là
    // Role.ADMIN.
    if (scope === PermissionScope.ALL || userRole === Role.ADMIN) {
      // Xem toàn bộ pool chưa gán - không lọc gì thêm.
    } else if (scope === PermissionScope.DEPARTMENT) {
      // Chỉ thấy KH chưa Primary trong phạm vi phòng ban mình quản lý,
      // HOẶC KH mà chính mình đang là Primary (không phân biệt phòng ban -
      // họ đã là chủ sở hữu chính thì luôn thấy được, giống mọi role khác).
      // ⚠️ FIX BUG THẬT (rà soát cùng đợt multi-manager): nhánh này vẫn dùng
      // cột đơn CŨ `departments.manager_user_id` trong khi mọi chỗ khác
      // (CustomerAccessHelper.applyViewFilter, getAssigned...) đã chuyển
      // sang bảng nhiều-nhiều `department_managers` từ lâu - khiến Manager
      // được gán qua bảng mới (không phải cột cũ) không thấy được data chưa
      // gán thuộc phòng ban mình quản lý ở tab "Chưa assign".
      qb.andWhere(
        new Brackets((q) => {
          q.where(
            'customer.salesUserId IS NULL AND customer.department_id IN ' +
            '(SELECT dm.department_id FROM department_managers dm WHERE dm.user_id = :userId)',
            { userId },
          ).orWhere('customer.salesUserId = :userId', { userId });
        }),
      );
    } else {
    // own (Employee và role lạ khác không có scope rộng hơn): chỉ thấy KH
    // chưa Primary NẾU họ tạo ra, HOẶC KH họ là Primary.
      qb.andWhere(
        new Brackets((q) => {
          q.where(
            'customer.salesUserId IS NULL AND customer.createdById = :userId',
            { userId },
          ).orWhere('customer.salesUserId = :userId', { userId });
        }),
      );
    }

    // Optional: filter by data owner (creator)
    if (creatorId) {
      qb.andWhere('customer.createdById = :creatorId', { creatorId });
    }

    if (source) {
      qb.andWhere('customer.source = :source', { source });
    }

    if (status) {
      qb.andWhere('customer.status = :status', { status });
    }

    if (dateFrom) {
      qb.andWhere('customer.inputDate >= :dateFrom', { dateFrom });
    }

    if (dateTo) {
      qb.andWhere('customer.inputDate <= :dateTo', { dateTo });
    }

    // ⚠️ MỚI - khoảng ngày RIÊNG cho "Ngày nhập thực tế" (createdAt, có
    // giờ:phút) - độc lập với dateFrom/dateTo ở trên (lọc inputDate).
    if (createdAtFrom) {
      qb.andWhere('customer.createdAt >= :createdAtFrom', { createdAtFrom: vnFilterBoundUtc(createdAtFrom, 'from') });
    }
    if (createdAtTo) {
      qb.andWhere('customer.createdAt < :createdAtToEnd', { createdAtToEnd: vnFilterBoundUtc(createdAtTo, 'toExclusive') });
    }

    if (search) {
      this.applyCustomerSearch(qb, search);
    }

    qb.orderBy('customer.createdAt', 'DESC')
      // [B1] Tie-breaker: import/tạo hàng loạt cho nhiều khách CÙNG created_at -> OFFSET/LIMIT trên thứ tự không
      // xác định làm 1 khách hiện ở 2 trang và khách khác biến mất khi chuyển trang.
      .addOrderBy('customer.id', 'DESC')
      .offset((page - 1) * limit)
      .limit(limit);

    const [customers, total] = await qb.getManyAndCount();

    // "Ghi chú gần nhất" - giống hệt cột ở /customers (yêu cầu người dùng).
    await this.attachRecentNotes(customers);

    return {
      customers,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  /** Danh sách khách hàng ĐÃ assign (tab "Đã assign" ở trang Chia Data) */
  async getAssigned(params: {
    page: number;
    limit: number;
    salesUserId?: number | null;
    sourceUserId?: number | null;
    search?: string;
    status?: string;
    dateFrom?: string;
    dateTo?: string;
    createdAtFrom?: string;
    createdAtTo?: string;
    // ⚠️ MỚI (yêu cầu người dùng - trang /chia-data): "Người phụ trách
    // chính" giờ gộp CẢ Sales lẫn Marketing (customer.salesUserId HOẶC
    // customer.marketingUserId) - khác `salesUserId` ở trên (chỉ khớp cột
    // Sales, giữ lại để không phá tương thích ngược với
    // `assignments.api.ts#getAssignedCustomers` đang gọi endpoint này).
    primaryUserId?: number | null;
    // Lọc theo "Sales ĐƯỢC CHIA" (shared, khác Primary) - dựa trên bảng
    // customer_assignments đang active, LOẠI TRỪ trường hợp user này đang
    // là chính Primary Sales của khách đó (đã hiện riêng ở Tag xanh dương,
    // tránh trùng nghĩa với chính nó).
    sharedUserId?: number | null;
    userId: number;
    userRole: string;
    scope?: string | null;
  }) {
    const {
      page, limit, salesUserId, sourceUserId, search, status,
      dateFrom, dateTo, createdAtFrom, createdAtTo,
      primaryUserId, sharedUserId, userId, userRole, scope,
    } = params;
    const skip = (page - 1) * limit;

    const query = this.customersRepository
      .createQueryBuilder('customer')
      // [AGENT] OLD CODE (Plan CPU 14A-4): leftJoinAndSelect cả entity User cho salesUser/marketingUser/createdBy
      .leftJoin('customer.salesUser', 'salesUser')
      .addSelect(LIST_USER_COLUMNS('salesUser'))
      .leftJoin('customer.marketingUser', 'marketingUser')
      .addSelect(LIST_USER_COLUMNS('marketingUser'))
      .leftJoin('customer.createdBy', 'createdBy')
      .addSelect(LIST_USER_COLUMNS('createdBy'))
      .where('customer.deletedAt IS NULL')
      .andWhere('customer.salesUserId IS NOT NULL'); // Đã assign

    // ⚠️ Trước đây hàm này KHÔNG nhận userId/userRole và KHÔNG áp bất kỳ
    // bộ lọc phân quyền nào - mọi role (kể cả Employee) đều thấy TOÀN BỘ
    // khách hàng đã assign của TẤT CẢ mọi người, bất kể phòng ban/chủ sở
    // hữu. Đây đúng là nguyên nhân bug trong ảnh: 1 Employee đăng nhập
    // nhưng thấy cả data của Sales User khác, Manager, Admin. Thêm dòng
    // dưới để áp đúng CustomerAccessHelper.applyViewFilter() giống mọi
    // endpoint list khách hàng khác (findAll, getStats...).
    //
    // ⚠️ FIX BUG THẬT #2 (rà soát dynamic RBAC): dòng gọi applyViewFilter()
    // ở trên vẫn THIẾU tham số `scope` suốt từ đầu - dù helper đã hỗ trợ
    // sẵn (xem customer-access.helper.ts), không ai truyền vào nên luôn
    // fallback về hardcode role, khiến Admin đổi scope qua trang Phân
    // quyền không có tác dụng thật - CHÍNH XÁC bug trong ảnh chụp màn hình
    // (Employee scope='all' vẫn chỉ thấy 3 khách của mình).
    CustomerAccessHelper.applyViewFilter(query, userId, userRole, scope);

    if (salesUserId) {
      query.andWhere('customer.salesUserId = :salesUserId', { salesUserId });
    }

    // ⚠️ FIX BUG THẬT (báo cáo qua ảnh chụp - filter "Sales Phụ trách chính"
    // và "Sales được chia" chọn CÙNG 1 user -> bảng luôn rỗng): trước đây 2
    // điều kiện primaryUserId và sharedUserId được AND lại (2 khối `andWhere`
    // riêng bên dưới). Nhưng điều kiện sharedUserId đã tự loại trừ chính
    // trường hợp `salesUserId = user đó` (`AND (salesUserId IS NULL OR
    // salesUserId != :sharedUserId)`) - vì 1 khách KHÔNG BAO GIỜ có cùng 1
    // người vừa là Primary vừa là Shared. Nên khi primaryUserId === sharedUserId,
    // AND của 2 khối luôn cho tập rỗng (trừ case hiếm marketingUserId=user
    // nhưng salesUserId khác user - gần như không xảy ra trong data thật).
    // Sửa: khi 2 dropdown trùng cùng 1 user, đổi sang OR - hiển thị khách mà
    // user này là Primary HOẶC đang là Shared (đúng ý người dùng: "xuất hiện
    // cả 2 loại data có nó"). Khi 2 dropdown khác user nhau, giữ nguyên AND
    // như cũ (tìm khách có Primary = A VÀ đồng thời Shared = B).
    if (primaryUserId && sharedUserId && primaryUserId === sharedUserId) {
      query.andWhere(
        '(' +
        '(customer.salesUserId = :bothUserId OR customer.marketingUserId = :bothUserId)' +
        ' OR ' +
        '(customer.id IN (SELECT ca.customer_id FROM customer_assignments ca ' +
        'WHERE ca.status = :activeStatus AND ca.assigned_to_id = :bothUserId))' +
        ')',
        { bothUserId: primaryUserId, activeStatus: 'active' },
      );
    } else {
      if (primaryUserId) {
        query.andWhere(
          '(customer.salesUserId = :primaryUserId OR customer.marketingUserId = :primaryUserId)',
          { primaryUserId },
        );
      }

      if (sharedUserId) {
        query.andWhere(
          'customer.id IN (SELECT ca.customer_id FROM customer_assignments ca ' +
          'WHERE ca.status = :activeStatus AND ca.assigned_to_id = :sharedUserId) ' +
          'AND (customer.salesUserId IS NULL OR customer.salesUserId != :sharedUserId)',
          { activeStatus: 'active', sharedUserId },
        );
      }
    }

    if (sourceUserId) {
      query.andWhere('customer.createdById = :sourceUserId', { sourceUserId });
    }

    if (status) {
      query.andWhere('customer.status = :status', { status });
    }

    if (dateFrom) {
      query.andWhere('customer.inputDate >= :dateFrom', { dateFrom });
    }

    if (dateTo) {
      query.andWhere('customer.inputDate <= :dateTo', { dateTo });
    }

    // ⚠️ MỚI - khoảng ngày RIÊNG cho "Ngày nhập thực tế" (createdAt), độc
    // lập với dateFrom/dateTo (lọc inputDate) - cùng pattern getUnassigned().
    if (createdAtFrom) {
      query.andWhere('customer.createdAt >= :createdAtFrom', { createdAtFrom: vnFilterBoundUtc(createdAtFrom, 'from') });
    }
    if (createdAtTo) {
      query.andWhere('customer.createdAt < :createdAtToEnd', { createdAtToEnd: vnFilterBoundUtc(createdAtTo, 'toExclusive') });
    }

    if (search?.trim()) {
      this.applyCustomerSearch(query, search);
    }

    const [customers, total] = await query
      .orderBy('customer.updatedAt', 'DESC')
      // [B1] Tie-breaker: bulkAssign/bulk-status UPDATE cả lô trong 1 câu -> hàng trăm khách CÙNG updated_at, phân
      // trang OFFSET trên thứ tự không xác định -> trùng/sót khách giữa các trang của tab "Đã assign".
      .addOrderBy('customer.id', 'DESC')
      .offset(skip)
      .limit(limit)
      .getManyAndCount();

    // ⚠️ FIX BUG THẬT (báo qua ảnh chụp 14/09: cột "Sales Phụ trách chính" ở
    // bảng "Đã assign" trang /chia-data không bao giờ hiện Tag "+N" Sales
    // phụ, dù FE (assignedColumns ở chia-data/page.tsx) ĐÃ có sẵn đúng logic
    // render giống hệt /customers - copy từ trước rồi). Nguyên nhân: hàm này
    // chưa từng populate `activeAssignees` như `findAll()`/`findOne()` đã
    // làm (xem 2 chỗ đó) - FE đọc `r.activeAssignees` luôn ra `undefined`
    // nên `sharedSales.length` luôn = 0, Tag cyan "+N" không bao giờ xuất
    // hiện. Bổ sung ĐÚNG 1 query gộp (không N+1) theo cùng pattern.
    if (customers.length > 0) {
      const activeAssignments = await this.assignmentRepository
        .createQueryBuilder('assignment')
        // [AGENT] OLD CODE (Plan CPU 14A-4): leftJoinAndSelect('assignment.assignedTo') + leftJoinAndSelect('assignedTo.position') đầy đủ
        .leftJoin('assignment.assignedTo', 'assignedTo')
        .addSelect(LIST_USER_COLUMNS('assignedTo'))
        .leftJoin('assignedTo.position', 'assignedToPosition')
        .addSelect(['assignedToPosition.id', 'assignedToPosition.name', 'assignedToPosition.color'])
        .where('assignment.status = :status', { status: 'active' })
        .andWhere('assignment.customer_id IN (:...ids)', {
          ids: customers.map((c) => c.id),
        })
        .getMany();

      customers.forEach((customer) => {
        const assignmentsForCustomer = activeAssignments.filter(
          (a) => a.customerId === customer.id,
        );
        (customer as any).activeAssignees = this.mergePrimarySalesIntoAssignees(
          customer,
          assignmentsForCustomer.map((a) => a.assignedTo),
        );
      });
    }

    // "Ghi chú gần nhất" - giống hệt cột ở /customers (yêu cầu người dùng).
    await this.attachRecentNotes(customers);

    return {
      customers,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  /**
   * Đảm bảo Sales phụ trách chính (customer.salesUserId) LUÔN có mặt trong
   * `activeAssignees`, kể cả khi `salesUserId` được set TRỰC TIẾP lúc tạo/
   * sửa khách hàng (không qua `bulkAssign()` nên không có dòng
   * `customer_assignments` active tương ứng - CÙNG gốc bug với
   * `getAssignmentHistory()`, xem chú thích chi tiết ở hàm đó).
   *
   * Không xử lý ở đây thì Tag "Sales chính"/"+N Sales được chia"
   * (`CustomerInfoTab.tsx`) và badge đếm "Chia data (N)"
   * (`CustomerDetailDrawer.tsx`) đều đếm THIẾU 1 người cho các khách hàng
   * loại này - dùng chung 1 hàm để 3 nơi gọi `activeAssignees`
   * (`findAll()`/`findOne()`/`getAssigned()`) luôn đồng bộ, sửa 1 chỗ áp
   * dụng cho cả 3.
   */
  private mergePrimarySalesIntoAssignees(customer: Customer, assignees: User[]): User[] {
    const salesUserId = customer.salesUserId;
    const salesUser = customer.salesUser;
    if (salesUserId == null || !salesUser) return assignees;
    const alreadyIncluded = assignees.some((u) => u?.id === salesUserId);
    return alreadyIncluded ? assignees : [salesUser, ...assignees];
  }

  /**
   * Lịch sử gán data của 1 khách hàng.
   *
   * ⚠️ FIX BUG THẬT (báo qua ảnh chụp 23/09 - tag "Sales chính" trong tab
   * "Chia data" của Drawer): `customer.salesUserId` có 2 đường được set,
   * nhưng chỉ 1 đường tạo dòng `customer_assignments`:
   *   1. Qua `bulkAssign()` ("Gán thêm Sales") -> CÓ insert vào
   *      `customer_assignments` (xem `newAssignments` ở dưới).
   *   2. Set trực tiếp lúc tạo/sửa khách hàng (`create()`/`update()` khi
   *      DTO có `salesUserId`) -> CHỈ ghi `customer.salesUserId`, KHÔNG tạo
   *      dòng lịch sử tương ứng.
   * -> Cùng là khách hàng "đang có Sales phụ trách chính", nhưng tab "Chia
   * data" tuỳ khách mà CÓ hoặc KHÔNG có dòng nào cho Sales đó (đúng hiện
   * tượng trong ảnh: "Trần Văn Hòa" có 1 dòng active vì gán qua Bulk assign,
   * "Hà" có 0 dòng dù đã có Sales phụ trách chính).
   *
   * Fix "bắt buộc" theo đúng yêu cầu (không sửa migration/backfill dữ liệu
   * cũ, xử lý ngay tại thời điểm đọc để áp dụng được cho MỌI khách hàng có
   * sẵn từ trước lẫn về sau):
   *   - Đánh dấu `isPrimary: true` cho dòng active nào có `assignedToId`
   *     trùng `customer.salesUserId` (FE dùng field này để gắn Tag "Sales
   *     chính").
   *   - Nếu KHÔNG có dòng active nào khớp (customer.salesUserId được set
   *     trực tiếp, không qua assignment) -> chèn thêm 1 dòng "ảo"
   *     (`isVirtual: true`, `id` âm, KHÔNG lưu DB) đại diện cho Sales phụ
   *     trách chính, đảm bảo họ LUÔN xuất hiện trong danh sách. FE dựa vào
   *     `isVirtual` để ẩn nút Sửa/Thu hồi (không phải 1 lượt gán thật, không
   *     có id hợp lệ để gọi PATCH `/customers/assignments/:id`).
   */
  async getAssignmentHistory(customerId: number, userId: number, userRole: string, scope?: string | null) {
    // ⚠️ FIX PERMISSIONS.md mục 2.1/4.0b: trước đây KHÔNG check phạm vi -
    // ai cũng xem được lịch sử gán/thu hồi sales của customer bất kỳ.
    await this.assertCustomerAccessible(customerId, userId, userRole, scope);

    const history = await this.assignmentRepository.find({
      where: { customerId },
      relations: [
        'assignedBy',
        'assignedTo',
        'previousAssignee',
        'reclaimedBy',
      ],
      order: { assignedAt: 'DESC' },
    });

    const customer = await this.customersRepository.findOne({
      where: { id: customerId },
      relations: ['salesUser', 'createdBy'],
    });

    const result = history.map((a) => ({
      ...a,
      isPrimary:
        a.status === AssignmentStatus.ACTIVE &&
        customer?.salesUserId != null &&
        a.assignedToId === customer.salesUserId,
    }));

    const hasPrimaryActiveRow = result.some((a) => a.isPrimary);

    if (customer?.salesUserId != null && customer.salesUser && !hasPrimaryActiveRow) {
      result.unshift({
        id: -customer.salesUserId, // âm -> FE nhận biết dòng ảo, không phải assignment thật
        customerId: customer.id,
        assignedById: customer.createdById ?? customer.salesUserId,
        assignedToId: customer.salesUserId,
        previousAssigneeId: null,
        status: AssignmentStatus.ACTIVE,
        reason: 'Sales phụ trách chính (gán trực tiếp, không qua lịch sử Chia data)',
        assignedAt: customer.createdAt,
        reclaimedAt: null,
        reclaimedById: null,
        assignedBy: customer.createdBy ?? customer.salesUser,
        assignedTo: customer.salesUser,
        previousAssignee: null,
        reclaimedBy: null,
        isPrimary: true,
        isVirtual: true,
      } as unknown as CustomerAssignment & { isPrimary: boolean; isVirtual: boolean });
    }

    return result;
  }

  /**
   * Kiểm tra quyền sửa/thu hồi 1 assignment theo đúng bảng phân quyền:
   * - Admin: luôn được (lối thoát hiểm cứng, không phụ thuộc DB - đồng bộ
   *   với `PermissionGuard`/`RolesService.getMyPermissions()`).
   * - scope='all' (Assistant hệ thống, HOẶC bất kỳ role tuỳ chỉnh nào Admin
   *   cấp quyền `customers.assign` phạm vi 'all' qua trang Phân quyền):
   *   luôn được, không giới hạn.
   * - scope='department' (Manager hệ thống hoặc role tuỳ chỉnh tương ứng):
   *   CHỈ được nếu khách hàng của assignment này thuộc phòng ban mình quản
   *   lý.
   * - scope='own' hoặc thiếu/null (Employee hoặc role tuỳ chỉnh tương ứng):
   *   chỉ khi chính họ là người tạo ra assignment đó (assignedById).
   *
   * ⚠️ SỬA BUG (phát hiện khi rà soát dynamic RBAC): bản trước tự so sánh
   * cứng `callerRole === Role.ADMIN || callerRole === Role.ASSISTANT` ngay
   * trong hàm này - dù ĐÃ đủ 2 role hệ thống, vẫn hoàn toàn "mù" trước role
   * TUỲ CHỈNH Admin tự tạo qua trang Phân quyền (dù được cấp
   * `customers.assign` scope='all', role đó vẫn bị coi như Employee ở đây).
   * Đổi sang đọc `permissionScope` mà `PermissionGuard` đã tra cứu sẵn từ
   * `role_permissions` (truyền qua tham số, xem `GetPermissionScope`
   * decorator) - generalize đúng cho MỌI role, không cần sửa gì thêm khi có
   * role mới.
   */
  private async canModifyAssignment(
    assignment: CustomerAssignment,
    callerId: number,
    callerRole: string,
    permissionScope: string | null | undefined,
  ): Promise<boolean> {
    if (callerRole === Role.ADMIN) return true;
    if (permissionScope === PermissionScope.ALL) return true;

    if (permissionScope === PermissionScope.DEPARTMENT) {
      const deptId = assignment.customer?.departmentId;
      if (deptId == null) return false;
      const departmentManagerRepo = this.customersRepository.manager.getRepository(DepartmentManager);
      const managed = await DepartmentManagerHelper.isManagerOfDepartment(
        departmentManagerRepo,
        deptId,
        callerId,
      );
      return managed;
    }

    return assignment.assignedById === callerId;
  }

  /**
   * ⚠️ FIX BUG THẬT (đợt rà soát toàn bộ audit log - cùng lớp bug
   * `positionId`): `updateAssignment()` trước đây log thẳng `{ ...assignment }`
   * (spread raw entity) - vừa lộ FK thô (`assignedToId`/`previousAssigneeId`/
   * `assignedById`/`customerId` dạng số), vừa kéo theo NGUYÊN object quan hệ
   * `customer` đầy đủ (được load ở `relations: ['customer']`) vào snapshot -
   * quá nặng và chắc chắn rơi vào nhánh "Dữ liệu phức hợp" ở FE. `assignedBy`
   * không đưa vào đây (trùng "Người thực hiện" đã hiển thị riêng), `customer`
   * cũng bỏ (đang xem lịch sử của đúng 1 khách hàng, biết trước rồi).
   */
  private buildAssignmentAuditSnapshot(
    assignment: CustomerAssignment,
    overrides?: { assignedTo?: User | null },
  ): Record<string, unknown> {
    const assignedTo =
      overrides && 'assignedTo' in overrides ? overrides.assignedTo : (assignment.assignedTo ?? null);

    return {
      assignedTo: assignedTo ? { id: assignedTo.id, name: assignedTo.name } : null,
      previousAssignee: assignment.previousAssignee
        ? { id: assignment.previousAssignee.id, name: assignment.previousAssignee.name }
        : null,
      status: assignment.status,
      reason: assignment.reason,
    };
  }

  /**
   * Sửa 1 lượt gán data đang ACTIVE: đổi người nhận (assignedToId) và/hoặc
   * lý do (reason) NGAY TRÊN dòng assignment hiện có - không tạo dòng mới,
   * không cần thu hồi trước.
   *
   * Khi đổi người nhận: ghi lại người cũ vào previousAssigneeId (như 1 lượt
   * chuyển giao), và nếu assignment này đang là chủ sở hữu chính của khách
   * hàng (customer.salesUserId), cập nhật luôn customer.salesUserId theo
   * người mới để giữ đồng bộ.
   */
  async updateAssignment(
    assignmentId: number,
    dto: UpdateAssignmentDto,
    callerId: number,
    callerRole: string,
    permissionScope: string | null | undefined,
  ) {
    // ⚠️ FIX BUG THẬT (xem JSDoc `buildAssignmentAuditSnapshot()`): load kèm
    // `assignedTo`/`previousAssignee` để snapshot "trước khi sửa" đọc được
    // tên, không chỉ ID thô.
    const assignment = await this.assignmentRepository.findOne({
      where: { id: assignmentId },
      relations: ['customer', 'assignedTo', 'previousAssignee'],
    });
    if (!assignment) {
      throw new NotFoundException('Không tìm thấy lượt gán data');
    }
    if (assignment.status !== AssignmentStatus.ACTIVE) {
      throw new BadRequestException(
        'Chỉ có thể sửa lượt gán đang ở trạng thái active (chưa bị thu hồi/chuyển giao)',
      );
    }
    if (!(await this.canModifyAssignment(assignment, callerId, callerRole, permissionScope))) {
      throw new UnauthorizedCustomerAccessException(
        'Bạn không có quyền sửa lượt gán data này - chỉ Admin/Manager hoặc chính người đã tạo lượt gán mới được sửa.',
      );
    }

    // [B1] Khách đã vào Thùng rác: relation `customer` bị TypeORM lọc `deleted_at IS NULL` -> null, code cũ ném
    // TypeError ở `customer.salesUserId` khi đổi người -> 500. Trả 404 rõ ràng.
    if (!assignment.customer) {
      throw new CustomerNotFoundException();
    }

    // Thông báo (Phase 3): chỉ báo khi ĐỔI NGƯỜI (đổi lý do thì im lặng).
    // `as` để TS không thu hẹp về `null` (biến được gán bên trong callback transaction).
    let assigneeChange = null as { previousId: number; newId: number } | null;
    let before: Record<string, unknown> = {};

    // [B1] FIX RACE: trước đây đọc - kiểm - ghi KHÔNG transaction/khoá, rồi `save()` CẢ entity đã đọc từ trước.
    // Ví dụ: A bấm "Thu hồi" trong lúc B đang "Đổi người nhận" cùng lượt gán -> save() của B ghi đè `status`
    // RECLAIMED về ACTIVE (hồi sinh lượt gán đã thu hồi) + đặt lại Sales chính; 2 người đổi 2 lượt gán khác nhau
    // sang CÙNG 1 sales cùng lúc -> cả 2 lọt qua bước kiểm trùng -> 2 dòng ACTIVE trùng cặp. Giờ khoá hàng khách
    // (FOR UPDATE, cùng thứ tự khoá với reclaim/bulkAssign) rồi ĐỌC LẠI lượt gán + kiểm trùng trong transaction.
    const manager = this.customersRepository.manager;
    const saved = await manager.transaction(async (em) => {
      await lockCustomerRow(em, assignment.customerId);
      const assignmentRepo = em.getRepository(CustomerAssignment);
      const fresh = await assignmentRepo.findOne({
        where: { id: assignmentId },
        relations: ['customer', 'assignedTo', 'previousAssignee'],
      });
      if (!fresh || fresh.status !== AssignmentStatus.ACTIVE) {
        throw new BadRequestException(
          'Chỉ có thể sửa lượt gán đang ở trạng thái active (chưa bị thu hồi/chuyển giao)',
        );
      }
      if (!fresh.customer) {
        throw new CustomerNotFoundException();
      }

      // ⚠️ Chụp "trước khi sửa" NGAY Ở ĐÂY (trước bất kỳ mutation nào bên dưới)
      // - mirror `CustomersService.update()`/`UsersService.update()`.
      before = this.buildAssignmentAuditSnapshot(fresh);

      if (dto.reason !== undefined) {
        fresh.reason = dto.reason;
      }

      if (
        dto.assignedToId !== undefined &&
        dto.assignedToId !== fresh.assignedToId
      ) {
        const userRepo = this.customersRepository.manager.getRepository(User);
        const newUser = await userRepo.findOneBy({
          id: dto.assignedToId,
          isActive: true,
        });
        if (!newUser) {
          throw new BadRequestException(
            `Nhân viên ID ${dto.assignedToId} không tồn tại hoặc đã bị khóa`,
          );
        }

        // Không cho đổi sang người ĐÃ có 1 lượt gán active KHÁC cho CHÍNH
        // khách hàng này (tránh 2 dòng active trùng cặp customer/assignedTo).
        const duplicate = await assignmentRepo.findOne({
          where: {
            customerId: fresh.customerId,
            assignedToId: dto.assignedToId,
            status: AssignmentStatus.ACTIVE,
          },
        });
        if (duplicate) {
          throw new BadRequestException(
            `Nhân viên ID ${dto.assignedToId} đã có 1 lượt gán active khác cho khách hàng này rồi`,
          );
        }

        const oldAssignedToId = fresh.assignedToId;
        assigneeChange = {
          previousId: oldAssignedToId,
          newId: dto.assignedToId,
        };
        // ⚠️ FIX BUG THẬT (TypeORM Relation Precedence - xem
        // `SKILL_NESTJS_BACKEND.md` mục 13, mirror `CustomersService.update()`
        // đổi department): phải gán CẢ object quan hệ `previousAssignee`
        // (không chỉ `previousAssigneeId` số) bằng chính người đang giữ
        // TRƯỚC lúc đổi (`fresh.assignedTo` hiện tại, trước dòng gán đè
        // `newUser` bên dưới) - nếu không, `buildAssignmentAuditSnapshot()`
        // sau khi save đọc `previousAssignee` cũ/rỗng thay vì người vừa bị
        // thay thế.
        fresh.previousAssignee = fresh.assignedTo ?? null;
        fresh.previousAssigneeId = oldAssignedToId;
        fresh.assignedToId = dto.assignedToId;
        fresh.assignedTo = newUser;

        const customer = fresh.customer;
        if (customer.salesUserId === oldAssignedToId) {
          customer.salesUserId = dto.assignedToId;
          customer.updatedById = callerId;
          await em.getRepository(Customer).save(customer);
        }
      }

      return assignmentRepo.save(fresh);
    });

    this.auditService.logActionAsync(
      callerId,
      'UPDATE_ASSIGNMENT',
      'customer_assignment',
      assignment.id,
      before,
      // `saved.assignedTo` có thể chỉ còn object rút gọn nếu vừa đổi (gán
      // trực tiếp `newUser` ở trên thì vẫn đầy đủ - không cần override thêm,
      // khác `customer.department` ở `CustomersService.update()` vốn bị gán
      // tạm `{ id }`).
      this.buildAssignmentAuditSnapshot(saved),
      undefined,
      undefined,
      { customerId: assignment.customerId },
    );

    if (assigneeChange) {
      const change = assigneeChange;
      void this.notifySafely('updateAssignment', () =>
        this.notificationsService.emit({
          type: 'customer.assignment_changed',
          actorId: callerId,
          entity: { type: 'customer', id: assignment.customerId },
          entityName: saved.customer?.name ?? assignment.customer?.name ?? '',
          // `customer.salesUserId` đã được đồng bộ theo người mới ở trên (nếu là chính) - đọc từ bản ĐÃ khoá/lưu.
          recipients: {
            customer: { salesUserId: saved.customer?.salesUserId ?? null },
            newUserIds: [change.newId],
            previousUserIds: [change.previousId],
          },
        }),
      );
    }

    return saved;
  }

  /**
   * Thu hồi (reclaim) 1 lượt gán data đang ACTIVE - chuyển status sang
   * RECLAIMED, ghi lại reclaimedAt/reclaimedById (giữ nguyên dòng làm lịch
   * sử/audit trail, KHÔNG xoá cứng).
   *
   * Xử lý customer.salesUserId (chủ sở hữu chính) sau khi thu hồi:
   * - Nếu người vừa bị thu hồi KHÔNG phải chủ sở hữu chính hiện tại -> không
   *   đổi gì (khách hàng vẫn có người khác đang là chủ sở hữu chính).
   * - Nếu người vừa bị thu hồi ĐÚNG là chủ sở hữu chính, và khách hàng còn
   *   assignee active khác -> chuyển chủ sở hữu chính sang assignee active
   *   được gán SỚM NHẤT còn lại (để salesUserId luôn phản ánh đúng 1 người
   *   đang thực sự phụ trách, không bị "treo" vào người đã bị thu hồi).
   * - Nếu đây là assignee active DUY NHẤT -> set salesUserId = NULL (khách
   *   hàng quay lại trạng thái "chưa gán").
   */
  async reclaimAssignment(
    assignmentId: number,
    callerId: number,
    callerRole: string,
    permissionScope: string | null | undefined,
  ) {
    const assignment = await this.assignmentRepository.findOne({
      where: { id: assignmentId },
      relations: ['customer'],
    });
    if (!assignment) {
      throw new NotFoundException('Không tìm thấy lượt gán data');
    }
    if (assignment.status !== AssignmentStatus.ACTIVE) {
      throw new BadRequestException(
        'Lượt gán này đã được thu hồi hoặc chuyển giao trước đó rồi',
      );
    }
    if (!(await this.canModifyAssignment(assignment, callerId, callerRole, permissionScope))) {
      throw new UnauthorizedCustomerAccessException(
        'Bạn không có quyền thu hồi lượt gán data này - chỉ Admin/Manager hoặc chính người đã tạo lượt gán mới được thu hồi.',
      );
    }

    // [B1] Khách đã vào Thùng rác: relation `customer` bị TypeORM lọc `deleted_at IS NULL` -> null, code cũ ném
    // TypeError ở `customer.salesUserId` -> 500. Trả 404 rõ ràng (khôi phục khách trước rồi mới thu hồi).
    if (!assignment.customer) {
      throw new CustomerNotFoundException();
    }

    // [B1] FIX RACE: trước đây đọc - kiểm - ghi KHÔNG transaction/khoá. (1) Bấm "Thu hồi" 2 lần -> cả 2 request
    // cùng thấy ACTIVE -> 2 audit + 2 thông báo. (2) Thu hồi ĐỒNG THỜI 2 lượt gán A (chính) và B (phụ) của cùng 1
    // khách: request A tính "còn B active" -> đặt Sales chính = B, request B đọc customer CŨ (chính = A) nên không
    // đụng -> khách kẹt Sales chính = B dù B đã bị thu hồi. Giờ khoá hàng khách (FOR UPDATE) rồi ĐỌC LẠI lượt gán +
    // khách trong cùng transaction; mọi thao tác trên lượt gán của cùng 1 khách chạy tuần tự.
    const manager = this.customersRepository.manager;
    const customer = await manager.transaction(async (em) => {
      await lockCustomerRow(em, assignment.customerId);
      const assignmentRepo = em.getRepository(CustomerAssignment);
      const fresh = await assignmentRepo.findOne({
        where: { id: assignmentId },
        relations: ['customer'],
      });
      if (!fresh || fresh.status !== AssignmentStatus.ACTIVE) {
        throw new BadRequestException(
          'Lượt gán này đã được thu hồi hoặc chuyển giao trước đó rồi',
        );
      }
      if (!fresh.customer) {
        throw new CustomerNotFoundException();
      }

      fresh.status = AssignmentStatus.RECLAIMED;
      fresh.reclaimedAt = new Date();
      fresh.reclaimedById = callerId;
      await assignmentRepo.save(fresh);

      const freshCustomer = fresh.customer;
      if (freshCustomer.salesUserId === fresh.assignedToId) {
        const remainingActive = await assignmentRepo.find({
          where: {
            customerId: fresh.customerId,
            status: AssignmentStatus.ACTIVE,
          },
          // [B1] Tie-breaker theo id: bulkAssign chèn nhiều lượt gán CÙNG `assigned_at` -> thứ tự không xác định.
          order: { assignedAt: 'ASC', id: 'ASC' },
        });
        freshCustomer.salesUserId =
          remainingActive.length > 0 ? remainingActive[0].assignedToId : null;
        freshCustomer.updatedById = callerId;
        await em.getRepository(Customer).save(freshCustomer);
      }
      return freshCustomer;
    });

    this.auditService.logActionAsync(
      callerId,
      'RECLAIM_ASSIGNMENT',
      'customer_assignment',
      assignment.id,
      { status: AssignmentStatus.ACTIVE },
      { status: AssignmentStatus.RECLAIMED },
      undefined,
      undefined,
      { customerId: assignment.customerId },
    );

    void this.notifySafely('reclaimAssignment', () =>
      this.notificationsService.emit({
        type: 'customer.assignment_reclaimed',
        actorId: callerId,
        entity: { type: 'customer', id: assignment.customerId },
        entityName: customer?.name ?? '',
        recipients: { previousUserIds: [assignment.assignedToId] },
      }),
    );

    return { message: 'Đã thu hồi lượt gán data thành công' };
  }

  async getStatsToday(userId: number, userRole: string, scope?: string | null, window?: StatsDateWindow) {
    // [AGENT] OLD CODE (giữ để rollback): kéo cả entity Customer + 3 entity User đầy đủ
    //   .createQueryBuilder('customer')
    //   .leftJoinAndSelect('customer.salesUser', 'salesUser')
    //   .leftJoinAndSelect('customer.createdBy', 'createdBy')
    //   .leftJoinAndSelect('customer.updatedBy', 'updatedBy')
    // NEW: chỉ cột FE đọc (STATS_CUSTOMER_COLUMNS / LIST_USER_COLUMNS) - cùng kết quả hiển thị, ít dữ liệu hơn nhiều.
    const baseQuery = () =>
      this.customersRepository
        .createQueryBuilder('customer')
        .select(STATS_CUSTOMER_COLUMNS('customer'))
        .leftJoin('customer.salesUser', 'salesUser')
        .addSelect(LIST_USER_COLUMNS('salesUser'))
        .leftJoin('customer.createdBy', 'createdBy')
        .addSelect(LIST_USER_COLUMNS('createdBy'))
        .leftJoin('customer.updatedBy', 'updatedBy')
        .addSelect(LIST_USER_COLUMNS('updatedBy'))
        .where('customer.deletedAt IS NULL');

    // STATS-SYNC-01: có kỳ (from/to) -> "Khách mới" = khách có NGÀY NHẬP (inputDate) trong kỳ, ĐÚNG định nghĩa
    // "Nhập mới" của khối Thống kê theo giai đoạn (customers-period-stats.service) nên số thẻ = số dòng Modal.
    // Không có kỳ -> giữ hành vi cũ (tạo hôm nay theo createdAt) cho client cũ.
    let todayQuery = window
      ? baseQuery().andWhere('customer.inputDate BETWEEN :winFrom AND :winTo', { winFrom: window.from, winTo: window.to })
      : baseQuery().andWhere("DATE(CONVERT_TZ(customer.createdAt, '+00:00', '+07:00')) = CURDATE()");

    let historyQuery = window
      ? baseQuery().andWhere('customer.inputDate < :winFrom', { winFrom: window.from })
      : baseQuery().andWhere("DATE(CONVERT_TZ(customer.createdAt, '+00:00', '+07:00')) < CURDATE()");

    CustomerAccessHelper.applyViewFilter(
      todayQuery,
      userId,
      userRole,
      scope,
    );
    CustomerAccessHelper.applyViewFilter(
      historyQuery,
      userId,
      userRole,
      scope,
    );

    // ⚠️ Giới hạn (take) để tránh load toàn bộ bảng vào RAM khi 1 ngày có
    // quá nhiều khách hàng mới (ví dụ sau khi import hàng loạt). Trước đây
    // todayList không có take() nào, sẽ phình to dần theo lượng data nhập vào.
    if (window) {
      const [todayList, todayTotal, historyList] = await Promise.all([
        todayQuery.clone().orderBy('customer.inputDate', 'DESC').addOrderBy('customer.id', 'DESC').limit(STATS_LIST_CAP).getMany(),
        todayQuery.clone().getCount(),
        historyQuery.orderBy('customer.inputDate', 'DESC').addOrderBy('customer.id', 'DESC').limit(50).getMany(),
      ]);
      return { todayList, todayTotal, historyList };
    }

    const [todayList, historyList] = await Promise.all([
      todayQuery.orderBy('customer.createdAt', 'DESC').limit(500).getMany(),
      historyQuery.orderBy('customer.createdAt', 'DESC').limit(50).getMany(),
    ]);

    return { todayList, historyList };
  }

  async getStatsByStatus(userId: number, userRole: string, scope?: string | null, window?: StatsDateWindow) {
    // ⚠️ Trước đây hàm này load TOÀN BỘ customer (mọi status) + join salesUser
    // + createdBy vào RAM rồi mới .filter() bằng JS để tách closed/notClosed.
    // Càng nhiều khách hàng, query này càng chậm tuyến tính vì phải kéo hết
    // dữ liệu về app server dù chỉ cần 2 danh sách.
    // Sửa: lọc status ngay trong SQL (tận dụng idx_status đã có sẵn) + giới
    // hạn số dòng trả về (take) để tránh phình to vô hạn theo thời gian,
    // đồng thời chạy song song 2 query thay vì 1 query lớn rồi tách đôi.
    // [AGENT] OLD CODE (giữ để rollback): .leftJoinAndSelect('customer.salesUser', 'salesUser') + .leftJoinAndSelect('customer.createdBy', 'createdBy')
    // NEW: chỉ cột FE đọc; vẫn KHÔNG join updatedBy (giữ đúng hành vi cũ của endpoint này).
    const baseQuery = () =>
      this.customersRepository
        .createQueryBuilder('customer')
        .select(STATS_CUSTOMER_COLUMNS('customer'))
        .leftJoin('customer.salesUser', 'salesUser')
        .addSelect(LIST_USER_COLUMNS('salesUser'))
        .leftJoin('customer.createdBy', 'createdBy')
        .addSelect(LIST_USER_COLUMNS('createdBy'))
        .where('customer.deletedAt IS NULL');

    const closedQuery = baseQuery().andWhere('customer.status = :status', {
      status: 'closed',
    });
    const notClosedQuery = baseQuery().andWhere('customer.status != :status', {
      status: 'closed',
    });
    // STATS-SYNC-01: có kỳ -> "Đã chốt" = status closed + NGÀY CHỐT trong kỳ (đúng "Đã chốt" của khối theo giai
    // đoạn); "Chưa chốt" = khách NHẬP trong kỳ mà chưa chốt (cùng tập với thẻ Khách mới, trừ phần đã chốt).
    if (window) {
      const params = { winFrom: window.from, winTo: window.to };
      closedQuery.andWhere('customer.closedDate BETWEEN :winFrom AND :winTo', params);
      notClosedQuery.andWhere('customer.inputDate BETWEEN :winFrom AND :winTo', params);
    }

    // FIX BUG THẬT (rà soát dynamic RBAC): thiếu tham số `scope` suốt từ
    // đầu - dù helper đã hỗ trợ từ trước, khiến scope cấu hình động ở trang
    // Phân quyền cho `customers.view` hoàn toàn không có tác dụng ở đây,
    // luôn fallback về hardcode role hệ thống cũ.
    CustomerAccessHelper.applyViewFilter(
      closedQuery,
      userId,
      userRole,
      scope,
    );
    CustomerAccessHelper.applyViewFilter(
      notClosedQuery,
      userId,
      userRole,
      scope,
    );

    const STATS_ROW_CAP = STATS_LIST_CAP;
    const [closed, notClosed] = await Promise.all([
      closedQuery
        .orderBy('customer.createdAt', 'DESC')
        .limit(STATS_ROW_CAP)
        .getMany(),
      notClosedQuery
        .orderBy('customer.createdAt', 'DESC')
        .limit(STATS_ROW_CAP)
        .getMany(),
    ]);

    if (window) {
      const [closedTotal, notClosedTotal] = await Promise.all([closedQuery.getCount(), notClosedQuery.getCount()]);
      return { closed, notClosed, closedTotal, notClosedTotal };
    }
    return { closed, notClosed };
  }

  async getAllDepositsStats(
    userId: number,
    userRole: string,
    startDate?: string,
    endDate?: string,
    sortBy: string = 'depositDate',
    sortOrder: 'ASC' | 'DESC' = 'DESC',
    scope?: string | null,
  ) {
    // [AGENT] OLD CODE (giữ để rollback): leftJoinAndSelect cả entity customer / createdBy / customer.salesUser (x tối đa 1000 dòng)
    //   .leftJoinAndSelect('deposit.customer', 'customer')
    //   .leftJoinAndSelect('deposit.createdBy', 'createdBy')
    //   .leftJoinAndSelect('customer.salesUser', 'salesUser')
    // NEW: chỉ cột FE đọc (StatModals: customer.name, customer.salesUser.name/email, createdBy.name/email).
    const queryBuilder = this.depositsRepository
      .createQueryBuilder('deposit')
      .select(STATS_DEPOSIT_COLUMNS('deposit'))
      // innerJoin (không leftJoin): TypeORM gắn `customer.deleted_at IS NULL` vào điều kiện JOIN nên LEFT JOIN
      // vẫn trả phiếu nạp của khách đã xoá mềm -> tổng ở Modal lệch với thẻ thống kê.
      .innerJoin('deposit.customer', 'customer')
      .addSelect(['customer.id', 'customer.name'])
      .leftJoin('deposit.createdBy', 'createdBy')
      .addSelect(LIST_USER_COLUMNS('createdBy'))
      .leftJoin('customer.salesUser', 'salesUser')
      .addSelect(LIST_USER_COLUMNS('salesUser'))
      .where('customer.deletedAt IS NULL');

    // FIX BUG THẬT (rà soát dynamic RBAC): thiếu tham số `scope`, xem giải
    // thích đầy đủ ở getStatsByStatus() phía trên.
    CustomerAccessHelper.applyViewFilter(
      queryBuilder,
      userId,
      userRole,
      scope,
    );

    // Date range filtering on depositDate
    if (startDate) {
      queryBuilder.andWhere('deposit.depositDate >= :startDate', { startDate });
    }
    if (endDate) {
      queryBuilder.andWhere('deposit.depositDate <= :endDate', { endDate });
    }

    // Dynamic sorting
    const sortField =
      sortBy === 'amount' ? 'deposit.amount' : 'deposit.depositDate';
    queryBuilder.orderBy(sortField, sortOrder);
    // [B1] Tie-breaker id: nhiều phiếu cùng ngày/cùng số tiền + cắt 1000 dòng -> tập trả về không ổn định.
    queryBuilder.addOrderBy('deposit.id', 'DESC');

    // ⚠️ Giới hạn số dòng trả về: trước đây .getMany() không có take(), nên
    // khi bảng deposits lớn dần (không lọc theo ngày), API Dashboard này sẽ
    // load toàn bộ deposits + join customer/createdBy/salesUser vào RAM mỗi
    // lần gọi. Cap lại để tránh phình to vô hạn; nếu cần xem hết, nên lọc
    // theo startDate/endDate thay vì bỏ trống.
    const DEPOSITS_ROW_CAP = 1000;
    return await queryBuilder.limit(DEPOSITS_ROW_CAP).getMany();
  }

  /** Danh sách phiếu RÚT cho Modal "Đã rút" / "Nạp thực" ở /customers - cùng phạm vi xem với getAllDepositsStats(). */
  async getAllWithdrawalsStats(
    userId: number,
    userRole: string,
    startDate?: string,
    endDate?: string,
    scope?: string | null,
  ) {
    const queryBuilder = this.withdrawalsRepository
      .createQueryBuilder('withdrawal')
      .select([
        'withdrawal.id',
        'withdrawal.amount',
        'withdrawal.withdrawalDate',
        'withdrawal.broker',
        'withdrawal.note',
        'withdrawal.createdAt',
      ])
      .innerJoin('withdrawal.customer', 'customer')
      .addSelect(['customer.id', 'customer.name'])
      .leftJoin('withdrawal.createdBy', 'createdBy')
      .addSelect(LIST_USER_COLUMNS('createdBy'))
      .leftJoin('customer.salesUser', 'salesUser')
      .addSelect(LIST_USER_COLUMNS('salesUser'))
      .where('customer.deletedAt IS NULL');

    CustomerAccessHelper.applyViewFilter(queryBuilder, userId, userRole, scope);

    if (startDate) {
      queryBuilder.andWhere('withdrawal.withdrawalDate >= :startDate', { startDate });
    }
    if (endDate) {
      queryBuilder.andWhere('withdrawal.withdrawalDate <= :endDate', { endDate });
    }

    // [B1] Tie-breaker id: cắt 1000 dòng trên thứ tự không xác định (nhiều phiếu cùng ngày) -> mỗi lần tải ra 1 tập khác.
    return await queryBuilder
      .orderBy('withdrawal.withdrawalDate', 'DESC')
      .addOrderBy('withdrawal.id', 'DESC')
      .limit(1000)
      .getMany();
  }

  /**
   * [PERF - badge sidebar] Số khách đang ở Thùng rác - CHỈ `COUNT`, không join
   * 3 bảng + hydrate + (với bản ghi xoá cũ) tra thêm audit_logs/users như
   * `getTrash()` rồi lấy `total`. Cùng điều kiện với `getTrash()` khi không lọc
   * (không áp scope - khớp hành vi hiện tại của getTrash).
   */
  async countTrash(): Promise<number> {
    return this.customersRepository
      .createQueryBuilder('customer')
      .withDeleted()
      .where('customer.deletedAt IS NOT NULL')
      .getCount();
  }

  /**
   * [PERF - badge sidebar] Tổng số khách bị trùng SĐT - ĐÚNG bằng `total` của
   * `getInvalidDataReport(invalidType='duplicate_phone')` khi không có bộ lọc
   * nào (= tổng kích thước mọi nhóm SĐT có >= 2 khách, trong phạm vi xem).
   *
   * Thay cho pipeline cũ (kéo TOÀN BỘ SĐT trùng về Node bằng getRawMany rồi gửi
   * lại `IN (:...dupKeys)` ở 3 query kế tiếp kèm subquery MAX(created_at)): chỉ
   * 1 query tổng hợp, không có mảng tham số phình theo số SĐT trùng.
   */
  async countDuplicatePhoneRecords(
    userId: number,
    userRole: string,
    scope?: string | null,
  ): Promise<number> {
    const inner = this.customersRepository
      .createQueryBuilder('customer')
      .select('COUNT(*)', 'cnt')
      .where('customer.deletedAt IS NULL')
      .andWhere("customer.phone IS NOT NULL AND customer.phone != ''");
    CustomerAccessHelper.applyViewFilter(inner, userId, userRole, scope);
    inner.groupBy('customer.phone').having('COUNT(*) > 1');

    const row = await this.customersRepository.manager
      .createQueryBuilder()
      .select('COALESCE(SUM(t.cnt), 0)', 'total')
      .from(`(${inner.getQuery()})`, 't')
      .setParameters(inner.getParameters())
      .getRawOne<{ total: string | number | null }>();

    return Number(row?.total ?? 0);
  }

  async getTrash(filters: CustomerFiltersDto) {
    const { page = 1, limit = 20, search, source, salesUserId, dateFrom, dateTo, deletedById } = filters;

    const qb = this.customersRepository
      .createQueryBuilder('customer')
      .withDeleted() // ← include soft-deleted rows
      // [AGENT] OLD CODE (Plan CPU 14A-4): leftJoinAndSelect cả entity User cho salesUser/createdBy/deletedBy
      .leftJoin('customer.salesUser', 'salesUser')
      .addSelect(LIST_USER_COLUMNS('salesUser'))
      .leftJoin('customer.createdBy', 'createdBy')
      .addSelect(LIST_USER_COLUMNS('createdBy'))
      .leftJoin('customer.deletedBy', 'deletedBy')
      .addSelect(LIST_USER_COLUMNS('deletedBy'))
      .where('customer.deletedAt IS NOT NULL'); // ← chỉ lấy đã xóa

    if (search?.trim()) {
      this.applyCustomerSearch(qb, search);
    }

    if (source) {
      qb.andWhere('customer.source = :source', { source });
    }

    if (salesUserId) {
      qb.andWhere('customer.salesUserId = :salesUserId', { salesUserId });
    }

    // ⚠️ MỚI (yêu cầu người dùng - filter "Người xóa"): lọc trực tiếp trên
    // cột `deleted_by_id` thật trong DB. Lưu ý: bản ghi CŨ (xóa trước
    // migration `AddDeletedByToCustomers`, cột đang NULL) sẽ KHÔNG khớp
    // filter này cho tới khi được "chữa lành" qua fallback audit log bên
    // dưới ở 1 lần đọc KHÔNG lọc theo deletedById trước đó - đây là đánh
    // đổi chấp nhận được (không thể lọc SQL trên dữ liệu chưa tồn tại
    // trong DB), không phải bug.
    if (deletedById) {
      qb.andWhere('customer.deletedById = :deletedById', { deletedById });
    }

    // ⚠️ Khác `findAll()` (dateFrom/dateTo lọc theo `inputDate`) - ở màn
    // Thùng rác, khoảng ngày có ý nghĩa với người dùng là "xóa trong
    // khoảng nào" nên lọc theo `deletedAt`, không phải ngày nhập khách.
    if (dateFrom) {
      qb.andWhere('customer.deletedAt >= :dateFrom', { dateFrom: vnFilterBoundUtc(dateFrom, 'from') });
    }
    if (dateTo) {
      qb.andWhere('customer.deletedAt < :dateToEnd', { dateToEnd: vnFilterBoundUtc(dateTo, 'toExclusive') });
    }


    const [data, total] = await qb
      .orderBy('customer.deletedAt', 'DESC')
      // [B1] Tie-breaker id: nhiều khách xoá trong cùng 1 giây -> phân trang không ổn định.
      .addOrderBy('customer.id', 'DESC')
      .offset((page - 1) * limit)
      .limit(limit)
      .getManyAndCount();

    // ⚠️ YÊU CẦU NGƯỜI DÙNG: fallback tự động cho "Người xóa" - các bản ghi
    // bị xóa mềm TRƯỚC KHI migration `AddDeletedByToCustomers` chạy có
    // `deletedById = NULL` (cột mới thêm, không tự hồi tố dữ liệu cũ). Dò
    // lại `audit_logs` (đã ghi từ trước ở `remove()`, action='DELETE_CUSTOMER')
    // để suy ra ai đã xóa, thay vì hiện "—" vĩnh viễn.
    const missingIds = data
      .filter((c) => !c.deletedById && !c.deletedBy)
      .map((c) => c.id);

    if (missingIds.length > 0) {
      const actorByEntityId = await this.auditService.findLastActorsForEntities(
        'customer',
        missingIds,
        'DELETE_CUSTOMER',
      );

      if (actorByEntityId.size > 0) {
        const actorIds = Array.from(new Set(actorByEntityId.values()));
        const actorUsers = await this.customersRepository.manager
          .getRepository(User)
          // [AGENT] OLD CODE (Plan CPU 14A-4): .findBy({ id: In(actorIds) }) - cả entity User; giờ cùng shape cột với deletedBy join ở trên
          .find({ where: { id: In(actorIds) }, select: ['id', 'name', 'email', 'role'] });
        const userById = new Map(actorUsers.map((u) => [u.id, u]));

        for (const customer of data) {
          const actorId = actorByEntityId.get(customer.id);
          const actorUser = actorId ? userById.get(actorId) : undefined;
          if (actorUser) {
            // Chỉ gắn vào object trả về cho FE - KHÔNG đợi ghi DB mới trả
            // response (backfill thật sự chạy fire-and-forget bên dưới).
            customer.deletedById = actorUser.id;
            customer.deletedBy = actorUser;
          }
        }

        // Tự "chữa lành" 1 lần cho các bản ghi này để lần sau không cần dò
        // lại audit_logs nữa (chạy nền, không chặn response - nếu lỗi cũng
        // không sao vì lần đọc sau sẽ tự dò lại theo đúng logic trên).
        for (const [entityId, actorId] of actorByEntityId.entries()) {
          this.customersRepository
            .update(entityId, { deletedById: actorId } as any)
            .catch(() => { });
        }
      }
    }

    return { data, total, page, limit, totalPages: Math.ceil(total / limit) };
  }

  async restore(id: number, adminId: number) {
    const customer = await this.customersRepository.findOne({
      where: { id } as any,
      withDeleted: true,
    });

    if (!customer)
      throw new NotFoundException('Không tìm thấy khách hàng trong trash');
    if (!customer.deletedAt)
      throw new BadRequestException('Khách hàng này chưa bị xóa');

    await this.customersRepository.restore(id);
    // ⚠️ MỚI: clear `deletedById` khi khôi phục, cùng pattern với
    // `UsersService.restoreUser()` - tránh hiển thị nhầm "Người xóa" cũ nếu
    // khách hàng này bị xóa mềm lại lần sau mà quên set lại.
    await this.customersRepository.update(id, { deletedById: null } as any);

    this.auditService.logActionAsync(
      adminId,
      'RESTORE_CUSTOMER',
      'customer',
      id,
      null,
      { restored: true },
    );

    return { message: 'Khôi phục khách hàng thành công' };
  }

  async hardDelete(id: number, adminId: number) {
    // ⚠️ FIX BUG THẬT (đợt rà soát toàn bộ audit log - cùng lớp bug
    // `positionId`): trước đây `findOne()` KHÔNG load relations, nên
    // `snapshot = { ...customer }` bên dưới chỉ còn lại `salesUserId`/
    // `marketingUserId`/`departmentId` dạng số thô (object quan hệ vốn dĩ
    // undefined khi không load). Load kèm relations để dùng
    // `buildCustomerAuditSnapshot()` chung, đồng nhất với `create()`/
    // `update()`.
    const customer = await this.customersRepository.findOne({
      where: { id } as any,
      withDeleted: true,
      relations: ['salesUser', 'marketingUser', 'department'],
    });

    if (!customer) throw new NotFoundException('Không tìm thấy khách hàng');
    if (!customer.deletedAt)
      throw new BadRequestException(
        'Chỉ có thể hard delete khách hàng đã soft delete trước',
      );

    const snapshot = this.buildCustomerAuditSnapshot(customer);
    await this.customersRepository.delete(id); // hard delete

    this.auditService.logActionAsync(
      adminId,
      'HARD_DELETE_CUSTOMER',
      'customer',
      id,
      snapshot,
      null,
    );

    return { message: 'Đã xóa vĩnh viễn khách hàng' };
  }

  /**
   * Report: liệt kê các khách hàng có "Ngày nhập data" (inputDate) đang VI
   * PHẠM quy tắc "không được ở tương lai" — tức là data cũ được nhập TRƯỚC
   * khi có validation này (hoặc nhập qua đường khác không qua DTO), nên
   * đang tồn tại inputDate > ngày hiện tại (giờ VN).
   *
   * Tận dụng index sẵn có `@Index(['inputDate'])` trên customer.entity.ts
   * -> so sánh trực tiếp trong SQL (customer.inputDate > CURDATE dạng VN),
   * không load toàn bộ bảng vào RAM rồi filter bằng JS.
   */
  /**
   * ⚠️ MỚI (yêu cầu người dùng: filter + cột "Đã tham gia nhóm" cho trang
   * report, ĐÚNG hành vi/param `joinedGroups` đã có ở `applyCustomerListFilters()`
   * cho /customers - tách ra thành helper riêng để dùng lại được ở CẢ 2 nhánh
   * của `getInvalidDataReport()` (nhánh thường + `getDuplicateContactReport()`),
   * không phải chỉ ở `findAll()` như hiện có. 1 query JOIN duy nhất cho CẢ
   * TRANG (không phải N query/khách hàng), y hệt nguyên tắc đã áp dụng ở
   * `findAll()` (`joinedGroupsRaw`) - copy logic đó ra đây để tái dùng thay vì
   * lặp lại y nguyên 25 dòng ở 2 nơi.
   */
  private async attachJoinedGroups(entities: Customer[]): Promise<void> {
    if (entities.length === 0) return;

    const joinedGroupsRaw = await this.customerGroupMembershipRepository
      .createQueryBuilder('cgm')
      .innerJoin('cgm.group', 'grp')
      .select('cgm.customer_id', 'customerId')
      .addSelect('grp.id', 'groupId')
      .addSelect('grp.name', 'groupName')
      .where('cgm.customer_id IN (:...ids)', {
        ids: entities.map((e) => e.id),
      })
      .andWhere('cgm.joined = true')
      .orderBy('grp.name', 'ASC')
      .getRawMany();

    const joinedGroupsByCustomerId = new Map<number, Array<{ id: number; name: string }>>();
    for (const row of joinedGroupsRaw) {
      const customerId = Number(row.customerId);
      if (!joinedGroupsByCustomerId.has(customerId)) {
        joinedGroupsByCustomerId.set(customerId, []);
      }
      joinedGroupsByCustomerId.get(customerId)!.push({ id: Number(row.groupId), name: row.groupName });
    }

    entities.forEach((customer) => {
      const groups = joinedGroupsByCustomerId.get(customer.id) ?? [];
      (customer as any).joinedGroups = groups;
      (customer as any).joinedGroupsCount = groups.length;
    });
  }

  async getInvalidDataReport(
    userId: number,
    userRole: string,
    // ⚠️ SỬA (yêu cầu người dùng 2026-09-23): mặc định giờ là
    // 'duplicate_phone' (trước đây 'future_date') - đây là loại kiểm tra
    // hữu ích nhất/hay dùng nhất theo phản hồi, muốn nó tự hiện ra ngay khi
    // vào trang thay vì phải tự đổi dropdown mỗi lần.
    invalidType: string = 'duplicate_phone',
    page = 1,
    limit = 20,
    scope?: string | null,
    search?: string,
    status?: string,
    // ⚠️ MỚI (yêu cầu người dùng): thêm filter Người tạo/Sales phụ
    // trách/Marketing phụ trách cho trang report - ĐÚNG tên param
    // (`salesUserId`/`marketingUserId`/`creatorId`) đã dùng ở
    // `applyCustomerListFilters()` cho /customers, để nhất quán toàn hệ
    // thống (creatorId map cột `createdById`, tách riêng marketingUserId vì
    // người nhập data có thể khác Marketing phụ trách).
    salesUserId?: number,
    marketingUserId?: number,
    creatorId?: number,
    // ⚠️ MỚI (yêu cầu người dùng): filter "Đã tham gia nhóm" - ĐÚNG kiểu +
    // hành vi EXISTS/NOT EXISTS đã dùng ở `applyCustomerListFilters()`.
    joinedGroups?: 'joined' | 'not_joined',
    // ⚠️ MỚI: lọc theo CỤ THỂ 1 nhóm liên kết (link_groups.id) - xem
    // `applyJoinedGroupsFilter()` để biết nghĩa khi kết hợp với `joinedGroups`.
    groupId?: number,
    // ⚠️ MỚI (yêu cầu người dùng): 2 khoảng ngày lọc RIÊNG, ĐÚNG tên/hành vi
    // đã dùng ở getUnassigned()/getAssigned() (/chia-data) - `dateFrom`/
    // `dateTo` lọc "Ngày nhập" (inputDate), `createdAtFrom`/`createdAtTo`
    // lọc "Ngày nhập thực tế" (createdAt, có giờ:phút).
    dateFrom?: string,
    dateTo?: string,
    createdAtFrom?: string,
    createdAtTo?: string,
  ) {
    const todayStr = todayVnStr();

    // ⚠️ MỚI (2026-09-23): 'duplicate_phone'/'duplicate_email' — cảnh báo
    // khách hàng bị trùng SĐT hoặc Email (KHÔNG tính trùng Tên, theo đúng
    // yêu cầu người dùng). Tách thành nhánh riêng, return sớm, vì cần 2
    // bước query (bước 1: tìm ra các GIÁ TRỊ phone/email nào đang bị trùng
    // ≥2 khách; bước 2: lấy danh sách khách hàng thuộc các giá trị đó) —
    // không dùng chung được khung `qb` 1 bước của các loại lỗi khác bên
    // dưới. Permission `customers.invalid_report` vốn đã seed sẵn mô tả
    // "Xem danh sách khách hàng bị trùng lặp/lỗi" từ migration
    // UpdateCustomerPermissionDescriptions — tính năng này giờ mới thật sự
    // lấp đúng phần "trùng lặp" đó, không cần permission mới.
    if (invalidType === 'duplicate_phone' || invalidType === 'duplicate_email') {
      return this.getDuplicateContactReport(
        userId,
        userRole,
        invalidType === 'duplicate_email',
        page,
        limit,
        scope,
        search,
        status,
        salesUserId,
        marketingUserId,
        creatorId,
        joinedGroups,
        groupId,
        dateFrom,
        dateTo,
        createdAtFrom,
        createdAtTo,
      );
    }

    const qb = this.customersRepository
      .createQueryBuilder('customer')
      // [AGENT] OLD CODE (Plan CPU 14A-4): leftJoinAndSelect cả entity User cho salesUser/marketingUser/createdBy
      .leftJoin('customer.salesUser', 'salesUser')
      .addSelect(LIST_USER_COLUMNS('salesUser'))
      .leftJoin('customer.marketingUser', 'marketingUser')
      .addSelect(LIST_USER_COLUMNS('marketingUser'))
      .leftJoin('customer.createdBy', 'createdBy')
      .addSelect(LIST_USER_COLUMNS('createdBy'))
      .where('customer.deletedAt IS NULL');

    if (invalidType === 'future_date') {
      qb.andWhere('customer.inputDate > :todayStr', { todayStr });
    } else if (invalidType === 'missing_phone') {
      qb.andWhere('(customer.phone IS NULL OR customer.phone = \'\')');
    } else if (invalidType === 'missing_email') {
      qb.andWhere('(customer.email IS NULL OR customer.email = \'\')');
    } else {
      qb.andWhere('customer.inputDate > :todayStr', { todayStr });
    }

    // ⚠️ MỚI (yêu cầu người dùng): thêm Search + Filter trạng thái cho
    // trang report - trước đây chỉ có dropdown "Loại kiểm tra", không lọc
    // thêm được gì trong 1 loại lỗi đang xem. Dùng lại đúng
    // `applyCustomerSearch()` (FULLTEXT name/email/campaign + prefix phone)
    // đã có sẵn cho /customers, không viết search riêng dễ lệch hành vi.
    if (search) {
      this.applyCustomerSearch(qb, search);
    }
    if (status) {
      qb.andWhere('customer.status = :status', { status });
    }
    if (salesUserId) {
      qb.andWhere('customer.salesUserId = :salesUserId', { salesUserId });
    }
    if (marketingUserId) {
      qb.andWhere('customer.marketingUserId = :marketingUserId', { marketingUserId });
    }
    if (creatorId) {
      qb.andWhere('customer.createdById = :creatorId', { creatorId });
    }
    // ⚠️ MỚI (yêu cầu người dùng): 2 khoảng ngày lọc RIÊNG - ĐÚNG pattern
    // getUnassigned()/getAssigned() (/chia-data): `dateFrom`/`dateTo` lọc
    // "Ngày nhập" (inputDate), `createdAtFrom`/`createdAtTo` lọc "Ngày nhập
    // thực tế" (createdAt, có giờ:phút - cộng thêm 1 ngày cho mốc `To` để
    // bao trọn hết giờ trong ngày cuối, vì createdAt luôn có giờ:phút khác 0h).
    if (dateFrom) {
      qb.andWhere('customer.inputDate >= :dateFrom', { dateFrom });
    }
    if (dateTo) {
      qb.andWhere('customer.inputDate <= :dateTo', { dateTo });
    }
    if (createdAtFrom) {
      qb.andWhere('customer.createdAt >= :createdAtFrom', { createdAtFrom: vnFilterBoundUtc(createdAtFrom, 'from') });
    }
    if (createdAtTo) {
      qb.andWhere('customer.createdAt < :createdAtToEnd', { createdAtToEnd: vnFilterBoundUtc(createdAtTo, 'toExclusive') });
    }
    // "Đã tham gia nhóm" - EXISTS/NOT EXISTS y hệt `applyCustomerListFilters()`
    // (không JOIN thẳng để tránh nhân dòng do 1 customer join nhiều nhóm).
    this.applyJoinedGroupsFilter(qb, joinedGroups, groupId);

    // FIX BUG THẬT (rà soát dynamic RBAC): thiếu tham số `scope`, xem giải
    // thích đầy đủ ở getStatsByStatus() phía trên.
    CustomerAccessHelper.applyViewFilter(qb, userId, userRole, scope);

    // ⚠️ SỬA (yêu cầu người dùng): mặc định sort theo "Ngày nhập thực tế"
    // (createdAt) MỚI NHẤT trước - trước đây sort theo `inputDate` (ngày
    // người nhập tự chọn, dễ bị nhập tay sai/không phản ánh đúng thời điểm
    // bản ghi thực sự được tạo trong hệ thống).
    const [data, total] = await qb
      .orderBy('customer.createdAt', 'DESC')
      // [B1] Tie-breaker id (cùng lý do getUnassigned): phân trang ổn định khi nhiều khách cùng created_at.
      .addOrderBy('customer.id', 'DESC')
      .offset((page - 1) * limit)
      .limit(limit)
      .getManyAndCount();

    // "Đã tham gia nhóm" cho cột hiển thị - 1 query JOIN duy nhất cho cả
    // trang (xem `attachJoinedGroups()`), KHÔNG N+1.
    await this.attachJoinedGroups(data);

    return {
      data,
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
      checkedAgainst: todayStr,
      invalidType,
    };
  }

  /**
   * Report con của getInvalidDataReport(): khách hàng bị trùng SĐT hoặc
   * Email (không tính Tên). Chạy 2 bước, CẢ 2 đều áp `applyViewFilter` —
   * thiếu ở bước 1 sẽ khiến 1 user phạm vi hẹp (vd scope='own') thấy cờ
   * "trùng" dựa trên khách hàng của người khác mà họ không có quyền xem;
   * thiếu ở bước 2 thì lộ thẳng data ngoài phạm vi trong danh sách trả về.
   *
   * Bước 1: GROUP BY giá trị đã chuẩn hoá (SĐT dùng nguyên văn — cột này
   * vốn đã UNIQUE ở DB nên nếu có ≥2 dòng trùng nghĩa là dữ liệu cũ trước
   * khi có ràng buộc, hoặc bypass qua đường khác ngoài create()/update();
   * Email dùng LOWER(TRIM(...)) vì "A@gmail.com" và "a@gmail.com" nên tính
   * là cùng 1 địa chỉ) HAVING COUNT(*) > 1 → danh sách giá trị đang trùng.
   * Bước 2: lấy toàn bộ khách hàng có giá trị nằm trong danh sách đó, sắp
   * theo đúng giá trị trùng để các dòng cùng 1 nhóm luôn đứng cạnh nhau
   * (FE tô màu xen kẽ theo nhóm dựa vào field `duplicateGroupKey` trả kèm
   * mỗi dòng — xem CustomerDuplicateReportPage.tsx).
   */
  private async getDuplicateContactReport(
    userId: number,
    userRole: string,
    isEmail: boolean,
    page: number,
    limit: number,
    scope?: string | null,
    search?: string,
    status?: string,
    salesUserId?: number,
    marketingUserId?: number,
    creatorId?: number,
    joinedGroups?: 'joined' | 'not_joined',
    groupId?: number,
    // ⚠️ MỚI (yêu cầu người dùng): ĐÚNG 4 tham số khoảng ngày như
    // `getInvalidDataReport()` phía trên - `dateFrom`/`dateTo` lọc "Ngày
    // nhập" (inputDate), `createdAtFrom`/`createdAtTo` lọc "Ngày nhập thực
    // tế" (createdAt). Áp dụng theo cơ chế "khớp CỤM" (xem
    // `applyNarrowFilters`/`matchQb` bên dưới) - chỉ cần ÍT NHẤT 1 khách
    // trong cụm trùng khớp là hiện ĐỦ cả cụm, không đòi TOÀN BỘ cụm phải khớp.
    dateFrom?: string,
    dateTo?: string,
    createdAtFrom?: string,
    createdAtTo?: string,
  ) {
    const groupExpr = isEmail ? 'LOWER(TRIM(customer.email))' : 'customer.phone';
    const nonEmptyCondition = isEmail
      ? "customer.email IS NOT NULL AND TRIM(customer.email) != ''"
      : "customer.phone IS NOT NULL AND customer.phone != ''";

    // ⚠️ FIX BUG THẬT (yêu cầu người dùng 2026-09-24: "đang bắt buộc toàn
    // cụm phải trùng tên User nó mới hiện, chỉnh lại điều kiện chỉ cần
    // trong cụm trùng 1 tên User thì Select"): bản trước áp Search/Trạng
    // thái/Sales/Marketing/Người tạo/2 khoảng ngày (dateFrom-dateTo lọc
    // inputDate, createdAtFrom-createdAtTo lọc createdAt) TRỰC TIẾP lên
    // TỪNG DÒNG ở cả 4 truy vấn con (dupKeys/count/ids/peers) - y hệt lỗi
    // cũ đã từng gặp với filter nhóm (xem comment `groupCond` trước đây):
    // nếu 1 cụm trùng SĐT có 2 khách (Sales A và Sales B) mà lọc
    // `salesUserId = A`, khách của Sales B bị loại khỏi CHÍNH bước đếm
    // COUNT(*) > 1 -> cụm chỉ còn 1 dòng -> không còn được coi là "trùng"
    // -> biến mất khỏi báo cáo dù ĐÚNG RA vẫn là 1 cặp trùng cần cảnh báo.
    //
    // Nghĩa ĐÚNG (áp dụng thống nhất cho MỌI filter loại này, không riêng
    // gì filter nhóm): cụm trùng nào có ÍT NHẤT 1 khách thoả TẤT CẢ điều
    // kiện lọc đang bật thì cụm đó vào kết quả và hiện ĐỦ MỌI khách trong
    // cụm (kể cả khách không khớp điều kiện) - để người rà soát luôn thấy
    // trọn vẹn cả cặp/nhóm đang trùng, không bị cắt xén.
    //
    // Cách làm: TÁCH riêng "tìm khách nào khớp filter" (`applyNarrowFilters`,
    // dùng lại ĐÚNG `applyCustomerSearch()` nên không phải viết lại logic
    // search FULLTEXT phức tạp bằng raw SQL) ra khỏi bước xác định
    // dupKeys - dupKeys giờ tính từ TOÀN BỘ khách (chỉ áp `scope`/quyền xem,
    // KHÔNG áp filter) rồi mới LỌC LẠI danh sách dupKeys đó bằng 1 query
    // phụ (`matchQb`) kiểm tra "trong dupKeys này, giá trị nào có ít nhất 1
    // khách khớp filter" - xem ngay bên dưới.
    const applyNarrowFilters = (q: ReturnType<Repository<Customer>['createQueryBuilder']>) => {
      if (search) this.applyCustomerSearch(q, search);
      if (status) q.andWhere('customer.status = :status', { status });
      if (salesUserId) q.andWhere('customer.salesUserId = :salesUserId', { salesUserId });
      if (marketingUserId) {
        q.andWhere('customer.marketingUserId = :marketingUserId', { marketingUserId });
      }
      if (creatorId) q.andWhere('customer.createdById = :creatorId', { creatorId });
      if (dateFrom) q.andWhere('customer.inputDate >= :dateFrom', { dateFrom });
      if (dateTo) q.andWhere('customer.inputDate <= :dateTo', { dateTo });
      if (createdAtFrom) q.andWhere('customer.createdAt >= :createdAtFrom', { createdAtFrom: vnFilterBoundUtc(createdAtFrom, 'from') });
      if (createdAtTo) {
        q.andWhere('customer.createdAt < :createdAtToEnd', { createdAtToEnd: vnFilterBoundUtc(createdAtTo, 'toExclusive') });
      }
    };
    const hasNarrowFilters = !!(
      search || status || salesUserId || marketingUserId || creatorId ||
      dateFrom || dateTo || createdAtFrom || createdAtTo
    );
    // "Đã tham gia nhóm"/"Nhóm cụ thể" - ĐÚNG cơ chế "khớp CỤM" y hệt trên,
    // giờ dùng CHUNG 1 bước lọc lại dupKeys với các filter khác (xem
    // `matchQb` bên dưới) thay vì HAVING SUM riêng như bản trước.
    const groupCond = this.buildJoinedGroupsCondition(joinedGroups, groupId);

    // Bước 1: xác định giá trị (SĐT/Email) nào đang bị TRÙNG THẬT - chỉ áp
    // `scope` (quyền xem), KHÔNG áp bất kỳ filter nào khác, để KHÔNG làm vỡ
    // cụm trùng (1 khách bị filter loại vẫn phải được TÍNH vào COUNT(*)).
    const dupKeysQb = this.customersRepository
      .createQueryBuilder('customer')
      .select(groupExpr, 'dupKey')
      .where('customer.deletedAt IS NULL')
      .andWhere(nonEmptyCondition);

    CustomerAccessHelper.applyViewFilter(dupKeysQb, userId, userRole, scope);
    dupKeysQb.groupBy(groupExpr).having('COUNT(*) > 1');
    const dupRows = await dupKeysQb.getRawMany<{ dupKey: string }>();

    let dupKeys = dupRows.map((r) => r.dupKey).filter((k): k is string => !!k);

    const invalidType = isEmail ? 'duplicate_email' : 'duplicate_phone';

    if (dupKeys.length === 0) {
      return {
        data: [],
        total: 0,
        page,
        limit,
        totalPages: 0,
        checkedAgainst: todayVnStr(),
        invalidType,
        duplicateGroupCount: 0,
      };
    }

    // Bước 1b: trong các giá trị ĐANG TRÙNG ở bước 1, chỉ giữ lại giá trị
    // nào có ÍT NHẤT 1 khách (trong phạm vi `scope`) khớp TẤT CẢ filter
    // đang bật (Search/Trạng thái/Sales/Marketing/Người tạo/2 khoảng ngày/
    // Đã tham gia nhóm) - bỏ qua bước này hoàn toàn nếu không filter nào
    // đang bật (tránh 1 query phụ không cần thiết).
    if (hasNarrowFilters || groupCond) {
      const matchQb = this.customersRepository
        .createQueryBuilder('customer')
        .select(groupExpr, 'dupKey')
        .where('customer.deletedAt IS NULL')
        .andWhere(`${groupExpr} IN (:...dupKeys)`, { dupKeys });
      CustomerAccessHelper.applyViewFilter(matchQb, userId, userRole, scope);
      applyNarrowFilters(matchQb);
      if (groupCond) matchQb.andWhere(groupCond.sql, groupCond.params);
      matchQb.groupBy(groupExpr);
      const matchRows = await matchQb.getRawMany<{ dupKey: string }>();
      const matchSet = new Set(matchRows.map((r) => r.dupKey).filter((k): k is string => !!k));
      dupKeys = dupKeys.filter((k) => matchSet.has(k));
    }

    if (dupKeys.length === 0) {
      return {
        data: [],
        total: 0,
        page,
        limit,
        totalPages: 0,
        checkedAgainst: todayVnStr(),
        invalidType,
        duplicateGroupCount: 0,
      };
    }

    // ⚠️ FIX BUG THẬT (500 "Duplicate column name 'dup_key'" khi bấm "Trùng
    // SĐT"): bản trước dùng 1 QueryBuilder VỪA có leftJoinAndSelect
    // (salesUser/createdBy) VỪA có addSelect(groupExpr,'dup_key') + orderBy
    // theo alias đó + skip()/take() cùng lúc. TypeORM (0.3.28), khi query có
    // JOIN + skip/take, tự bọc thêm 1 subquery "phân trang theo khoá chính"
    // bên trong để tránh nhân dòng do JOIN - subquery này tự ĐEM THEO cột
    // đang orderBy() vào SELECT của chính nó. Vì cột orderBy ở đây là alias
    // tính toán (`dup_key`) do addSelect() thủ công khai riêng, TypeORM add
    // nó vào subquery ĐÚP LẦN (1 lần tự động do orderBy, 1 lần theo
    // addSelect đã khai) → MySQL báo "Duplicate column name 'dup_key'".
    // Đây là hạn chế thật của TypeORM khi kết hợp JOIN + skip/take + orderBy
    // bằng alias KHÔNG PHẢI cột thật, không phải lỗi cú pháp SQL của mình.
    //
    // SỬA (đúng pattern `findAll()`/`countQueryBuilder` phía trên - tách
    // câu COUNT khỏi câu JOIN): tách hẳn phân trang ra khỏi bước JOIN.
    //   Bước A - `idsQb`: query THUẦN alias `customer`, KHÔNG join gì cả -
    //     để lấy ĐÚNG id của trang đang cần, sắp theo nhóm liền kề. Không có
    //     JOIN nên TypeORM không bọc thêm subquery nào - skip/take +
    //     orderBy(dup_key) chạy an toàn.
    //   Bước B - `countQb`: đếm tổng số dòng, cũng KHÔNG join, KHÔNG
    //     addSelect/orderBy gì thêm - nhẹ và an toàn tuyệt đối.
    //   Bước C - `peersQb`: lấy (id, tên) của TOÀN BỘ khách thuộc các nhóm
    //     đang trùng (không phân trang) - dùng để trả kèm mỗi dòng ở bước D
    //     danh sách "Trùng với ai" (`duplicatePeers`), vì 1 nhóm trùng có
    //     thể bị cắt giữa 2 trang, nếu chỉ dựa vào dữ liệu của riêng trang
    //     hiện tại sẽ thiếu peer nằm ở trang khác.
    //   Bước D - lấy dữ liệu đầy đủ (kèm salesUser/createdBy) cho ĐÚNG các
    //     id ở bước A bằng IN(...) (không skip/take), rồi sắp lại theo ĐÚNG
    //     thứ tự id đã tính ở bước A (IN() không tự đảm bảo thứ tự trả về).
    const countQb = this.customersRepository
      .createQueryBuilder('customer')
      .where('customer.deletedAt IS NULL')
      .andWhere(`${groupExpr} IN (:...dupKeys)`, { dupKeys });
    CustomerAccessHelper.applyViewFilter(countQb, userId, userRole, scope);
    const total = await countQb.getCount();

    // ⚠️ MỚI (yêu cầu người dùng: "mặc định sort theo Ngày nhập thực tế,
    // mới nhất lên trên") - trước đây sort `dup_key ASC` (theo thứ tự
    // alphabet của SĐT/Email) rồi `createdAt ASC` trong từng cụm. Vẫn PHẢI
    // giữ các dòng cùng cụm trùng đứng LIỀN NHAU (yêu cầu cũ, phục vụ
    // rowSpan/tô nhóm ở FE) - nên KHÔNG thể order thẳng theo
    // `customer.createdAt` của từng dòng (sẽ xé lẻ cụm nếu 2 khách trong 1
    // cụm có ngày tạo khác xa nhau). Giải pháp: tính "ngày tạo MỚI NHẤT của
    // cả cụm" (`group_max_created_at`, subquery tương quan theo đúng SĐT/
    // Email đã chuẩn hoá) làm tiêu chí sort CHÍNH - mọi dòng cùng 1 cụm luôn
    // có cùng giá trị này nên tự động đứng liền nhau, đồng thời cụm có
    // khách MỚI NHẤT sẽ lên đầu bảng. `dup_key ASC` giữ làm tie-break phòng
    // trường hợp 2 cụm khác nhau trùng giờ:phút y hệt (hiếm nhưng vẫn phải
    // đảm bảo không xé cụm). `customer.createdAt DESC` sort thứ tự các dòng
    // BÊN TRONG cùng 1 cụm (mới nhất lên trước).
    const groupMaxCreatedAtExpr = isEmail
      ? `(SELECT MAX(c2.created_at) FROM customers c2 WHERE LOWER(TRIM(c2.email)) = ${groupExpr} AND c2.deleted_at IS NULL)`
      : `(SELECT MAX(c2.created_at) FROM customers c2 WHERE c2.phone = ${groupExpr} AND c2.deleted_at IS NULL)`;

    const idsQb = this.customersRepository
      .createQueryBuilder('customer')
      .select('customer.id', 'id')
      .addSelect(groupExpr, 'dup_key')
      .addSelect(groupMaxCreatedAtExpr, 'group_max_created_at')
      .where('customer.deletedAt IS NULL')
      .andWhere(`${groupExpr} IN (:...dupKeys)`, { dupKeys });
    CustomerAccessHelper.applyViewFilter(idsQb, userId, userRole, scope);

    const idRows = await idsQb
      .orderBy('group_max_created_at', 'DESC')
      .addOrderBy('dup_key', 'ASC')
      .addOrderBy('customer.createdAt', 'DESC')
      .skip((page - 1) * limit)
      .take(limit)
      .getRawMany<{ id: number; dup_key: string }>();

    const orderedIds = idRows.map((r) => Number(r.id));

    const duplicateGroupCount = dupKeys.length;

    if (orderedIds.length === 0) {
      return {
        data: [],
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit),
        checkedAgainst: todayVnStr(),
        invalidType,
        duplicateGroupCount,
      };
    }

    // Bước C: toàn bộ (id, tên) của các khách thuộc các nhóm đang trùng
    // (KHÔNG skip/take) - dựng map `dupKey -> [{id, name}]` để gắn
    // `duplicatePeers` (loại trừ chính mình) cho mỗi dòng ở bước D. Đáp ứng
    // yêu cầu "hiển thị rõ 1 cột trùng với ai" + "cho direct ra customer
    // luôn" (FE dùng `id` để điều hướng `/customers?id=`).
    const peersQb = this.customersRepository
      .createQueryBuilder('customer')
      .select('customer.id', 'id')
      .addSelect('customer.name', 'name')
      .addSelect(groupExpr, 'dup_key')
      .where('customer.deletedAt IS NULL')
      .andWhere(`${groupExpr} IN (:...dupKeys)`, { dupKeys });
    CustomerAccessHelper.applyViewFilter(peersQb, userId, userRole, scope);
    const peerRows = await peersQb.getRawMany<{ id: number; name: string; dup_key: string }>();

    const peersByKey = new Map<string, Array<{ id: number; name: string }>>();
    for (const r of peerRows) {
      const arr = peersByKey.get(r.dup_key) || [];
      arr.push({ id: Number(r.id), name: r.name });
      peersByKey.set(r.dup_key, arr);
    }

    // Bước D
    const rawData = await this.customersRepository
      .createQueryBuilder('customer')
      // [AGENT] OLD CODE (Plan CPU 14A-4): leftJoinAndSelect cả entity User cho salesUser/marketingUser/createdBy
      .leftJoin('customer.salesUser', 'salesUser')
      .addSelect(LIST_USER_COLUMNS('salesUser'))
      .leftJoin('customer.marketingUser', 'marketingUser')
      .addSelect(LIST_USER_COLUMNS('marketingUser'))
      .leftJoin('customer.createdBy', 'createdBy')
      .addSelect(LIST_USER_COLUMNS('createdBy'))
      .where('customer.id IN (:...orderedIds)', { orderedIds })
      .getMany();

    // "Đã tham gia nhóm" cho cột hiển thị - xem `attachJoinedGroups()`.
    await this.attachJoinedGroups(rawData);

    const byId = new Map(rawData.map((c) => [c.id, c]));

    // Gắn thêm `duplicateGroupKey` (giá trị SĐT/Email đã chuẩn hoá) và
    // `duplicatePeers` (những khách khác đang trùng cùng giá trị này, trừ
    // chính nó) vào mỗi dòng - FE dùng để tô nhóm liền kề + hiện cột "Trùng
    // với" có link đi thẳng tới khách hàng đó.
    const data = orderedIds
      .map((id) => byId.get(id))
      .filter((c): c is Customer => !!c)
      .map((c) => {
        const key = isEmail ? (c.email ?? '').trim().toLowerCase() : (c.phone ?? '');
        const peers = (peersByKey.get(key) || []).filter((p) => p.id !== c.id);
        return { ...c, duplicateGroupKey: key, duplicatePeers: peers };
      });

    return {
      data,
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
      checkedAgainst: todayVnStr(),
      invalidType,
      duplicateGroupCount,
    };
  }
}