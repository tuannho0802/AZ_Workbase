import { CleanupRangesDto } from './dto/audit-cleanup.dto';
import { normalizeDateRanges, vnCalendarDay, vnFilterBoundUtc } from '../../common/utils/date-ranges.util';
import { runRangeCleanup, countActionsInRanges } from '../../common/utils/range-cleanup.util';
import { RETENTION_PROTECTED_AUDIT_ACTIONS } from '../retention/retention.constants';
import { isPrivateIp } from '../../common/security/ip-geo.service';
import { normalizeIp } from '../../common/security/client-ip';
import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, LessThan, In, Not, And, MoreThanOrEqual } from 'typeorm';
import { waitUntil } from '@vercel/functions';
import { AuditLog } from '../../database/entities/audit-log.entity';
import { Setting } from '../../database/entities/setting.entity';
import { Customer } from '../../database/entities/customer.entity';
import { GetAuditLogsDto } from './dto/get-audit-logs.dto';
import {
  SECURITY_AUDIT_ENTITY,
  SecurityAuditAction,
  sanitizeSecurityDetail,
} from '../../common/security/security-audit';
import { paginateByWeek, weekStartColumnRef } from '../../common/utils/week-window.util';
// ⚠️ KHÔNG dùng @nestjs/schedule - app chạy trên Vercel serverless, không có
// process nào sống đủ lâu để cron tự kích hoạt. Dọn dẹp tự động do `RetentionService`
// (modules/retention) đảm nhiệm: endpoint cron `system-cron/retention` kích hoạt hằng ngày và tự kiểm
// "đến hạn chưa" theo chu kỳ đã cài. `handleCleanupCron()` bên dưới là code cũ, không còn được gọi.

/** Tham số mở rộng của `logAction()` - truyền sau `userAgent`. */
export interface AuditLogOptions {
  /** Khách hàng mà log này thuộc về (ghi chú / phiếu nạp / phiếu rút / lượt chia data của khách đó). */
  customerId?: number | null;
}

/** Log `entity_type='customer'` (id > 0) tự thuộc về chính khách đó; còn lại lấy `options.customerId`. */
export function resolveAuditCustomerId(
  entityType: string,
  entityId: number,
  options?: AuditLogOptions,
): number | null {
  const explicit = options?.customerId;
  if (explicit != null && Number.isInteger(Number(explicit)) && Number(explicit) > 0) return Number(explicit);
  if (entityType === 'customer' && Number.isInteger(entityId) && entityId > 0) return entityId;
  return null;
}

/** Escape `\\`, `%`, `_` cho mệnh đề LIKE (MySQL dùng `\\` làm ký tự escape mặc định). */
export function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (c) => `\\${c}`);
}

/** Giống cách TypeORM ghi cột `json`: JSON.stringify, null/undefined -> NULL. */
function toJsonColumn(value: unknown): string | null {
  return value === undefined || value === null ? null : JSON.stringify(value);
}

@Injectable()
export class AuditService {
  private readonly logger = new Logger(AuditService.name);
  /** Cache kết quả kiểm tra cột `audit_logs.customer_id` (có: nhớ mãi; chưa có: kiểm lại sau 5 phút). */
  private customerIdColumn: { value: boolean; checkedAt: number } | null = null;

  constructor(
    @InjectRepository(AuditLog)
    private auditLogRepository: Repository<AuditLog>,
    @InjectRepository(Setting)
    private settingRepository: Repository<Setting>,
  ) {}

  async logAction(
    userId: number,
    action: string,
    entityType: string,
    entityId: number,
    oldData?: any,
    newData?: any,
    ipAddress?: string,
    userAgent?: string,
    options?: AuditLogOptions,
  ): Promise<void> {
    // Tab "Lịch sử cập nhật" (Chi tiết khách hàng): gắn `customer_id` cho mọi log thuộc 1 khách. Log
    // `entity_type='customer'` tự lấy `entityId`; log ghi chú / nạp / rút / chia data truyền `options.customerId`
    // (bản ghi con có thể đã bị xoá cứng nên không JOIN ngược được). Chưa chạy migration
    // AddAuditLogsCustomerId -> ghi như cũ (không có cột).
    const customerId = resolveAuditCustomerId(entityType, entityId, options);
    if (customerId != null && (await this.hasCustomerIdColumn())) {
      await this.auditLogRepository.query(
        `INSERT INTO audit_logs (user_id, action, entity_type, entity_id, old_data, new_data, ip_address, user_agent, customer_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          userId ?? null,
          action,
          entityType,
          entityId,
          toJsonColumn(oldData),
          toJsonColumn(newData),
          ipAddress ?? null,
          userAgent ?? null,
          customerId,
        ],
      );
      return;
    }

    // [AGENT] OLD CODE (giữ để rollback) - đo trên MariaDB 10.11: save() = 4 câu SQL
    // (START TRANSACTION, INSERT, SELECT đọc lại id/created_at, COMMIT):
    // const auditLog = this.auditLogRepository.create({
    //   userId, action, entityType, entityId, oldData, newData, ipAddress, userAgent,
    // });
    // return await this.auditLogRepository.save(auditLog);
    //
    // [AGENT] NEW CODE (PERF/Fluid CPU - PLAN_CPU_OPTIMIZATION_ROUND2 Mục 11A): 1 câu INSERT.
    // `repository.insert()` thường vẫn chạy thêm 1 SELECT (MySQL không có RETURNING nên TypeORM đọc lại
    // id/created_at); `.updateEntity(false)` bỏ luôn SELECT đó. Không caller nào dùng giá trị trả về
    // (đã grep) nên không cần id. `created_at` do DB điền (@CreateDateColumn). Lỗi vẫn throw như cũ.
    // Lưu ý: luôn truyền object literal MỚI - insert()/QB có thể ghi ngược id/createdAt vào object truyền vào.
    await this.auditLogRepository
      .createQueryBuilder()
      .insert()
      .into(AuditLog)
      .values({ userId, action, entityType, entityId, oldData, newData, ipAddress, userAgent })
      .updateEntity(false)
      .execute();
  }

  /**
   * PLAN Phase 4.1 — ghi 1 sự kiện bảo mật vào `audit_logs` (KHÔNG đụng chữ ký `logAction`).
   * `userId` có thể NULL (email chưa tồn tại). Dùng cột có sẵn `ip_address`/`user_agent`; email + chi tiết nằm trong
   * `newData`, đã làm sạch (email sai định dạng -> "[không phải email]", bỏ khoá giống mật khẩu/token).
   */
  async logSecurityEvent(params: {
    userId?: number | null;
    action: SecurityAuditAction;
    ip?: string | null;
    userAgent?: string | null;
    entityId?: number;
    detail?: Record<string, unknown> | null;
  }): Promise<void> {
    await this.auditLogRepository
      .createQueryBuilder()
      .insert()
      .into(AuditLog)
      .values({
        userId: params.userId ?? null,
        action: params.action,
        entityType: SECURITY_AUDIT_ENTITY,
        entityId: params.entityId ?? params.userId ?? 0,
        oldData: undefined,
        newData: (sanitizeSecurityDetail(params.detail) ?? undefined) as any,
        ipAddress: params.ip ? params.ip.slice(0, 45) : undefined,
        userAgent: params.userAgent ? params.userAgent.slice(0, 500) : undefined,
      })
      .updateEntity(false)
      .execute();
  }

  /** Bản không chờ của `logSecurityEvent` (lỗi chỉ log, không làm hỏng luồng đăng nhập). */
  logSecurityEventAsync(params: Parameters<AuditService['logSecurityEvent']>[0]): void {
    const task = this.logSecurityEvent(params).catch((error: any) => {
      this.logger.error(`Ghi sự kiện bảo mật thất bại (action=${params.action}): ${error?.message}`, error?.stack);
    });
    waitUntil(task);
  }

  /**
   * YÊU CẦU NGƯỜI DÙNG: fallback tự động cho cột "Người xóa" ở Thùng rác
   * khách hàng - các bản ghi bị xóa mềm TRƯỚC KHI migration
   * `AddDeletedByToCustomers` chạy sẽ có `deleted_by_id = NULL` (cột mới
   * thêm, không hồi tố được dữ liệu cũ trực tiếp). Thay vì hiện "—" vĩnh
   * viễn cho các bản ghi cũ đó, dò lại `audit_logs` (đã ghi từ trước, có
   * `user_id` của người bấm xóa) để suy ra ai đã xóa.
   *
   * Tra cứu THEO BATCH (1 query cho N entityId, không N+1) - trả về
   * `Map<entityId, userId>` ứng với bản ghi audit MỚI NHẤT khớp
   * action+entityType cho từng entityId. Dùng
   * `ORDER BY entity_id, created_at DESC` + lấy dòng đầu tiên gặp cho mỗi
   * entityId (tương đương `ROW_NUMBER() OVER (PARTITION BY ...)`) để tương
   * thích cả MySQL 5.7 (chưa có window function) lẫn 8.0.
   */
  async findLastActorsForEntities(
    entityType: string,
    entityIds: number[],
    action: string,
  ): Promise<Map<number, number>> {
    const result = new Map<number, number>();
    if (entityIds.length === 0) return result;

    const rows = await this.auditLogRepository
      .createQueryBuilder('log')
      .select('log.entityId', 'entityId')
      .addSelect('log.userId', 'userId')
      .addSelect('log.createdAt', 'createdAt')
      .where('log.entityType = :entityType', { entityType })
      .andWhere('log.action = :action', { action })
      .andWhere('log.entityId IN (:...entityIds)', { entityIds })
      .orderBy('log.entityId', 'ASC')
      .addOrderBy('log.createdAt', 'DESC')
      .getRawMany<{ entityId: number | string; userId: number | string }>();

    for (const row of rows) {
      const entityId = Number(row.entityId);
      // Đã sắp `createdAt DESC` trong từng nhóm entityId -> dòng ĐẦU TIÊN
      // gặp cho 1 entityId chính là bản ghi audit mới nhất, các dòng sau
      // (cũ hơn) bỏ qua.
      if (!result.has(entityId)) {
        result.set(entityId, Number(row.userId));
      }
    }
    return result;
  }

  /**
   * Migration AddAuditLogsCustomerId1786545000000 đã chạy chưa. Migration chạy tay nên code phải sống được ở cả 2
   * trạng thái (cùng cách `attendance_logs.owner_deleted_at`). Lỗi khi kiểm tra -> coi như chưa có cột.
   */
  async hasCustomerIdColumn(): Promise<boolean> {
    const cached = this.customerIdColumn;
    if (cached && (cached.value || Date.now() - cached.checkedAt < 5 * 60_000)) return cached.value;
    let value = false;
    try {
      const rows = await this.auditLogRepository.query(
        "SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'audit_logs' AND COLUMN_NAME = 'customer_id' LIMIT 1",
      );
      value = Array.isArray(rows) && rows.length > 0;
    } catch {
      value = false;
    }
    this.customerIdColumn = { value, checkedAt: Date.now() };
    return value;
  }

  /**
   * Ghi audit log dạng "fire-and-forget": KHÔNG chặn response chính.
   * Dùng waitUntil() của Vercel (@vercel/functions) thay vì bỏ await "tay
   * không" — waitUntil() đảm bảo Vercel giữ function sống đủ lâu để tác vụ
   * này chạy xong trước khi tắt, trong khi vẫn trả response cho client ngay
   * lập tức, không cần chờ ghi log.
   *
   * Đánh đổi: nếu ghi log thất bại (hiếm), sẽ KHÔNG tự động retry (khác với
   * hàng đợi thật như BullMQ/QStash) — chỉ log lỗi ra console để theo dõi,
   * và không làm fail request chính đã trả về rồi.
   *
   * Dùng hàm này ở các call site ghi audit log cho các thao tác CRUD thông
   * thường (create/update/delete...). Với các trường hợp CẦN đảm bảo log đã
   * ghi xong trước khi trả kết quả (nếu có), vẫn dùng `await logAction(...)`.
   */
  logActionAsync(
    userId: number,
    action: string,
    entityType: string,
    entityId: number,
    oldData?: any,
    newData?: any,
    ipAddress?: string,
    userAgent?: string,
    options?: AuditLogOptions,
  ): void {
    const task = this.logAction(
      userId,
      action,
      entityType,
      entityId,
      oldData,
      newData,
      ipAddress,
      userAgent,
      options,
    ).catch((error: any) => {
      this.logger.error(
        `Ghi audit log thất bại (action=${action}, entityType=${entityType}, entityId=${entityId}): ${error?.message}`,
        error?.stack,
      );
    });

    waitUntil(task);
  }

  /** P3.6: gắn `countryCode`/`ipKind` cạnh `ipAddress` (1 query IN cho cả trang) để FE vẽ cờ ở cột IP. */
  private async withIpGeo<T extends { data: any[] }>(res: T): Promise<T> {
    const ips = [...new Set(res.data.map((r) => normalizeIp(r?.ipAddress)).filter((i): i is string => !!i))];
    if (ips.length === 0) return res;
    let rows: Array<{ ip: string; country_code: string | null; source: string }> = [];
    try {
      rows = (await this.auditLogRepository.query(
        `SELECT ip, country_code, source FROM ip_geo_cache WHERE ip IN (${ips.map(() => '?').join(',')})`,
        ips,
      )) ?? [];
    } catch {
      /* chưa chạy migration ip_geo_cache: hiển thị N/A */
    }
    const byIp = new Map(rows.map((r) => [String(r.ip), r]));
    for (const row of res.data) {
      const ip = normalizeIp(row?.ipAddress);
      if (!ip) continue;
      const priv = isPrivateIp(ip);
      row.ipKind = priv ? 'private' : 'public';
      row.countryCode = priv ? null : byIp.get(ip)?.country_code ?? null;
      row.geoSource = byIp.get(ip)?.source ?? null;
    }
    return res;
  }

  async getLogs(filters: GetAuditLogsDto) {
    return this.withIpGeo(await this.getLogsRaw(filters));
  }

  private async getLogsRaw(filters: GetAuditLogsDto) {
    const {
      page = 1,
      limit = 20,
      userId,
      action,
      entityType,
      excludeEntityType,
      fromDate,
      toDate,
      customerSearch,
      weeksPerPage,
      weekStart,
      weekPage,
      weekLimit,
    } = filters;

    const qb = this.auditLogRepository
      .createQueryBuilder('log')
      // ⚠️ Chọn cột tường minh (KHÔNG lấy `log.oldData`/`log.newData`) cho
      // danh sách - 2 cột JSON này có thể rất nặng, không cần cho bảng/list,
      // chỉ tải khi người dùng thực sự mở 1 dòng cụ thể (xem `getLogDetail()`
      // + `GET /audit-logs/:id`). PHẢI đặt TRƯỚC các `leftJoinAndSelect`/
      // `leftJoinAndMapOne` bên dưới - chúng dùng `addSelect` (cộng dồn),
      // không ghi đè `.select()` này.
      .select([
        'log.id',
        'log.userId',
        'log.action',
        'log.entityType',
        'log.entityId',
        'log.ipAddress',
        'log.userAgent',
        'log.createdAt',
      ])
      .leftJoinAndSelect('log.user', 'user')
      // Join with Customer to get the name, including soft-deleted ones
      .leftJoinAndMapOne(
        'log.targetCustomer',
        Customer,
        'customer',
        'log.entityType = :customerType AND log.entityId = customer.id',
        { customerType: 'customer' }
      )
      .orderBy('log.createdAt', 'DESC');

    if (userId) {
      qb.andWhere('log.userId = :userId', { userId });
    }

    if (action) {
      qb.andWhere('log.action = :action', { action });
    }

    if (entityType) {
      qb.andWhere('log.entityType = :entityType', { entityType });
    }

    // Dùng cho tab "Danh sách nhật ký" chính: ẩn log đăng nhập (entityType
    // 'auth') để tránh nhiễu, log đăng nhập xem riêng ở tab "Đăng nhập".
    // Không dùng chung điều kiện với `entityType` ở trên vì 2 tham số này
    // luôn loại trừ nhau theo cách FE gọi (tab chính gửi excludeEntityType,
    // tab Đăng nhập gửi entityType=auth) - nhưng vẫn cho phép kết hợp nếu
    // sau này cần (VD: loại trừ nhiều hơn 1 loại).
    if (excludeEntityType) {
      qb.andWhere('log.entityType != :excludeEntityType', { excludeEntityType });
    }

    if (fromDate) {
      qb.andWhere('log.createdAt >= :fromDate', { fromDate: vnFilterBoundUtc(fromDate, 'from') });
    }

    if (toDate) {
      qb.andWhere('log.createdAt < :toDate', { toDate: vnFilterBoundUtc(toDate, 'toExclusive') });
    }

    // ⚠️ FE giờ tách 2 ô riêng: "Người thực hiện" dùng `userId` (lọc chính
    // xác qua dropdown, xem `SalesUserSelect`), chỉ còn ô này để tìm theo
    // TÊN KHÁCH HÀNG (đối tượng bị tác động) - không còn OR với user.name
    // như bản cũ.
    if (customerSearch) {
      // [AUDIT A3] Escape ký tự đại diện của LIKE: trước đây gõ "%" hoặc "_" (VD tìm "Nguyen_A") khớp MỌI khách.
      qb.andWhere('customer.name LIKE :customerSearch', {
        customerSearch: `%${escapeLike(customerSearch)}%`,
      });
    }

    // ⚠️ WEEK-MODE (FE gom Collapse theo tuần): phân trang theo N TUẦN thay vì N
    // bản ghi - xem `week-window.util.ts`. Đặt SAU khi đã áp đủ filter ở trên.
    if (weeksPerPage) {
      const r = await paginateByWeek(qb, {
        weekExpr: weekStartColumnRef('log'),
        page,
        weeksPerPage,
        weekStart,
        weekPage,
        weekLimit,
      });
      return {
        data: r.data,
        total: r.total,
        page,
        limit: weeksPerPage,
        totalPages: r.totalPages,
        weeks: r.weeks,
        weekTotal: r.weekTotal,
        ...r.meta,
      };
    }

    const [data, total] = await qb
      .offset((page - 1) * limit)
      .limit(limit)
      .getManyAndCount();

    return {
      data,
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    };
  }

  /**
   * Chi tiết 1 dòng nhật ký, KÈM `oldData`/`newData` (2 cột JSON đã bị loại
   * khỏi `getLogs()` danh sách - xem comment `.select()` ở đó). Dùng cho
   * Drawer/expand-row ở FE khi người dùng thực sự mở 1 dòng cụ thể, thay vì
   * tải sẵn 2 cột nặng này cho MỌI dòng của cả trang.
   */
  async getLogDetail(id: number): Promise<AuditLog | null> {
    return this.auditLogRepository
      .createQueryBuilder('log')
      .leftJoinAndSelect('log.user', 'user')
      .leftJoinAndMapOne(
        'log.targetCustomer',
        Customer,
        'customer',
        'log.entityType = :customerType AND log.entityId = customer.id',
        { customerType: 'customer' },
      )
      .where('log.id = :id', { id })
      .getOne();
  }

  async getDistinctActions(): Promise<string[]> {
    const results = await this.auditLogRepository
      .createQueryBuilder('log')
      .select('DISTINCT log.action', 'action')
      .getRawMany();
    return results.map(r => r.action);
  }

  // Cleanup Settings
  async getCleanupSettings() {
    try {
      // Trước đây 2 query chạy tuần tự (chờ query 1 xong mới bắt đầu query 2)
      // dù không phụ thuộc nhau -> chạy song song để giảm ~50% thời gian chờ.
      const [enabled, retentionDays] = await Promise.all([
        this.settingRepository.findOne({ where: { key: 'audit_cleanup_enabled' } }),
        this.settingRepository.findOne({ where: { key: 'audit_retention_days' } }),
      ]);

      return {
        enabled: enabled?.value === 'true',
        retentionDays: retentionDays ? parseInt(retentionDays.value) : 90,
      };
    } catch (error) {
      // If table doesnt exist or other DB error, return defaults to avoid 500 error
      return {
        enabled: false,
        retentionDays: 90,
      };
    }
  }

  async updateCleanupSettings(enabled: boolean, retentionDays: number, adminId: number) {
    // 2 dòng setting độc lập nhau (key khác nhau) -> ghi song song thay vì tuần tự.
    await Promise.all([
      this.settingRepository.save({ key: 'audit_cleanup_enabled', value: String(enabled) }),
      this.settingRepository.save({ key: 'audit_retention_days', value: String(retentionDays) }),
    ]);

    await this.logAction(adminId, 'UPDATE_AUDIT_SETTINGS', 'setting', 0, null, { enabled, retentionDays });
    return { success: true };
  }

  // Manual Cleanup
  async cleanupByDateRange(from: string, to: string, adminId: number) {
    // TZ-FILTER-02 (audit 14/12/2026): trước đây `new Date(from/to)` + cộng 1
    // ngày rồi `Between` (bao gồm cả 2 đầu) trên cột UTC -> xoá lệch 7 tiếng
    // so với ngày VN người dùng chọn, và FE gửi kèm giờ hiện tại nên khoảng
    // xoá còn phụ thuộc giờ bấm nút. Giờ quy về NGÀY VN rồi lấy
    // [00:00 VN ngày đầu, 00:00 VN ngày sau ngày cuối).
    const fromDay = vnCalendarDay(from);
    const toDay = vnCalendarDay(to);
    if (fromDay > toDay) {
      throw new BadRequestException(`Khoảng ngày ngược: ${fromDay} > ${toDay}`);
    }
    const createdAtInRange = And(
      MoreThanOrEqual(vnFilterBoundUtc(fromDay, 'from')),
      LessThan(vnFilterBoundUtc(toDay, 'toExclusive')),
    ) as unknown as Date;

    // [AUDIT A3] (1) Trước đây COUNT rồi DELETE là 2 câu riêng -> `count` báo về lệch số thật đã xoá khi có log
    // được ghi/xoá xen giữa; giờ lấy `affected` của chính câu DELETE. (2) Giữ lại sự kiện bảo mật
    // (RETENTION_PROTECTED_AUDIT_ACTIONS) - đúng mặc định của `cleanupByRanges` và job Retention; endpoint cũ này
    // trước đây xoá luôn cả chúng, đi vòng qua lớp bảo vệ đó. Muốn xoá cả sự kiện bảo mật: dùng cleanup-ranges
    // với `includeSecurityEvents=true`.
    const result = await this.auditLogRepository.delete({
      createdAt: createdAtInRange,
      action: Not(In(RETENTION_PROTECTED_AUDIT_ACTIONS)),
    });
    const count = Number(result?.affected ?? 0);

    await this.logAction(adminId, 'ADMIN_CLEANUP_AUDIT_LOGS', 'audit_log', 0, { from, to, count }, null);
    return { success: true, count };
  }

  /**
   * PLAN_RETENTION Phase 2 (A2): xoá nhiều khoảng ngày (giờ VN) trong 1 lần. `dryRun` chỉ đếm, không ghi gì.
   * Mặc định KHÔNG xoá action bảo mật (`RETENTION_PROTECTED_AUDIT_ACTIONS`) trừ khi `includeSecurityEvents`.
   * Chạy thật ghi ĐÚNG 1 dòng audit SAU khi xoá (`ADMIN_CLEANUP_AUDIT_LOGS_RANGES`).
   */
  async cleanupByRanges(dto: CleanupRangesDto, adminId: number, dryRun: boolean) {
    const { ranges, dropped } = normalizeDateRanges(dto.ranges);
    const includeSecurityEvents = dto.includeSecurityEvents === true;
    const query = (sql: string, params?: unknown[]) => this.auditLogRepository.query(sql, params);

    const result = await runRangeCleanup({
      query,
      table: 'audit_logs',
      ranges,
      excludeActions: includeSecurityEvents ? [] : RETENTION_PROTECTED_AUDIT_ACTIONS,
      dryRun,
    });

    if (dryRun) {
      // Xem trước: hiện riêng số sự kiện bảo mật nằm trong các khoảng (đã/ chưa nằm trong `total` tuỳ checkbox).
      const securityEvents = await countActionsInRanges(query, ranges, RETENTION_PROTECTED_AUDIT_ACTIONS);
      return { dryRun: true, ...result, dropped, includeSecurityEvents, securityEvents };
    }

    if (ranges.length > 0) {
      await this.logAction(adminId, 'ADMIN_CLEANUP_AUDIT_LOGS_RANGES', 'audit_log', 0, {
        ranges,
        perRange: result.perRange,
        total: result.total,
        includeSecurityEvents,
        partial: result.partial,
      }, null);
    }
    return { dryRun: false, ...result, dropped, includeSecurityEvents };
  }

  async bulkDelete(ids: number[], adminId: number) {
    const result = await this.auditLogRepository.delete({ id: In(ids) });
    const deleted = Number(result?.affected ?? 0);
    await this.logAction(
      adminId,
      'ADMIN_BULK_DELETE_AUDIT_LOGS',
      'audit_log',
      0,
      { ids, deleted },
      null,
    );
    return { success: true, deleted };
  }

  // Automation
  // @Cron(CronExpression.EVERY_DAY_AT_3AM)
  async handleCleanupCron() {
    const settings = await this.getCleanupSettings();
    if (!settings.enabled) return;

    const cutoffDate = new Date();
    cutoffDate.setDate(cutoffDate.getDate() - settings.retentionDays);

    const result = await this.auditLogRepository.delete({
      createdAt: LessThan(cutoffDate),
    });

    this.logger.log(`[Audit Cleanup] Deleted ${result.affected} logs older than ${settings.retentionDays} days.`);
  }
}