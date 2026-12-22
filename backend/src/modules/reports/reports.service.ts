import { Injectable, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { Customer } from '../../database/entities/customer.entity';
import { CustomerGroupMembership } from '../../database/entities/customer-group-membership.entity';
import { CustomerStatus } from '../../database/entities/customer-status.entity';
import { User } from '../../database/entities/user.entity';
import { Role } from '../../common/enums/role.enum';
import { PermissionScope } from '../../database/entities/role-permission.entity';
import { CustomerAccessHelper } from '../customers/helpers/customer-access.helper';
import { resolveReportRange, spanDaysOf } from './report-range.util';
import { QueryReportDto } from './dto/query-report.dto';

const UNKNOWN_USER_NAME = '(Không rõ)';

interface PersonalBreakdownRow {
  userId: number;
  userName: string;
}

interface DepartmentBreakdownRow {
  departmentId: number;
  departmentName: string;
}

/**
 * PHẦN "Báo cáo doanh số" (Revenue + Customer KPI report).
 *
 * ⚠️ QUYẾT ĐỊNH THIẾT KẾ đã thống nhất với người dùng trước khi viết code:
 * - Tính ON-DEMAND bằng SQL aggregation (SUM/COUNT + GROUP BY) MỖI LẦN gọi
 *   API - KHÔNG cache kết quả xuống DB. Lý do: cache đòi hỏi invalidate ĐÚNG
 *   lúc (khách đổi status, deposit nhập trễ ngày quá khứ, period hiện tại
 *   thay đổi liên tục...) - độ phức tạp/rủi ro sai số của cache cao hơn hẳn
 *   lợi ích tốc độ ở quy mô dữ liệu hiện tại (~8000 khách hàng). Đã thêm
 *   index đúng chỗ thay thế (xem migration AddReportIndexes) để giữ query đủ
 *   nhanh mà không cần cache. FE tự cache ngắn hạn qua React Query
 *   (staleTime) - không cần code invalidation ở BE.
 * - Mốc thời gian LUÔN là khoảng lịch TRỌN VẸN (Thứ Hai->CN, ngày 1->cuối
 *   tháng...) - xem getReportPeriodRange() trong date-vn.util.ts, KHÔNG phải
 *   "N ngày gần đây tính từ hôm nay".
 *
 * PHÂN QUYỀN (áp dụng thống nhất cho cả 2 báo cáo, dùng LẠI
 * CustomerAccessHelper.applyViewFilter() - CÙNG 1 nguồn chân lý RBAC với
 * module Customer, không viết lại điều kiện role riêng ở đây):
 *
 *  scope (role_permissions) | Cá nhân (breakdown)      | Phòng ban (breakdown) | Tổng tất cả
 *  --------------------------|---------------------------|------------------------|-------------
 *  all                       | Mọi người                  | Mọi phòng ban           | Có
 *  department                | Chỉ người trong phòng ban   | Chỉ phòng ban mình      | ẨN (null)
 *                            | mình quản lý (tự nhiên qua   | quản lý (tự nhiên qua   |
 *                            | applyViewFilter)             | applyViewFilter)        |
 *  own                       | CHỈ SỐ CỦA CHÍNH MÌNH       | ẨN (null)               | ẨN (null)
 *
 * Hoàn toàn thuần theo `scope` (own/department/all) mà `PermissionGuard` tra
 * từ `role_permissions` - KHÔNG còn hardcode theo `Role` enum (Assistant,
 * Manager, Employee) ở bất kỳ đâu trong file này. NGOẠI LỆ DUY NHẤT:
 * `Role.ADMIN` luôn có mục "Tổng tất cả" bất kể `role_permissions` cấu hình
 * gì (đồng bộ với lối thoát hiểm ở `PermissionGuard`). Với 4 role hệ thống,
 * `role_permissions` đã seed mặc định scope tương ứng đúng bảng trên - đây
 * chỉ là DỮ LIỆU MẶC ĐỊNH, Admin có thể đổi qua trang "Phân quyền" bất cứ
 * lúc nào (xem PERMISSIONS.md mục 1.7).
 */
@Injectable()
export class ReportsService {
  constructor(
    @InjectRepository(Customer)
    private readonly customerRepo: Repository<Customer>,
    @InjectRepository(CustomerStatus)
    private readonly customerStatusRepo: Repository<CustomerStatus>,
    // @Optional: chỉ để làm giàu Tag phòng ban (tên + màu) cho dòng "Cá nhân" - thiếu thì trả null, không ảnh hưởng số liệu.
    @Optional()
    @InjectRepository(User)
    private readonly userRepo?: Repository<User>,
  ) { }

  /**
   * Gắn phòng ban CỦA NHÂN VIÊN (tên + màu) vào các dòng "Cá nhân" để FE vẽ Tag phòng ban đúng màu
   * cấu hình ở /phong-ban. withDeleted: nhân viên đã nghỉ vẫn hiện đúng trong báo cáo lịch sử.
   */
  private async attachDepartment<T extends { userId: number; userName?: string }>(
    rows: T[],
  ): Promise<
    (T & {
      departmentName?: string | null;
      departmentColor?: string | null;
      role?: string | null;
      positionName?: string | null;
      positionColor?: string | null;
    })[]
  > {
    if (!this.userRepo) return rows;
    const ids = [...new Set(rows.map((r) => r.userId).filter((id) => id > 0))];
    const map = new Map<
      number,
      {
        userName: string | null;
        name: string | null;
        color: string | null;
        role: string | null;
        posName: string | null;
        posColor: string | null;
      }
    >();
    if (ids.length > 0) {
      const users = await this.userRepo.find({
        where: { id: In(ids) },
        relations: { department: true, position: true },
        withDeleted: true,
      });
      for (const u of users) {
        map.set(u.id, {
          userName: u.name ?? null,
          name: u.department?.name ?? null,
          color: u.department?.color ?? null,
          role: u.role ?? null,
          posName: u.position?.name ?? null,
          posColor: u.position?.color ?? null,
        });
      }
    }
    return rows.map((r) => ({
      ...r,
      // leftJoin('customer.salesUser') tự lọc `deleted_at IS NULL` -> Sales đã nghỉ (xoá mềm) ra userName NULL
      // ('(Không rõ)'). Lấy lại tên từ bản ghi withDeleted ở trên để báo cáo lịch sử vẫn đúng người.
      ...(r.userName === undefined || r.userName === UNKNOWN_USER_NAME
        ? { userName: map.get(r.userId)?.userName ?? r.userName }
        : {}),
      departmentName: map.get(r.userId)?.name ?? null,
      departmentColor: map.get(r.userId)?.color ?? null,
      // Role + Vị trí: để dropdown chọn Sales ở tab Doanh thu hiện Tag giống trang Khách hàng.
      role: map.get(r.userId)?.role ?? null,
      positionName: map.get(r.userId)?.posName ?? null,
      positionColor: map.get(r.userId)?.posColor ?? null,
    }));
  }

  /**
   * Suy ra khoảng ngày [from, to] (dạng chuỗi 'YYYY-MM-DD HH:mm:ss', KHÔNG
   * offset - cùng quy ước "naive giờ VN" với toàn bộ pipeline chấm công đã
   * áp dụng, xem decode-device-time.util.ts) từ DTO query.
   *
   * ⚠️ TRẢ THÊM `fromUtc`/`toUtc` (lùi 7 tiếng) - BẮT BUỘC dùng cho các cột
   * KHÔNG theo quy ước "naive VN" của record_time chấm công, mà là timestamp
   * THẬT (`@CreateDateColumn()`/`new Date()`):
   * - `customer.createdAt`/`deposit.createdAt`: cột `datetime`, giá trị do
   *   MySQL tự sinh qua DEFAULT CURRENT_TIMESTAMP LÚC INSERT - đã xác nhận
   *   TRỰC TIẾP bằng dữ liệu thật trong chính phiên làm việc này (đối chiếu
   *   `attendance_logs.synced_at` = "06:36:55" với log Vercel thật lúc
   *   "13:36:49 giờ VN" = "06:36:49 UTC" - khớp UTC, KHÔNG khớp giờ VN) rằng
   *   session timezone của Aiven là UTC nên CURRENT_TIMESTAMP sinh ra giá
   *   trị UTC, không phải giờ VN.
   * - `customer_group_memberships.joined_at`: cột `timestamp` (khác hẳn
   *   `datetime`) - MySQL TỰ ĐỘNG quy đổi TIMESTAMP theo session timezone cả
   *   lúc ghi lẫn đọc, nên dù code gán `new Date()` (đúng, không lệch) ở
   *   `customer-group-memberships.service.ts`, giá trị lưu trong TIMESTAMP
   *   vẫn bị "dán nhãn" theo session tz = UTC.
   *
   * Ngược lại, `deposit.depositDate`/`customer.closedDate` là cột `date`
   * (KHÔNG có giờ), do NGƯỜI DÙNG tự chọn ngày qua date-picker (không phải
   * DB tự sinh) - không có khái niệm giờ/múi giờ nào để lệch, dùng thẳng
   * `from`/`to` (naive) là đủ, KHÔNG dùng `fromUtc`/`toUtc` cho 2 cột này.
   */
  private resolveRange(query: QueryReportDto) {
    // Logic đã tách sang report-range.util.ts (dùng chung với ReportsMarketingService).
    return resolveReportRange(query);
  }

  // ═══════════════════════════ DOANH THU (TIỀN) ═══════════════════════════

  async getRevenueReport(
    query: QueryReportDto,
    viewerId: number,
    viewerRole: string,
    scope?: string | null,
  ) {
    const { from, to } = this.resolveRange(query);

    const baseQb = this.customerRepo
      .createQueryBuilder('customer')
      .innerJoin('customer.deposits', 'deposit')
      .leftJoin('customer.salesUser', 'salesUser')
      .leftJoin('customer.department', 'department')
      .andWhere('deposit.depositDate BETWEEN :from AND :to', { from, to });
    CustomerAccessHelper.applyViewFilter(baseQb, viewerId, viewerRole, scope);

    // Khoản nạp ĐẦU TIÊN của khách (deposit_date, id nhỏ nhất) = "FTD"; các khoản còn lại = "nạp lại".
    // Phân loại theo TỪNG KHOẢN NẠP nên FTD + nạp lại luôn = tổng tiền; số khoản FTD = số khách nạp lần đầu trong kỳ.
    const isFtd =
      'deposit.id = (SELECT d2.id FROM deposits d2 WHERE d2.customer_id = deposit.customer_id ORDER BY d2.deposit_date ASC, d2.id ASC LIMIT 1)';
    const addDepositStats = (qb: typeof baseQb) =>
      qb
        .addSelect('SUM(deposit.amount)', 'amount')
        .addSelect('COUNT(*)', 'depositCount')
        .addSelect('COUNT(DISTINCT customer.id)', 'depositorCount')
        .addSelect(`SUM(CASE WHEN ${isFtd} THEN 1 ELSE 0 END)`, 'ftdCount')
        .addSelect(`SUM(CASE WHEN ${isFtd} THEN deposit.amount ELSE 0 END)`, 'ftdAmount');
    const num = (v: unknown) => Number(v) || 0;
    const toStats = (r: any) => {
      const amount = num(r?.amount);
      const depositCount = num(r?.depositCount);
      const ftdCount = num(r?.ftdCount);
      const ftdAmount = num(r?.ftdAmount);
      return {
        amount,
        depositCount,
        depositorCount: num(r?.depositorCount),
        ftdCount,
        ftdAmount,
        redepositCount: Math.max(0, depositCount - ftdCount),
        redepositAmount: Math.round((amount - ftdAmount) * 100) / 100,
      };
    };

    // ── Cá nhân ──
    const personalQb = addDepositStats(
      baseQb
        .clone()
        .select('customer.salesUserId', 'userId')
        .addSelect('salesUser.name', 'userName'),
    )
      .andWhere('customer.salesUserId IS NOT NULL')
      .groupBy('customer.salesUserId')
      .addGroupBy('salesUser.name')
      .orderBy('amount', 'DESC');

    if (scope === PermissionScope.OWN) {
      // scope='own' - CHỈ thấy số của CHÍNH MÌNH ở mục "Cá nhân" - dù
      // applyViewFilter có thể cho họ THẤY (view) vài khách hàng được gán
      // qua customer_assignments mà salesUserId không phải họ, báo cáo
      // "Cá nhân" không nên lộ số của người khác qua đường đó. Thuần theo
      // scope - không còn hardcode Role.EMPLOYEE.
      personalQb.andWhere('customer.salesUserId = :selfId', { selfId: viewerId });
    }

    const personalRaw = await personalQb.getRawMany<PersonalBreakdownRow & Record<string, string>>();
    const personal = await this.attachDepartment(
      personalRaw.map((r) => ({
        userId: Number(r.userId),
        userName: r.userName ?? '(Không rõ)',
        ...toStats(r),
      })),
    );

    // ── Phòng ban (scope='own' KHÔNG có mục này - thuần theo scope) ──
    let department: { departmentId: number; departmentName: string; amount: number }[] | null =
      null;
    if (scope !== PermissionScope.OWN) {
      const departmentRaw = await baseQb
        .clone()
        .select('customer.departmentId', 'departmentId')
        .addSelect('department.name', 'departmentName')
        .addSelect('SUM(deposit.amount)', 'amount')
        .andWhere('customer.departmentId IS NOT NULL')
        .groupBy('customer.departmentId')
        .addGroupBy('department.name')
        .orderBy('amount', 'DESC')
        .getRawMany<DepartmentBreakdownRow & { amount: string }>();
      department = departmentRaw.map((r) => ({
        departmentId: Number(r.departmentId),
        departmentName: r.departmentName ?? '(Không rõ)',
        amount: Number(r.amount) || 0,
      }));
    }

    // ── Tổng tất cả (scope='all', hoặc Admin - ngoại lệ duy nhất) ──
    let total: number | null = null;
    if (scope === PermissionScope.ALL || viewerRole === Role.ADMIN) {
      const totalRaw = await baseQb.clone().select('SUM(deposit.amount)', 'total').getRawOne();
      total = Number(totalRaw?.total) || 0;
    }

    // ── Tổng hợp giai đoạn nạp (theo phạm vi xem được; scope='own' chỉ của mình) ──
    const summaryQb = addDepositStats(baseQb.clone().select('1', '_dummy'));
    if (scope === PermissionScope.OWN) summaryQb.andWhere('customer.salesUserId = :selfId', { selfId: viewerId });
    const summaryRaw = await summaryQb.getRawOne();
    const summaryStats = toStats(summaryRaw);
    const summary = {
      ...summaryStats,
      averagePerDeposit: summaryStats.depositCount > 0 ? Math.round((summaryStats.amount / summaryStats.depositCount) * 100) / 100 : 0,
      averagePerDepositor:
        summaryStats.depositorCount > 0 ? Math.round((summaryStats.amount / summaryStats.depositorCount) * 100) / 100 : 0,
    };

    // ── Xu hướng nạp theo ngày/tháng (giai đoạn nạp) ──
    const monthly = spanDaysOf({ from, to }) > 62;
    const bucketExpr = `DATE_FORMAT(deposit.depositDate, '${monthly ? '%Y-%m' : '%Y-%m-%d'}')`;
    const trendQb = addDepositStats(baseQb.clone().select(bucketExpr, 'b'))
      .groupBy(bucketExpr)
      .orderBy('b', 'ASC');
    if (scope === PermissionScope.OWN) trendQb.andWhere('customer.salesUserId = :selfId', { selfId: viewerId });
    const trendRaw = await trendQb.getRawMany();
    const trend = trendRaw.map((r) => ({ date: String(r.b), ...toStats(r) }));

    return {
      period: { type: query.period, from, to },
      personal,
      department,
      total,
      summary,
      trend,
      granularity: monthly ? 'month' : 'day',
    };
  }

  // ═══════════════════════════ DOANH SỐ KHÁCH ═══════════════════════════

  /**
   * 3 chỉ số, MỖI chỉ số lọc theo 1 cột ngày KHÁC NHAU trên CHÍNH khách hàng
   * đó (không phải cùng 1 khoảng lọc chung):
   * - totalCustomers: customer.createdAt nằm trong kỳ (data mới nhập)
   * - closedCustomers: customer.status='closed' VÀ customer.closedDate nằm
   *   trong kỳ (chốt trong kỳ - không phải "nhập trong kỳ rồi chốt sau")
   * - joinedGroupCustomers: có >=1 dòng customer_group_memberships với
   *   joined=true VÀ joined_at nằm trong kỳ (COUNT DISTINCT khách hàng, 1
   *   khách join nhiều nhóm trong kỳ chỉ tính 1 lần)
   *
   * Vì 2 chỉ số đầu dùng 2 cột ngày khác nhau trên CÙNG bảng customers (mỗi
   * dòng có thể vừa được tạo trong kỳ, vừa được chốt trong kỳ - độc lập với
   * nhau), gộp chung bằng SUM(CASE WHEN...) 1 query duy nhất, KHÔNG lọc
   * WHERE theo ngày ở tầng ngoài (query trên TOÀN BỘ khách thuộc phạm vi
   * RBAC, chỉ đếm có điều kiện) - tránh 1 khách hàng bị tạo trước kỳ nhưng
   * chốt trong kỳ bị loại nhầm khỏi closedCustomers vì WHERE ngoài lọc theo
   * createdAt.
   */
  async getCustomerReport(
    query: QueryReportDto,
    viewerId: number,
    viewerRole: string,
    scope?: string | null,
  ) {
    const { from, to, fromUtc, toUtc } = this.resolveRange(query);

    // ── totalCustomers + closedCustomers (cùng 1 bảng customers) ──
    const mainQb = this.customerRepo
      .createQueryBuilder('customer')
      .leftJoin('customer.salesUser', 'salesUser')
      .leftJoin('customer.department', 'department');
    CustomerAccessHelper.applyViewFilter(mainQb, viewerId, viewerRole, scope);

    // ⚠️ FIX bug lệch giờ: `customer.createdAt` là cột datetime DO DB TỰ SINH
    // (CreateDateColumn, đã xác nhận là UTC THẬT - xem giải thích đầy đủ ở
    // resolveRange() phía trên) -> PHẢI lọc bằng `createdFrom`/`createdTo`
    // (UTC). `customer.closedDate` là cột `date` do NGƯỜI DÙNG tự chọn qua
    // date-picker (không có giờ/múi giờ) -> vẫn dùng `closedFrom`/`closedTo`
    // (naive, = from/to). 2 cặp tham số TÁCH RIÊNG (không dùng chung
    // :from/:to như bản trước) vì bản chất 2 cột hoàn toàn khác nhau.
    const buildMainSelect = (qb: typeof mainQb) =>
      qb
        .addSelect(
          `SUM(CASE WHEN customer.createdAt BETWEEN :createdFrom AND :createdTo THEN 1 ELSE 0 END)`,
          'totalCustomers',
        )
        .addSelect(
          `SUM(CASE WHEN customer.status = 'closed' AND customer.closedDate BETWEEN :closedFrom AND :closedTo THEN 1 ELSE 0 END)`,
          'closedCustomers',
        )
        // Cohort = data MỚI đổ về trong kỳ (createdAt trong kỳ), xét tình trạng HIỆN TẠI - cùng tập với totalCustomers
        // nên tỷ lệ cohort* / totalCustomers luôn <= 100% (khác closedCustomers dùng cột ngày khác).
        .addSelect(
          `SUM(CASE WHEN customer.createdAt BETWEEN :createdFrom AND :createdTo AND customer.status = 'closed' THEN 1 ELSE 0 END)`,
          'cohortClosedCustomers',
        )
        .addSelect(
          `SUM(CASE WHEN customer.createdAt BETWEEN :createdFrom AND :createdTo AND EXISTS (SELECT 1 FROM customer_group_memberships mj WHERE mj.customer_id = customer.id AND mj.joined = true) THEN 1 ELSE 0 END)`,
          'cohortJoinedCustomers',
        )
        .addSelect(
          `SUM(CASE WHEN customer.createdAt BETWEEN :createdFrom AND :createdTo AND EXISTS (SELECT 1 FROM deposits dd WHERE dd.customer_id = customer.id) THEN 1 ELSE 0 END)`,
          'cohortDepositedCustomers',
        )
        .setParameters({ createdFrom: fromUtc, createdTo: toUtc, closedFrom: from, closedTo: to });

    // ── joinedGroupCustomers (join thêm bảng customer_group_memberships,
    // KHÔNG có relation OneToMany sẵn trên Customer entity nên join thủ
    // công qua điều kiện, không qua tên relation) ──
    // ⚠️ FIX bug lệch giờ tương tự: `membership.joined_at` là cột `timestamp`
    // (MySQL tự quy đổi theo session timezone = UTC cả lúc ghi lẫn đọc) ->
    // PHẢI dùng `fromUtc`/`toUtc`, KHÔNG dùng `from`/`to` (naive) như bản cũ.
    const buildJoinedSelect = (qb: any) =>
      qb
        .innerJoin(
          CustomerGroupMembership,
          'membership',
          'membership.customer_id = customer.id AND membership.joined = true AND membership.joined_at BETWEEN :joinedFrom AND :joinedTo',
          { joinedFrom: fromUtc, joinedTo: toUtc },
        )
        .addSelect('COUNT(DISTINCT customer.id)', 'joinedGroupCustomers');

    // ── Cá nhân ──
    const personalMainRaw = await buildMainSelect(
      mainQb
        .clone()
        .select('customer.salesUserId', 'userId')
        .addSelect('salesUser.name', 'userName')
        .andWhere('customer.salesUserId IS NOT NULL')
        .groupBy('customer.salesUserId')
        .addGroupBy('salesUser.name'),
    ).getRawMany();

    const personalJoinedQb = buildJoinedSelect(
      this.customerRepo
        .createQueryBuilder('customer')
        .select('customer.salesUserId', 'userId')
        .andWhere('customer.salesUserId IS NOT NULL')
        .groupBy('customer.salesUserId'),
    );
    CustomerAccessHelper.applyViewFilter(personalJoinedQb, viewerId, viewerRole, scope);
    if (scope === PermissionScope.OWN) {
      personalJoinedQb.andWhere('customer.salesUserId = :selfId', { selfId: viewerId });
    }
    const personalJoinedRaw = await personalJoinedQb.getRawMany();

    let personalMainFiltered = personalMainRaw;
    if (scope === PermissionScope.OWN) {
      // Cùng lý do như getRevenueReport(): ép về đúng chính mình, không phụ
      // thuộc phạm vi "xem được" rộng hơn của applyViewFilter cho scope='own'.
      // Thuần theo scope - không còn hardcode Role.EMPLOYEE.
      personalMainFiltered = personalMainRaw.filter(
        (r: any) => Number(r.userId) === viewerId,
      );
    }
    const personal = await this.attachDepartment(
      this.mergeBreakdown(
      personalMainFiltered,
      personalJoinedRaw,
      'userId',
      (r: any) => ({ userId: Number(r.userId), userName: r.userName ?? '(Không rõ)' }),
      ),
    );

    // ── Phòng ban (scope='own' KHÔNG có mục này - thuần theo scope) ──
    let department: any[] | null = null;
    if (scope !== PermissionScope.OWN) {
      const departmentMainRaw = await buildMainSelect(
        mainQb
          .clone()
          .select('customer.departmentId', 'departmentId')
          .addSelect('department.name', 'departmentName')
          .andWhere('customer.departmentId IS NOT NULL')
          .groupBy('customer.departmentId')
          .addGroupBy('department.name'),
      ).getRawMany();

      const departmentJoinedQb = buildJoinedSelect(
        this.customerRepo
          .createQueryBuilder('customer')
          .select('customer.departmentId', 'departmentId')
          .andWhere('customer.departmentId IS NOT NULL')
          .groupBy('customer.departmentId'),
      );
      CustomerAccessHelper.applyViewFilter(departmentJoinedQb, viewerId, viewerRole, scope);
      const departmentJoinedRaw = await departmentJoinedQb.getRawMany();

      department = this.mergeBreakdown(
        departmentMainRaw,
        departmentJoinedRaw,
        'departmentId',
        (r: any) => ({
          departmentId: Number(r.departmentId),
          departmentName: r.departmentName ?? '(Không rõ)',
        }),
      );
    }

    // ── Tổng tất cả (scope='all', hoặc Admin - ngoại lệ duy nhất) ──
    let total: {
      totalCustomers: number;
      closedCustomers: number;
      joinedGroupCustomers: number;
      cohortClosedCustomers: number;
      cohortJoinedCustomers: number;
      cohortDepositedCustomers: number;
    } | null =
      null;
    if (scope === PermissionScope.ALL || viewerRole === Role.ADMIN) {
      // ⚠️ PHẢI tự gọi .select() với ĐÚNG 1 cột giả trước khi buildMainSelect()
      // addSelect thêm 2 cột tổng hợp - nếu không, TypeORM mặc định SELECT
      // TOÀN BỘ cột customer.* (chưa từng gọi .select() lần nào), trộn lẫn
      // cột thô với cột SUM(CASE...) mà không có GROUP BY sẽ vi phạm
      // ONLY_FULL_GROUP_BY của MySQL (khác các nhánh Cá nhân/Phòng ban ở
      // trên - những nhánh đó ĐÃ tự gọi .select() cho cột GROUP BY trước).
      const totalMainRaw = await buildMainSelect(
        mainQb.clone().select('1', '_dummy'),
      ).getRawOne();

      const totalJoinedRaw = await buildJoinedSelect(
        this.customerRepo.createQueryBuilder('customer').select('1', '_dummy'),
      ).getRawOne();

      total = {
        totalCustomers: Number(totalMainRaw?.totalCustomers) || 0,
        closedCustomers: Number(totalMainRaw?.closedCustomers) || 0,
        joinedGroupCustomers: Number(totalJoinedRaw?.joinedGroupCustomers) || 0,
        cohortClosedCustomers: Number(totalMainRaw?.cohortClosedCustomers) || 0,
        cohortJoinedCustomers: Number(totalMainRaw?.cohortJoinedCustomers) || 0,
        cohortDepositedCustomers: Number(totalMainRaw?.cohortDepositedCustomers) || 0,
      };
    }

    return { period: { type: query.period, from, to }, personal, department, total };
  }

  // ═══════════════════════════ CHẤT LƯỢNG DATA (THEO STATUS) ═══════════════════════════

  /**
   * Báo cáo CHẤT LƯỢNG data (khác `getCustomerReport()` chỉ đếm SỐ LƯỢNG) -
   * với MỖI User/Phòng ban, đếm data đổ về trong kỳ (customer.createdAt,
   * cùng cột/quy ước UTC với `totalCustomers` ở getCustomerReport) BỊ CHIA
   * NHỎ theo `customer.status` HIỆN TẠI (không phải status lúc tạo - 1
   * khách tạo trong kỳ nhưng đã đổi status vẫn tính đúng theo status mới
   * nhất, phản ánh đúng "chất lượng data đã xử lý tới đâu"). Danh sách
   * status lấy động từ bảng `customer_statuses` (Admin tự CRUD được, xem
   * `customer-status.entity.ts`) - KHÔNG hardcode enum cũ.
   *
   * `byStatus` luôn đủ mặt TẤT CẢ status hiện có (kể cả = 0) để FE vẽ được
   * cột/chart nhất quán giữa các hàng, không phải tự đoán field nào tồn tại.
   */
  async getCustomerQualityReport(
    query: QueryReportDto,
    viewerId: number,
    viewerRole: string,
    scope?: string | null,
  ) {
    const { from, to, fromUtc, toUtc } = this.resolveRange(query);

    const statuses = await this.customerStatusRepo.find({ order: { sortOrder: 'ASC', id: 'ASC' } });
    const statusMeta = statuses.map((s) => ({ code: s.code, name: s.name, color: s.color }));
    const zeroByStatus = () =>
      Object.fromEntries(statuses.map((s) => [s.code, 0])) as Record<string, number>;

    const mainQb = this.customerRepo
      .createQueryBuilder('customer')
      .leftJoin('customer.salesUser', 'salesUser')
      .leftJoin('customer.department', 'department')
      .andWhere('customer.createdAt BETWEEN :createdFrom AND :createdTo', {
        createdFrom: fromUtc,
        createdTo: toUtc,
      });
    CustomerAccessHelper.applyViewFilter(mainQb, viewerId, viewerRole, scope);

    // ── Cá nhân ──
    const personalQb = mainQb
      .clone()
      .select('customer.salesUserId', 'userId')
      .addSelect('salesUser.name', 'userName')
      .addSelect('customer.status', 'status')
      .addSelect('COUNT(*)', 'count')
      .andWhere('customer.salesUserId IS NOT NULL')
      .groupBy('customer.salesUserId')
      .addGroupBy('salesUser.name')
      .addGroupBy('customer.status');

    if (scope === PermissionScope.OWN) {
      // Cùng lý do như getRevenueReport()/getCustomerReport(): mục "Cá nhân"
      // chỉ lộ số của chính mình, không phụ thuộc phạm vi "xem được" rộng
      // hơn của applyViewFilter cho scope='own'.
      personalQb.andWhere('customer.salesUserId = :selfId', { selfId: viewerId });
    }
    const personalRaw = await personalQb.getRawMany<{
      userId: string;
      userName: string | null;
      status: string;
      count: string;
    }>();
    const personal = await this.attachDepartment(
      this.pivotByStatus(personalRaw, 'userId', zeroByStatus, (r) => ({
        userId: Number(r.userId),
        userName: r.userName ?? '(Không rõ)',
      })),
    );

    // ── Phòng ban (scope='own' KHÔNG có mục này - thuần theo scope) ──
    let department: any[] | null = null;
    if (scope !== PermissionScope.OWN) {
      const departmentRaw = await mainQb
        .clone()
        .select('customer.departmentId', 'departmentId')
        .addSelect('department.name', 'departmentName')
        .addSelect('customer.status', 'status')
        .addSelect('COUNT(*)', 'count')
        .andWhere('customer.departmentId IS NOT NULL')
        .groupBy('customer.departmentId')
        .addGroupBy('department.name')
        .addGroupBy('customer.status')
        .getRawMany<{ departmentId: string; departmentName: string | null; status: string; count: string }>();
      department = this.pivotByStatus(departmentRaw, 'departmentId', zeroByStatus, (r) => ({
        departmentId: Number(r.departmentId),
        departmentName: r.departmentName ?? '(Không rõ)',
      }));
    }

    // ── Tổng tất cả (scope='all', hoặc Admin - ngoại lệ duy nhất) ──
    let total: { total: number; byStatus: Record<string, number> } | null = null;
    if (scope === PermissionScope.ALL || viewerRole === Role.ADMIN) {
      const totalRaw = await mainQb
        .clone()
        .select('customer.status', 'status')
        .addSelect('COUNT(*)', 'count')
        .groupBy('customer.status')
        .getRawMany<{ status: string; count: string }>();
      const byStatus = zeroByStatus();
      let totalCount = 0;
      for (const r of totalRaw) {
        const c = Number(r.count) || 0;
        if (r.status in byStatus) byStatus[r.status] = c;
        totalCount += c;
      }
      total = { total: totalCount, byStatus };
    }

    return { period: { type: query.period, from, to }, statuses: statusMeta, personal, department, total };
  }

  /**
   * Chuyển 1 mảng "phẳng" (mỗi dòng = 1 tổ hợp [khoá, status, count]) thành
   * 1 mảng "pivot" (mỗi dòng = 1 khoá, kèm object `byStatus` đủ mặt mọi
   * status). Dùng chung cho cả breakdown Cá nhân/Phòng ban ở
   * `getCustomerQualityReport()`.
   */
  private pivotByStatus(
    rows: { status: string; count: string }[],
    key: 'userId' | 'departmentId',
    zeroByStatus: () => Record<string, number>,
    pickIdentity: (row: any) => Record<string, any>,
  ) {
    const map = new Map<number, any>();
    for (const row of rows) {
      const k = Number((row as any)[key]);
      let entry = map.get(k);
      if (!entry) {
        entry = { ...pickIdentity(row), total: 0, byStatus: zeroByStatus() };
        map.set(k, entry);
      }
      const c = Number(row.count) || 0;
      if (row.status in entry.byStatus) entry.byStatus[row.status] = c;
      entry.total += c;
    }
    return Array.from(map.values()).sort((a, b) => b.total - a.total);
  }

  /**
   * Gộp 2 mảng raw (từ 2 query riêng - "main" có totalCustomers/closedCustomers,
   * "joined" có joinedGroupCustomers) theo chung 1 khoá (userId/departmentId)
   * thành 1 mảng duy nhất đủ cả 3 chỉ số. Dùng OUTER JOIN kiểu JS (Map) vì 1
   * người/phòng ban có thể xuất hiện ở bảng này mà không có ở bảng kia (vd có
   * khách mới nhập trong kỳ nhưng chưa ai join nhóm nào).
   */
  private mergeBreakdown(
    mainRows: any[],
    joinedRows: any[],
    key: 'userId' | 'departmentId',
    pickIdentity: (row: any) => Record<string, any>,
  ) {
    const map = new Map<number, any>();
    for (const row of mainRows) {
      map.set(Number(row[key]), {
        ...pickIdentity(row),
        totalCustomers: Number(row.totalCustomers) || 0,
        closedCustomers: Number(row.closedCustomers) || 0,
        joinedGroupCustomers: 0,
        cohortClosedCustomers: Number(row.cohortClosedCustomers) || 0,
        cohortJoinedCustomers: Number(row.cohortJoinedCustomers) || 0,
        cohortDepositedCustomers: Number(row.cohortDepositedCustomers) || 0,
      });
    }
    for (const row of joinedRows) {
      const k = Number(row[key]);
      const existing = map.get(k);
      const joinedCount = Number(row.joinedGroupCustomers) || 0;
      if (existing) {
        existing.joinedGroupCustomers = joinedCount;
      } else {
        map.set(k, {
          ...pickIdentity(row),
          totalCustomers: 0,
          closedCustomers: 0,
          joinedGroupCustomers: joinedCount,
          cohortClosedCustomers: 0,
          cohortJoinedCustomers: 0,
          cohortDepositedCustomers: 0,
        });
      }
    }
    return Array.from(map.values()).sort((a, b) => b.totalCustomers - a.totalCustomers);
  }
}