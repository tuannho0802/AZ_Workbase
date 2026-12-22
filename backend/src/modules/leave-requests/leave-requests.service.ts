import {
  Injectable,
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
  InternalServerErrorException,
  HttpException,
  Logger,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, In, IsNull, Not, MoreThanOrEqual, Brackets, SelectQueryBuilder } from 'typeorm';
import {
  LeaveRequest,
  LeaveStatus,
  LeaveDuration,
} from '../../database/entities/leave-request.entity';
import { LeaveRequestAttachment } from '../../database/entities/leave-request-attachment.entity';
import { User } from '../../database/entities/user.entity';
import { Department } from '../../database/entities/department.entity';
import { DepartmentManager } from '../../database/entities/department-manager.entity';
import { DepartmentManagerHelper } from '../departments/helpers/department-manager.helper';
import { Role } from '../../common/enums/role.enum';
import { PermissionScope } from '../../database/entities/role-permission.entity';
import { UploadsService } from '../uploads/uploads.service';
import { LeaveTypesService } from '../leave-types/leave-types.service';
import { AuditService } from '../audit/audit.service';
import { paginateByWeek } from '../../common/utils/week-window.util';
import { QueryLeaveRequestsDto } from './dto/query-leave-requests.dto';
import { QueryLeaveCalendarDto } from './dto/query-leave-calendar.dto';
import { toVnDateStr } from '../../common/utils/date-vn.util';

/**
 * PERMISSIONS.md mục 2.6 - ĐÃ ĐƯỢC GENERALIZE sang scope-based:
 *
 * Trước đây dùng bảng ELIGIBLE_APPROVER_ROLES cứng (4 role hệ thống). Giờ:
 * - Ai có permission `leave_requests.approve` với scope='all' -> duyệt được mọi đơn.
 * - Ai có permission `leave_requests.approve` với scope='department' -> chỉ duyệt
 *   đơn của nhân viên trong phòng ban mà họ là manager_user_id.
 * - Không có permission hoặc scope=null -> không duyệt được.
 *
 * Lối thoát hiểm: Role.ADMIN luôn bypass tuyệt đối (khớp với PermissionGuard).
 */
@Injectable()
export class LeaveRequestsService {
  private readonly logger = new Logger(LeaveRequestsService.name);

  constructor(
    @InjectRepository(LeaveRequest)
    private leaveRequestRepo: Repository<LeaveRequest>,

    @InjectRepository(User)
    private userRepo: Repository<User>,

    @InjectRepository(Department)
    private departmentRepo: Repository<Department>,

    @InjectRepository(LeaveRequestAttachment)
    private attachmentRepo: Repository<LeaveRequestAttachment>,

    private readonly uploadsService: UploadsService,
    // Đọc động isPaid/deductsAnnualBalance theo leaveType.code - thay hoàn
    // toàn so sánh cứng `leaveType === LeaveType.ANNUAL/SICK` cũ (giờ
    // leave_type là VARCHAR tự do, xem CreateLeaveTypes1781500000000).
    private readonly leaveTypesService: LeaveTypesService,
    // ⚠️ MỚI: trước đây module này KHÔNG ghi audit log chung (audit_logs) -
    // toàn bộ vòng đời đơn nghỉ phép (tạo/duyệt/từ chối/huỷ) hoàn toàn không
    // để lại dấu vết ở trang /audit-logs. AuditModule là @Global() nên chỉ
    // cần inject thẳng, không cần khai báo import ở leave-requests.module.ts.
    private readonly auditService: AuditService,
  ) {}

  /**
   * Kiểm tra `approverId` (role `approverRole`, scope `scope`) có được phép
   * duyệt/từ chối đơn của người thuộc `requesterDepartmentId` hay không.
   * Dùng chung cho cả approve() lẫn reject() (1 nguồn duy nhất).
   *
   * Thay thế hoàn toàn ELIGIBLE_APPROVER_ROLES cứng cũ:
   * - scope='all' hoặc Role.ADMIN -> duyệt mọi đơn.
   * - scope='department' -> duyệt được nếu THOẢ 1 TRONG 2:
   *     (a) approver là 1 trong các Manager/Assistant được gán quản lý phòng
   *         ban mà người xin nghỉ thuộc về (bảng `department_managers`, xem
   *         `DepartmentManagerHelper` - đã thay cho cột đơn
   *         `department.managerUserId` cũ, giờ 1 phòng ban có thể có NHIỀU
   *         người quản lý) - rule mặc định, ÁP DỤNG CHO MỌI ROLE người xin
   *         nghỉ kể cả Assistant nếu cùng phòng ban;
   *     (b) approver chính là `requesterLeaveApproverId` - NGOẠI LỆ gán tay
   *         (xem migration AddLeaveApproverOverrideToUsers1781700000000),
   *         dùng cho case người xin nghỉ KHÔNG cùng phòng ban với Manager
   *         nhưng về tổ chức vẫn phải báo cáo Manager đó.
   * - scope khác (null/own/undefined) -> không được duyệt.
   */
  /**
   * Người gửi có thể đã bị XOÁ CỨNG (requester_id = NULL, `requester` = null) -
   * khi đó đọc phòng ban/tên từ snapshot (`requester_snapshot_*`). User xoá MỀM
   * vẫn join được nhờ `withDeleted`.
   */
  private requesterDeptId(r: LeaveRequest): number | null {
    return r.requester?.departmentId ?? r.requesterSnapshotDepartmentId ?? null;
  }

  private requesterName(r: LeaveRequest): string {
    return r.requester?.name ?? r.requesterSnapshotName ?? `#${r.requesterSnapshotId ?? '?'}`;
  }

  /** Chặn thao tác cần tài khoản người gửi còn tồn tại (sửa/duyệt - có trừ/hoàn phép năm). */
  private assertRequesterExists(
    r: LeaveRequest,
    action: string,
  ): asserts r is LeaveRequest & { requesterId: number } {
    if (r.requesterId == null) {
      throw new BadRequestException(
        `Tài khoản người gửi đã bị xoá vĩnh viễn - không thể ${action} đơn này (đơn chỉ còn để xem lịch sử).`,
      );
    }
  }

  private async isEligibleApprover(
    requesterDepartmentId: number | null,
    approverId: number,
    approverRole: string,
    scope?: string | null,
    requesterLeaveApproverId?: number | null,
  ): Promise<boolean> {
    // Lối thoát hiểm tuyệt đối cho admin - không bao giờ bị khoá dù cấu hình sai
    if (approverRole === Role.ADMIN || scope === PermissionScope.ALL) {
      return true;
    }

    // scope='department' → approver phải là 1 trong các Manager/Assistant
    // được gán quản lý đúng phòng ban người xin nghỉ (bảng
    // department_managers), HOẶC ngoại lệ leave_approver_id gán riêng cho
    // người xin nghỉ đó.
    if (scope === PermissionScope.DEPARTMENT) {
      if (
        requesterLeaveApproverId != null &&
        requesterLeaveApproverId === approverId
      ) {
        return true;
      }
      if (requesterDepartmentId == null) return false;
      const departmentManagerRepo =
        this.departmentRepo.manager.getRepository(DepartmentManager);
      return DepartmentManagerHelper.isManagerOfDepartment(
        departmentManagerRepo,
        requesterDepartmentId,
        approverId,
      );
    }

    // scope=null/own hoặc bất kỳ giá trị khác → không được duyệt
    return false;
  }

  /**
   * Danh sách id phòng ban mà `managerId` đang được gán làm Manager/Assistant
   * quản lý (bảng `department_managers`, có thể nhiều hơn 1 phòng ban) - dùng
   * để lọc findPending()/findHistory() khi viewer là Manager.
   */
  private async getManagedDepartmentIds(managerId: number): Promise<number[]> {
    const departmentManagerRepo =
      this.departmentRepo.manager.getRepository(DepartmentManager);
    return DepartmentManagerHelper.getManagedDepartmentIds(
      departmentManagerRepo,
      managerId,
    );
  }

  /**
   * Validate cặp Period Hours (Optional) - khung giờ Từ - Đến trong ngày,
   * TÁCH BIỆT với `duration`/`totalDays`. Rule:
   * - Cả 2 đều rỗng/undefined/null -> hợp lệ (không dùng Period Hours).
   * - Chỉ có 1 trong 2 -> lỗi (phải khai đủ cặp).
   * - Có đủ cặp -> phải đúng định dạng HH:mm hoặc HH:mm:ss VÀ start < end.
   * Dùng chung cho cả create() lẫn update() (1 nguồn duy nhất).
   */
  private validatePeriodHours(
    periodStartTime?: string | null,
    periodEndTime?: string | null,
  ): void {
    const hasStart = periodStartTime !== undefined && periodStartTime !== null && periodStartTime !== '';
    const hasEnd = periodEndTime !== undefined && periodEndTime !== null && periodEndTime !== '';

    if (!hasStart && !hasEnd) {
      return;
    }

    if (hasStart !== hasEnd) {
      throw new BadRequestException(
        'Period Hours cần khai đủ cả Giờ bắt đầu và Giờ kết thúc, hoặc để trống cả hai',
      );
    }

    const timeRegex = /^([01]\d|2[0-3]):([0-5]\d)(:[0-5]\d)?$/;
    if (!timeRegex.test(periodStartTime as string) || !timeRegex.test(periodEndTime as string)) {
      throw new BadRequestException('Period Hours phải theo định dạng HH:mm (hoặc HH:mm:ss)');
    }

    if ((periodStartTime as string) >= (periodEndTime as string)) {
      throw new BadRequestException('Giờ bắt đầu (Period Hours) phải trước Giờ kết thúc');
    }
  }

  /** Khoảng nghỉ tối đa của 1 đơn (cột total_days là DECIMAL(4,1) - tối đa 999.9). */
  static readonly MAX_LEAVE_SPAN_DAYS = 366;

  /**
   * C-LEAVE-4 (audit 22/12/2026): `create()` nhận `dto: any` (không qua
   * ValidationPipe) nên ngày sai định dạng ra `Invalid Date` -> totalDays NaN
   * -> lỗi SQL 500; ngày không tồn tại (2026-02-30) bị JS tự dời sang tháng
   * sau. Chỉ nhận đúng 'YYYY-MM-DD' và phải là ngày có thật; trả Date ở mốc
   * 00:00 UTC (cùng mốc `new Date('YYYY-MM-DD')` cũ -> calculateDays không đổi).
   */
  private parseLeaveDate(value: unknown, label: string): Date {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
      throw new BadRequestException(`${label} phải theo định dạng YYYY-MM-DD`);
    }
    const d = new Date(`${value}T00:00:00Z`);
    if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== value) {
      throw new BadRequestException(`${label} không phải ngày hợp lệ`);
    }
    return d;
  }

  /**
   * C-LEAVE-4: `duration` phải là 1 giá trị enum; NỬA NGÀY chỉ áp dụng cho đơn
   * đúng 1 ngày - trước đây chọn khoảng 3 ngày + "Nửa ngày (Sáng)" vẫn lưu
   * được: calculateDays() tính 3 ngày CẢ NGÀY (trừ 3 ngày phép năm) nhưng bảng
   * chấm công đọc `duration` nên đánh dấu cả 3 ngày là X/2 (nửa ngày). Chặn
   * luôn khoảng quá dài làm tràn cột total_days DECIMAL(4,1) (lỗi SQL 500).
   */
  private assertDurationAndSpan(start: Date, end: Date, duration: unknown): void {
    if (!Object.values(LeaveDuration).includes(duration as LeaveDuration)) {
      throw new BadRequestException('Thời lượng nghỉ không hợp lệ');
    }
    const spanDays = Math.round((end.getTime() - start.getTime()) / 86_400_000) + 1;
    if (spanDays > LeaveRequestsService.MAX_LEAVE_SPAN_DAYS) {
      throw new BadRequestException(
        `Mỗi đơn nghỉ tối đa ${LeaveRequestsService.MAX_LEAVE_SPAN_DAYS} ngày, vui lòng tách thành nhiều đơn`,
      );
    }
    if (spanDays > 1 && duration !== LeaveDuration.FULL_DAY) {
      throw new BadRequestException('Nghỉ nửa ngày chỉ áp dụng cho đơn trong đúng 1 ngày');
    }
  }

  /**
   * C-LEAVE-2 (audit 22/12/2026): người có quyền duyệt (Manager quản lý
   * chính phòng ban mình, Assistant scope=all...) trước đây tự DUYỆT / SỬA
   * HỘ / ĐƯA VÀO THÙNG RÁC đơn của CHÍNH MÌNH được (isEligibleApprover() không
   * so người xử lý với người gửi) -> tự duyệt phép năm, tự kéo dài đơn đã
   * duyệt, tự hoàn phép đơn đã nghỉ. Admin giữ lối thoát hiểm như mọi nơi
   * khác trong file (không bao giờ bị khoá).
   */
  private assertNotOwnRequest(r: LeaveRequest, actorId: number, actorRole: string, action: string): void {
    if (actorRole === (Role.ADMIN as string)) return;
    if (r.requesterId != null && r.requesterId === actorId) {
      throw new ForbiddenException(`Bạn không thể ${action} đơn nghỉ phép của chính mình`);
    }
  }

  /**
   * Xoá object ảnh đính kèm trên B2 (best-effort) - BỎ QUA key vẫn đang được
   * đơn KHÁC tham chiếu. Key ảnh do presign đặt theo tên + loại phép + số thứ
   * tự + ngày (không ngẫu nhiên) nên 2 đơn cùng người/cùng loại/cùng ngày có
   * thể trỏ CÙNG 1 object: trước đây huỷ/xoá 1 đơn làm mất luôn ảnh (giấy
   * khám bệnh) của đơn còn lại (C-LEAVE-1b).
   */
  private async deleteAttachmentObjects(
    requestId: number,
    attachments: LeaveRequestAttachment[],
    context: string,
  ): Promise<void> {
    const keys = Array.from(new Set(attachments.map((a) => a.objectKey)));
    if (keys.length === 0) return;
    const stillUsed = new Set(
      ((await this.attachmentRepo.find({
        where: { objectKey: In(keys), leaveRequestId: Not(requestId) },
      })) ?? []).map((a) => a.objectKey),
    );
    await Promise.all(
      keys
        .filter((key) => !stillUsed.has(key))
        .map((key) =>
          this.uploadsService
            .deleteObject(this.uploadsService.leaveAttachmentsBucket, key)
            .catch((err) => this.logger.warn(`Không xoá được ảnh đính kèm khi ${context}: ${key}`, err)),
        ),
    );
  }

  /**
   * Đơn bổ sung (Nghỉ phép Bổ sung): startDate (ngày xin nghỉ) SỚM HƠN ngày
   * tạo đơn (hôm nay, so sánh chỉ theo ngày - bỏ giờ phút giây) => người
   * dùng đang tạo bù cho ngày đã qua (quên tạo trước). Chỉ gọi Ở create(),
   * KHÔNG gọi lại ở update() - xem comment ở `LeaveRequest.isSupplementary`.
   */
  computeIsSupplementary(startDate: Date | string, now: Date = new Date()): boolean {
    // TZ-LEAVE-01 (audit 14/12/2026): so theo NGÀY VN, không theo giờ máy
    // chủ. Trước đây `setHours(0,0,0,0)` chạy trên Vercel (TZ=UTC) nên từ
    // 00:00 đến 07:00 sáng giờ VN "hôm nay" vẫn là hôm qua -> đơn xin nghỉ
    // cho hôm qua tạo lúc sáng sớm KHÔNG bị đánh dấu bổ sung.
    return toVnDateStr(startDate) < toVnDateStr(now);
  }

  /**
   * Create new leave request
   * Validation: Balance check only (KHÔNG còn conflict/overlap check - xem
   * comment "BYPASS" bên trong)
   */
  async create(dto: any, requesterId: number) {
    // 0. Validate leaveType tồn tại trong `leave_types` - cột leave_type giờ
    // VARCHAR tự do (không còn ENUM tự chặn ở tầng DB như trước), PHẢI
    // validate ở đây trước khi tạo đơn.
    const leaveType = await this.leaveTypesService.assertExists(dto.leaveType);

    // 1. Validate dates (C-LEAVE-4: đúng 'YYYY-MM-DD', ngày có thật)
    const startDate = this.parseLeaveDate(dto.startDate, 'Ngày bắt đầu');
    const endDate = this.parseLeaveDate(dto.endDate, 'Ngày kết thúc');

    if (startDate > endDate) {
      throw new BadRequestException(
        'Ngày bắt đầu không được sau ngày kết thúc',
      );
    }

    // Không gửi duration = cả ngày (giống DEFAULT của cột). Trước đây
    // `undefined` lọt vào calculateDays() -> đơn 1 ngày bị tính 0.5 ngày
    // trong khi cột lưu full_day.
    const duration: LeaveDuration = dto.duration ?? LeaveDuration.FULL_DAY;
    this.assertDurationAndSpan(startDate, endDate, duration);

    // 2. Calculate total days
    const totalDays = this.calculateDays(startDate, endDate, duration);

    // 2b. Validate Period Hours (Optional) - xem validatePeriodHours() để
    // biết rule đầy đủ. KHÔNG ảnh hưởng totalDays.
    this.validatePeriodHours(dto.periodStartTime, dto.periodEndTime);

    // 3. ⚠️ BYPASS theo yêu cầu chủ dự án (22/9): TRƯỚC ĐÂY chặn "Bạn đã có
    // đơn nghỉ trong khoảng thời gian này" khi đơn mới overlap ngày với BẤT
    // KỲ đơn PENDING/APPROVED nào đã có của cùng người (kể cả khác loại phép
    // - vd đã có đơn "Không lương" cả tháng, không tạo được đơn "Gặp khách"
    // ngày bất kỳ trong tháng đó dù không xung đột thực tế về nghiệp vụ).
    // Chủ dự án xác nhận đây không phải rule mong muốn -> bỏ hẳn việc chặn
    // tạo đơn theo overlap ngày. Không xoá hẳn dữ liệu lịch sử/logic tính
    // ngày (`calculateDays()`) - chỉ bỏ bước validate này. Nếu sau này cần
    // bật lại, xem lịch sử git của khối code này (đã có sẵn logic phân biệt
    // half_day/full_day đúng, chỉ cần gọi lại).

    // 4. Check balance (loại phép có deductsAnnualBalance=true, mặc định
    // đúng 2 code cũ 'annual'/'sick' - xem seed CreateLeaveTypes1781500000000)
    if (leaveType.deductsAnnualBalance) {
      const user = await this.userRepo.findOne({ where: { id: requesterId } });

      if (!user) {
        throw new NotFoundException('User not found');
      }

      if (user.annualLeaveBalance < totalDays) {
        throw new BadRequestException(
          `Không đủ phép năm. Còn lại: ${user.annualLeaveBalance} ngày, cần: ${totalDays} ngày`,
        );
      }
    }

    // 5. Validate + lưu ảnh đính kèm (nếu có) - dto.attachmentKeys là mảng
    // object key đã PUT thẳng lên B2 qua POST /leave-requests/attachments/presign
    const attachmentKeys: string[] = Array.isArray(dto.attachmentKeys)
      ? Array.from(new Set<string>(dto.attachmentKeys))
      : [];
    // C-LEAVE-1 (audit 22/12/2026): CHỈ nhận key trong namespace của CHÍNH
    // người tạo đơn (`leave-attachments/{requesterId}/`, đúng prefix mà
    // presign cấp). Trước đây nhận mọi key: key ảnh đặt theo tên NV + loại
    // phép + số thứ tự + ngày (đoán được) -> gắn ảnh (giấy khám bệnh) của
    // người khác vào đơn của mình rồi xem qua /attachment-urls (nhánh chủ
    // đơn), hoặc huỷ đơn để xoá luôn object của người khác trên B2.
    const ownPrefix = `leave-attachments/${requesterId}/`;
    if (
      attachmentKeys.some(
        (k) => typeof k !== 'string' || !k.startsWith(ownPrefix) || k.includes('..'),
      )
    ) {
      throw new BadRequestException('Ảnh đính kèm không hợp lệ');
    }
    if (attachmentKeys.length > 0) {
      // [BUG-FIX S9] (gộp với C-LEAVE-1): key CHƯA gắn với đơn nào. Key do
      // presign cấp đã có hậu tố ngẫu nhiên nên đơn mới không bao giờ cần dùng
      // lại key của đơn cũ; nhận lại key cũ = 2 đơn trỏ cùng 1 object.
      const alreadyLinked =
        (await this.attachmentRepo.find({
          where: { objectKey: In(attachmentKeys) },
        })) ?? [];
      if (alreadyLinked.length > 0) {
        throw new BadRequestException(
          'Ảnh đính kèm đã thuộc một đơn khác, vui lòng tải lại ảnh',
        );
      }
      const limits = await this.uploadsService.getLimits();
      if (attachmentKeys.length > limits.leaveAttachmentMaxCount) {
        throw new BadRequestException(
          `Tối đa ${limits.leaveAttachmentMaxCount} ảnh đính kèm / đơn`,
        );
      }
      // Kiểm tra dung lượng thật từng ảnh trên B2 - làm TUẦN TỰ (không
      // Promise.all) để dừng ngay + xoá đúng ảnh vi phạm khi gặp lỗi đầu
      // tiên, tránh xoá nhầm/rối trạng thái khi nhiều ảnh cùng lỗi song song.
      for (const key of attachmentKeys) {
        await this.uploadsService.assertUploadedSizeWithinLimit(
          this.uploadsService.leaveAttachmentsBucket,
          key,
          limits.leaveAttachmentMaxSizeKb,
        );
      }
    }

    // 6. Create request
    const leaveRequest = this.leaveRequestRepo.create({
      requesterId,
      leaveType: dto.leaveType,
      startDate,
      endDate,
      duration,
      totalDays,
      reason: dto.reason,
      status: LeaveStatus.PENDING,
      // Period Hours (Optional) - undefined/'' đều chuẩn hoá về null, tránh
      // ghi chuỗi rỗng xuống cột TIME.
      periodStartTime: dto.periodStartTime || null,
      periodEndTime: dto.periodEndTime || null,
      // Đơn bổ sung - xem computeIsSupplementary()
      isSupplementary: this.computeIsSupplementary(startDate),
    });

    const saved = await this.leaveRequestRepo.save(leaveRequest);

    if (attachmentKeys.length > 0) {
      const rows = attachmentKeys.map((objectKey) =>
        this.attachmentRepo.create({ leaveRequestId: saved.id, objectKey }),
      );
      await this.attachmentRepo.save(rows);
    }

    this.auditService.logActionAsync(
      requesterId,
      'CREATE_LEAVE_REQUEST',
      'leave_request',
      saved.id,
      null,
      {
        leaveType: leaveType.name,
        startDate: dto.startDate,
        endDate: dto.endDate,
        totalDays: saved.totalDays,
        reason: saved.reason,
        periodStartTime: saved.periodStartTime,
        periodEndTime: saved.periodEndTime,
      },
    );

    return saved;
  }

  /**
   * Sửa 1 đơn nghỉ phép ĐÃ TỒN TẠI (PENDING hoặc APPROVED) - phục vụ trường
   * hợp User báo lỡ set sai ngày sau khi đã gửi (hoặc đã được duyệt rồi).
   * CHỈ người có quyền `leave_requests.edit` (không phải chính requester -
   * đây là hành động QUẢN TRỊ "sửa hộ", khác hẳn `cancel()` vốn do chính chủ
   * tự huỷ đơn của mình) mới gọi được, theo đúng rule role-cặp
   * `isEligibleApprover` (mirror approve()/reject(): admin=all, hoặc
   * Manager/Assistant quản lý đúng phòng ban requester / được gán
   * `leave_approver_id` riêng).
   *
   * Field cho sửa: `leaveType`/`startDate`/`endDate`/`duration`/`reason` -
   * TẤT CẢ optional, chỉ đổi field nào thực sự có mặt trong dto (partial
   * update, giống pattern PATCH thông thường trong repo). Không cho sửa đơn
   * đã CANCELLED/REJECTED (đơn đã đóng - muốn đổi thì tạo đơn mới), chỉ
   * PENDING/APPROVED.
   *
   * ⚠️ KHÔNG check overlap/conflict khi sửa - đối xứng với `create()` đã
   * bypass theo yêu cầu chủ dự án 22/9 (xem comment "BYPASS" ở create()).
   *
   * ⚠️ QUAN TRỌNG - cân bằng lại `annualLeaveBalance` nếu đơn đang
   * APPROVED: `approve()` đã trừ `totalDays` CŨ vào balance rồi (nếu loại
   * phép cũ `deductsAnnualBalance`) - sửa ngày/loại phép ở đây làm
   * `totalDays` đổi, nên phải HOÀN lại đúng số cũ trước, rồi TRỪ lại đúng số
   * MỚI (nếu loại phép mới cũng `deductsAnnualBalance`), tránh lệch số dư
   * phép năm vĩnh viễn. Đơn đang PENDING thì `approve()` chưa từng chạy nên
   * chưa đụng balance - không cần hoàn/trừ gì ở bước này.
   */
  async update(
    requestId: number,
    dto: {
      leaveType?: string;
      startDate?: string;
      endDate?: string;
      duration?: LeaveDuration;
      reason?: string;
      // Period Hours (Optional) - truyền '' hoặc null để xoá cặp giờ đã có.
      periodStartTime?: string | null;
      periodEndTime?: string | null;
    },
    editorId: number,
    editorRole: string,
    scope?: string | null,
  ) {
    const request = await this.leaveRequestRepo.findOne({
      where: { id: requestId },
      relations: ['requester'],
      withDeleted: true, // giữ người gửi đã bị xoá mềm (tránh request.requester = undefined)
    });

    if (!request) {
      throw new NotFoundException('Không tìm thấy đơn nghỉ phép');
    }
    this.assertRequesterExists(request, 'sửa');

    if (
      request.status !== LeaveStatus.PENDING &&
      request.status !== LeaveStatus.APPROVED
    ) {
      throw new BadRequestException(
        'Chỉ sửa được đơn đang Chờ duyệt hoặc Đã duyệt',
      );
    }

    const allowed = await this.isEligibleApprover(
      this.requesterDeptId(request),
      editorId,
      editorRole,
      scope,
      request.requester?.leaveApproverId ?? null,
    );
    if (!allowed) {
      throw new ForbiddenException(
        'Bạn không có quyền sửa đơn nghỉ phép của người này',
      );
    }
    this.assertNotOwnRequest(request, editorId, editorRole, 'tự sửa hộ');

    // Loại phép cũ (trước khi sửa) - cần để hoàn balance đúng nếu đơn đang
    // APPROVED. Đọc động qua LeaveTypesService (không so sánh cứng), đúng
    // pattern approve() - coi như false nếu loại phép đã bị xoá (hiếm).
    const oldLeaveType = await this.leaveTypesService.getByCode(
      request.leaveType,
    );
    const oldTotalDays = request.totalDays;

    let newLeaveTypeCode = request.leaveType;
    let newLeaveTypeRow = oldLeaveType;
    if (dto.leaveType !== undefined && dto.leaveType !== request.leaveType) {
      newLeaveTypeRow = await this.leaveTypesService.assertExists(
        dto.leaveType,
      );
      newLeaveTypeCode = dto.leaveType;
    }

    // ⚠️ new Date(...) LUÔN BỌC CẢ 2 NHÁNH (kể cả khi giữ nguyên giá trị cũ) -
    // request.startDate/endDate lấy từ TypeORM cho cột `date` có thể trả về
    // dạng khác Date instance tuỳ driver, `calculateDays()` bên dưới gọi
    // thẳng `.getTime()` nên phải chuẩn hoá chắc chắn là Date ở cả 2 nhánh.
    // C-LEAVE-4: ngày MỚI do client gửi phải đúng 'YYYY-MM-DD' (dto `any`,
    // không qua ValidationPipe); ngày cũ đọc từ DB giữ cách chuẩn hoá cũ.
    const newStartDate =
      dto.startDate !== undefined
        ? this.parseLeaveDate(dto.startDate, 'Ngày bắt đầu')
        : new Date(request.startDate);
    const newEndDate =
      dto.endDate !== undefined
        ? this.parseLeaveDate(dto.endDate, 'Ngày kết thúc')
        : new Date(request.endDate);
    const newDuration = dto.duration ?? request.duration;

    if (newStartDate > newEndDate) {
      throw new BadRequestException(
        'Ngày bắt đầu không được sau ngày kết thúc',
      );
    }
    this.assertDurationAndSpan(newStartDate, newEndDate, newDuration);

    const newTotalDays = this.calculateDays(
      newStartDate,
      newEndDate,
      newDuration,
    );

    // Period Hours (Optional) - chỉ field nào THỰC SỰ có mặt trong dto mới
    // đổi (partial update, giống các field khác ở update()); field không có
    // trong dto giữ nguyên giá trị cũ. Chuẩn hoá '' về null (cách để FE xoá
    // cặp giờ đã lưu).
    const newPeriodStartTime =
      dto.periodStartTime !== undefined ? dto.periodStartTime || null : request.periodStartTime;
    const newPeriodEndTime =
      dto.periodEndTime !== undefined ? dto.periodEndTime || null : request.periodEndTime;
    this.validatePeriodHours(newPeriodStartTime, newPeriodEndTime);

    // Cân bằng lại phép năm - CHỈ áp dụng khi đơn đang APPROVED (xem JSDoc).
    //
    // LR-RACE-04 (audit 14/12/2026): trước đây hoàn phép cũ -> đọc số dư ->
    // trừ phép mới -> save, không khoá gì; 2 lần sửa cùng lúc (hoặc sửa đúng
    // lúc đơn bị đưa vào thùng rác) có thể hoàn/trừ 2 lần. Giờ:
    //   1. Kiểm tra đủ phép TRƯỚC, không đụng DB (số dư khả dụng = số dư
    //      hiện tại + phần sẽ được hoàn).
    //   2. Ghi đơn bằng UPDATE có điều kiện trên đúng trạng thái/loại phép/
    //      số ngày đã đọc - request thua (affected=0) nhận 409, không đụng
    //      số dư.
    //   3. Chỉ request thắng mới hoàn/trừ phép.
    const wasApproved = request.status === LeaveStatus.APPROVED;
    const refundOld = wasApproved && !!oldLeaveType?.deductsAnnualBalance;
    const deductNew = wasApproved && !!newLeaveTypeRow?.deductsAnnualBalance;
    if (deductNew) {
      const user = await this.userRepo.findOne({
        where: { id: request.requesterId },
      });
      if (!user) {
        throw new NotFoundException('User not found');
      }
      const available =
        Number(user.annualLeaveBalance) + (refundOld ? Number(oldTotalDays) : 0);
      if (available < newTotalDays) {
        throw new BadRequestException(
          `Không đủ phép năm để sửa đơn. Còn lại: ${available} ngày, cần: ${newTotalDays} ngày`,
        );
      }
    }

    const before = {
      status: request.status,
      leaveType: request.leaveType,
      startDate: request.startDate,
      endDate: request.endDate,
      duration: request.duration,
      totalDays: request.totalDays,
      reason: request.reason,
      periodStartTime: request.periodStartTime,
      periodEndTime: request.periodEndTime,
    };

    request.leaveType = newLeaveTypeCode;
    request.startDate = newStartDate;
    request.endDate = newEndDate;
    request.duration = newDuration;
    request.totalDays = newTotalDays;
    request.periodStartTime = newPeriodStartTime;
    request.periodEndTime = newPeriodEndTime;
    if (dto.reason !== undefined) {
      request.reason = dto.reason;
    }

    const claim = await this.leaveRequestRepo.update(
      {
        id: requestId,
        status: before.status,
        leaveType: before.leaveType,
        totalDays: before.totalDays,
        cancelledAt: IsNull(),
      },
      {
        leaveType: request.leaveType,
        startDate: request.startDate,
        endDate: request.endDate,
        duration: request.duration,
        totalDays: request.totalDays,
        periodStartTime: request.periodStartTime,
        periodEndTime: request.periodEndTime,
        reason: request.reason,
      },
    );
    if (!claim?.affected) {
      throw new ConflictException(
        'Đơn vừa được thay đổi bởi thao tác khác, vui lòng tải lại trang',
      );
    }

    if (refundOld) {
      await this.userRepo.increment(
        { id: request.requesterId },
        'annualLeaveBalance',
        oldTotalDays,
      );
    }
    if (deductNew) {
      await this.userRepo.decrement(
        { id: request.requesterId },
        'annualLeaveBalance',
        newTotalDays,
      );
    }

    const saved = request;

    this.auditService.logActionAsync(
      editorId,
      'EDIT_LEAVE_REQUEST',
      'leave_request',
      saved.id,
      before,
      {
        leaveType: saved.leaveType,
        startDate: saved.startDate,
        endDate: saved.endDate,
        duration: saved.duration,
        totalDays: saved.totalDays,
        reason: saved.reason,
        periodStartTime: saved.periodStartTime,
        periodEndTime: saved.periodEndTime,
      },
    );

    return saved;
  }

  /**
   * Ký Presigned GET URL (TTL 10 phút) cho toàn bộ ảnh đính kèm của 1 đơn -
   * chỉ cho phép CHỦ ĐƠN hoặc người có quyền duyệt/xem đúng scope (giống
   * hệt rule `isEligibleApprover` dùng cho approve/reject, CỘNG THÊM
   * trường hợp chính chủ dù họ không có `leave_requests.view/approve`).
   */
  async getAttachmentViewUrls(
    requestId: number,
    viewerId: number,
    viewerRole: string,
    scope?: string | null,
  ): Promise<{ id: number; key: string; url: string }[]> {
    const request = await this.leaveRequestRepo.findOne({
      where: { id: requestId },
      relations: ['requester', 'attachments'],
      withDeleted: true, // giữ người gửi đã bị xoá mềm (tránh request.requester = undefined)
    });
    if (!request) {
      throw new NotFoundException('Không tìm thấy đơn nghỉ phép');
    }

    const isOwner = request.requesterId === viewerId;
    const canApproveOrView =
      viewerRole === Role.ADMIN ||
      scope === PermissionScope.ALL ||
      (await this.isEligibleApprover(
        this.requesterDeptId(request),
        viewerId,
        viewerRole,
        scope,
        request.requester?.leaveApproverId ?? null,
      ));

    if (!isOwner && !canApproveOrView) {
      throw new ForbiddenException(
        'Bạn không có quyền xem ảnh đính kèm của đơn này',
      );
    }

    return Promise.all(
      (request.attachments || []).map(async (a) => ({
        id: a.id,
        // objectKey thô trên B2 - trả thêm để FE build cacheKey CHUNG với
        // storage-img (buildImageCacheKey('leave-attachments', key)), tránh
        // cache trùng 2 bản cho cùng 1 ảnh đính kèm (trước đây FE tự cache
        // theo `id` - đúng nhưng KHÔNG khớp key mà storage-img dùng, nên
        // cùng 1 ảnh bị tải + lưu 2 lần khác nhau).
        key: a.objectKey,
        url: await this.uploadsService.signAttachmentGetUrl(a.objectKey),
      })),
    );
  }

  /** Trần khoảng ngày của GET /approved-range (bảng chấm công xem theo THÁNG). */
  static readonly APPROVED_RANGE_MAX_DAYS = 62;

  /**
   * Lấy các đơn nghỉ phép ĐÃ DUYỆT có khoảng ngày giao với [from, to].
   * Dùng để dựng bảng "Tổng hợp chấm công" theo tháng (đánh dấu X/2, KL...).
   *
   * KHÔNG lọc theo role/cấp bậc (khác findHistory/findPending): bảng tổng
   * hợp hiển thị TOÀN BỘ nhân viên trả về từ useUsersList() (không lọc role),
   * và getAttendanceSummary() cũng không lọc role. Nếu áp lại logic "chỉ thấy
   * cấp dưới" ở đây (bản cũ dùng getSubordinateRoles), người xem sẽ bị thiếu
   * dấu nghỉ phép (X/2, KL, P) cho chính role của họ và các role cao hơn -
   * vd Admin xem bảng sẽ không thấy đơn nghỉ đã duyệt của chính "Admin" hay
   * của Manager cùng cấp/khác nhánh, dù dòng nhân viên đó vẫn hiện trên bảng.
   */
  async findApprovedInRange(from: string, to: string) {
    // C-LEAVE-6 (audit 22/12/2026): route không phân quyền theo người xem và
    // không giới hạn khoảng -> from=1900-01-01&to=2100-12-31 kéo TOÀN BỘ đơn
    // đã duyệt + thông tin người gửi của cả công ty trong 1 request.
    const fromMs = Date.parse(`${from}T00:00:00Z`);
    const toMs = Date.parse(`${to}T00:00:00Z`);
    if (Number.isNaN(fromMs) || Number.isNaN(toMs) || toMs < fromMs) {
      throw new BadRequestException('Khoảng ngày không hợp lệ (to phải >= from).');
    }
    if (Math.round((toMs - fromMs) / 86_400_000) + 1 > LeaveRequestsService.APPROVED_RANGE_MAX_DAYS) {
      throw new BadRequestException(
        `Khoảng xem tối đa ${LeaveRequestsService.APPROVED_RANGE_MAX_DAYS} ngày.`,
      );
    }
    return (
      this.leaveRequestRepo
        .createQueryBuilder('leave')
        // User (người gửi / người duyệt) bị XOÁ MỀM vẫn phải join được, nếu không requester = null làm FE crash.
        .withDeleted()
        .leftJoinAndSelect('leave.requester', 'requester')
        .leftJoinAndSelect('requester.department', 'department')
        .where('leave.status = :status', { status: LeaveStatus.APPROVED })
        // Giao khoảng ngày: đơn nghỉ có startDate <= to AND endDate >= from
        .andWhere('leave.startDate <= :to', { to })
        .andWhere('leave.endDate >= :from', { from })
        .orderBy('leave.startDate', 'ASC')
        .getMany()
    );
  }

  /**
   * Get requests for the current user (My Leave Requests)
   */
  async findAll(userId: number) {
    // Đổi từ repo.find({relations}) sang QueryBuilder - cần
    // loadRelationCountAndMap() để đếm `attachmentCount` (KHÔNG load full
    // attachments, chỉ 1 câu COUNT phụ, tránh N+1 kiểu load hết rồi đếm
    // length ở JS). Giữ nguyên đúng field/order/where như bản cũ.
    return this.leaveRequestRepo
      .createQueryBuilder('leave')
      // User (người gửi / người duyệt) bị XOÁ MỀM vẫn phải join được, nếu không requester = null làm FE crash.
      .withDeleted()
      .leftJoinAndSelect('leave.requester', 'requester')
      .leftJoinAndSelect('leave.approver', 'approver')
      .loadRelationCountAndMap('leave.attachmentCount', 'leave.attachments')
      .where('leave.requesterId = :userId', { userId })
      .orderBy('leave.createdAt', 'DESC')
      .getMany();
  }

  /**
   * Danh sách đơn đang chờ duyệt MÀ VIEWER CÓ QUYỀN DUYỆT - theo scope.
   */
  async findPending(
    viewerId: number,
    viewerRole: string,
    scope?: string | null,
  ) {
    // Thuần theo scope từ role_permissions - không fallback cứng theo Role.
    const isDeptScope = scope === PermissionScope.DEPARTMENT;
    const isAllScope = scope === PermissionScope.ALL;

    if (viewerRole !== Role.ADMIN && !isAllScope && !isDeptScope) return [];

    const query = this.leaveRequestRepo
      .createQueryBuilder('leave')
      // User (người gửi / người duyệt) bị XOÁ MỀM vẫn phải join được, nếu không requester = null làm FE crash.
      .withDeleted()
      .leftJoinAndSelect('leave.requester', 'requester')
      .leftJoinAndSelect('requester.department', 'department')
      // Đếm số ảnh đính kèm ngay trong list - xem comment ở
      // `LeaveRequest.attachmentCount` (entity) - FE hiện số lượng ở nút
      // "Đính kèm" mà không cần bấm vào từng đơn.
      .loadRelationCountAndMap('leave.attachmentCount', 'leave.attachments')
      .where('leave.status = :status', { status: LeaveStatus.PENDING });

    await this.applyApproverScope(query, viewerId, viewerRole, scope);

    return query.orderBy('leave.createdAt', 'DESC').getMany();
  }

  /**
   * Người xem có phạm vi duyệt/xem hợp lệ không (Admin luôn có; còn lại cần
   * scope 'all' hoặc 'department' từ role_permissions). false -> list rỗng.
   */
  hasApproverScope(viewerRole: string, scope?: string | null): boolean {
    return (
      viewerRole === Role.ADMIN ||
      scope === PermissionScope.ALL ||
      scope === PermissionScope.DEPARTMENT
    );
  }

  /**
   * Thu hẹp query theo phạm vi của người xem - NGUỒN DUY NHẤT cho
   * findPending()/findHistory()/*Paged()/countPending() (trước đây chép 2 bản).
   * Admin/scope='all' -> không lọc. scope='department' -> phòng ban đang quản
   * lý HOẶC requester gán riêng `leaveApproverId = viewerId` (đối xứng với
   * isEligibleApprover(): Manager không quản lý phòng ban nào nhưng có ngoại
   * lệ gán riêng vẫn phải thấy). Cần alias `requester` đã join sẵn.
   */
  async applyApproverScope(
    query: SelectQueryBuilder<LeaveRequest>,
    viewerId: number,
    viewerRole: string,
    scope?: string | null,
  ): Promise<void> {
    const isAll = scope === PermissionScope.ALL;
    const isDept = scope === PermissionScope.DEPARTMENT;
    if (viewerRole === Role.ADMIN || isAll || !isDept) return;

    const managedIds = await this.getManagedDepartmentIds(viewerId);
    if (managedIds.length === 0) {
      query.andWhere('requester.leaveApproverId = :viewerId', { viewerId });
    } else {
      query.andWhere(
        new Brackets((qb) => {
          // COALESCE: người gửi đã bị xoá cứng (requester NULL) -> dùng phòng ban snapshot.
          qb.where('COALESCE(requester.departmentId, leave.requesterSnapshotDepartmentId) IN (:...deptIds)', {
            deptIds: managedIds,
          }).orWhere('requester.leaveApproverId = :viewerId', { viewerId });
        }),
      );
    }
  }

  /**
   * BẢN ĐỐI XỨNG của applyApproverScope() cho query trên bảng `users` (alias
   * `user`) - dùng để đếm QUÂN SỐ trong phạm vi người xem ở tab Thống kê. PHẢI
   * giữ đúng cùng rule với applyApproverScope(): thay đổi 1 nơi thì sửa cả 2.
   */
  async applyApproverScopeToUsers(
    query: SelectQueryBuilder<User>,
    viewerId: number,
    viewerRole: string,
    scope?: string | null,
  ): Promise<void> {
    const isAll = scope === PermissionScope.ALL;
    const isDept = scope === PermissionScope.DEPARTMENT;
    if (viewerRole === Role.ADMIN || isAll || !isDept) return;

    const managedIds = await this.getManagedDepartmentIds(viewerId);
    if (managedIds.length === 0) {
      query.andWhere('user.leaveApproverId = :scopeViewerId', { scopeViewerId: viewerId });
    } else {
      query.andWhere(
        new Brackets((qb) => {
          qb.where('user.departmentId IN (:...scopeDeptIds)', {
            scopeDeptIds: managedIds,
          }).orWhere('user.leaveApproverId = :scopeViewerId', { scopeViewerId: viewerId });
        }),
      );
    }
  }

  /** Escape % _ \ để search người dùng gõ không bị hiểu thành wildcard LIKE. */
  private likeTerm(raw: string): string {
    return '%' + raw.trim().replace(/[\\%_]/g, (c) => '\\' + c) + '%';
  }

  /**
   * Áp bộ lọc của UI (search/phòng ban/loại phép/trạng thái/khoảng ngày) lên
   * query - chạy ở SERVER vì client chỉ còn giữ 1 tuần/lần (lazy), không thể
   * lọc trên toàn bộ dữ liệu nữa. `includeRequester`: true ở pending/history
   * (search cả tên/email người gửi + lọc phòng ban), false ở "đơn của tôi".
   */
  private applyListFilters(
    query: SelectQueryBuilder<LeaveRequest>,
    q: QueryLeaveRequestsDto,
    opts: { includeRequester: boolean; allowedStatuses?: LeaveStatus[] },
  ): void {
    if (q.search?.trim()) {
      const like = this.likeTerm(q.search);
      if (opts.includeRequester) {
        query.andWhere(
          new Brackets((qb) => {
            qb.where('requester.name LIKE :like', { like })
              .orWhere('requester.email LIKE :like', { like })
              // Người gửi đã bị xoá cứng: tìm theo tên/email snapshot.
              .orWhere('leave.requesterSnapshotName LIKE :like', { like })
              .orWhere('leave.requesterSnapshotEmail LIKE :like', { like })
              .orWhere('leave.reason LIKE :like', { like });
          }),
        );
      } else {
        query.andWhere('leave.reason LIKE :like', { like });
      }
    }
    if (opts.includeRequester && q.departmentId) {
      query.andWhere('COALESCE(requester.departmentId, leave.requesterSnapshotDepartmentId) = :filterDeptId', {
        filterDeptId: q.departmentId,
      });
    }
    if (q.leaveType) {
      query.andWhere('leave.leaveType = :filterLeaveType', { filterLeaveType: q.leaveType });
    }
    if (q.status && (!opts.allowedStatuses || opts.allowedStatuses.includes(q.status as LeaveStatus))) {
      query.andWhere('leave.status = :filterStatus', { filterStatus: q.status });
    }
    // Giao khoảng: startDate <= toDate AND endDate >= fromDate (khớp overlap cũ ở FE).
    if (q.toDate) query.andWhere('leave.startDate <= :filterTo', { filterTo: q.toDate });
    if (q.fromDate) query.andWhere('leave.endDate >= :filterFrom', { filterFrom: q.fromDate });
  }

  /** Chạy week-mode 2 pha trên query đã áp scope + filter; đóng gói response như audit-logs. */
  private async runWeekMode(query: SelectQueryBuilder<LeaveRequest>, q: QueryLeaveRequestsDto) {
    const page = q.page ?? 1;
    const weeksPerPage = q.weeksPerPage ?? 4;
    // orderBy đặt TRƯỚC: pha 1 của paginateByWeek tự reset orderBy trên bản clone,
    // pha 2 (lấy bản ghi 1 tuần) cần thứ tự ngày TẠO mới nhất -> cũ nhất.
    query.orderBy('leave.createdAt', 'DESC').addOrderBy('leave.id', 'DESC');
    const r = await paginateByWeek(query, {
      // ⚠️ Alias 'leave' TRÙNG từ khoá dành riêng của MySQL (LEAVE). TypeORM tự
      // đặt backtick cho `leave.status`... (cột có metadata) nhưng để NGUYÊN
      // chuỗi raw `leave.week_start` (cột generated không map vào entity) ->
      // MySQL báo lỗi cú pháp. Bọc backtick thủ công (đã xác nhận bằng getQuery()).
      weekExpr: '`leave`.`week_start`',
      page,
      weeksPerPage,
      weekStart: q.weekStart,
      weekPage: q.weekPage,
      weekLimit: q.weekLimit,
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

  private emptyWeekModeResponse(q: QueryLeaveRequestsDto) {
    const weeksPerPage = q.weeksPerPage ?? 4;
    return {
      data: [],
      total: 0,
      page: q.page ?? 1,
      limit: weeksPerPage,
      totalPages: 0,
      weeks: [],
      totalWeeks: 0,
      weeksPerPage,
    };
  }

  /** "Đơn của tôi" - week-mode (thay findAll() cho trang /nghi-phep). */
  async findMinePaged(userId: number, q: QueryLeaveRequestsDto) {
    const query = this.leaveRequestRepo
      .createQueryBuilder('leave')
      // User (người gửi / người duyệt) bị XOÁ MỀM vẫn phải join được, nếu không requester = null làm FE crash.
      .withDeleted()
      .leftJoinAndSelect('leave.requester', 'requester')
      .leftJoinAndSelect('leave.approver', 'approver')
      .loadRelationCountAndMap('leave.attachmentCount', 'leave.attachments')
      .where('leave.requesterId = :userId', { userId });
    this.applyListFilters(query, q, { includeRequester: false });
    return this.runWeekMode(query, q);
  }

  // ── LỊCH THÁNG (không phân trang, 1 khoảng ngày của lưới lịch) ─────────────
  /** Tối đa số ngày 1 lần xem lịch (lưới 6 tuần = 42 ngày + dư). */
  private static readonly CALENDAR_MAX_DAYS = 45;
  /** Chốt chặn số đơn trả về 1 lần (1 tháng của cả công ty vẫn nhỏ hơn nhiều). */
  private static readonly CALENDAR_MAX_ROWS = 1500;

  private assertCalendarRange(q: QueryLeaveCalendarDto): void {
    const from = Date.parse(`${q.fromDate}T00:00:00Z`);
    const to = Date.parse(`${q.toDate}T00:00:00Z`);
    if (Number.isNaN(from) || Number.isNaN(to) || to < from) {
      throw new BadRequestException('Khoảng ngày không hợp lệ (toDate phải >= fromDate).');
    }
    const days = Math.round((to - from) / 86_400_000) + 1;
    if (days > LeaveRequestsService.CALENDAR_MAX_DAYS) {
      throw new BadRequestException(`Khoảng xem tối đa ${LeaveRequestsService.CALENDAR_MAX_DAYS} ngày.`);
    }
  }

  /** Chỉ trả field cần cho lịch - KHÔNG trả nguyên entity User (email, v.v.). */
  private toCalendarItem(l: LeaveRequest) {
    const r = l.requester;
    return {
      id: l.id,
      leaveType: l.leaveType,
      status: l.status,
      startDate: l.startDate,
      endDate: l.endDate,
      duration: l.duration,
      totalDays: l.totalDays,
      periodStartTime: l.periodStartTime,
      periodEndTime: l.periodEndTime,
      reason: l.reason,
      isSupplementary: l.isSupplementary,
      requester: r
        ? {
            id: r.id,
            name: r.name,
            department: r.department
              ? { id: r.department.id, name: r.department.name, color: r.department.color }
              : null,
            ...(r.deletedAt ? { deletedAt: r.deletedAt } : {}),
          }
        : {
            // Tài khoản đã bị xoá cứng -> dựng lại từ snapshot.
            id: l.requesterSnapshotId ?? 0,
            name: this.requesterName(l),
            department: l.requesterSnapshotDepartmentId
              ? { id: l.requesterSnapshotDepartmentId, name: l.requesterSnapshotDepartmentName ?? '', color: null }
              : null,
            deletedAt: 'purged',
          },
    };
  }

  /** Lịch tháng "đơn của tôi" - mọi trạng thái trừ đã huỷ/vào thùng rác. */
  async findMineCalendar(userId: number, q: QueryLeaveCalendarDto) {
    this.assertCalendarRange(q);
    const rows = await this.leaveRequestRepo
      .createQueryBuilder('leave')
      // User (người gửi / người duyệt) bị XOÁ MỀM vẫn phải join được, nếu không requester = null làm FE crash.
      .withDeleted()
      .leftJoinAndSelect('leave.requester', 'requester')
      .leftJoinAndSelect('requester.department', 'department')
      .where('leave.requesterId = :userId', { userId })
      .andWhere('leave.cancelledAt IS NULL')
      .andWhere('leave.status IN (:...statuses)', {
        statuses: [LeaveStatus.PENDING, LeaveStatus.APPROVED, LeaveStatus.REJECTED],
      })
      .andWhere('leave.startDate <= :calTo', { calTo: q.toDate })
      .andWhere('leave.endDate >= :calFrom', { calFrom: q.fromDate })
      .orderBy('leave.startDate', 'ASC')
      .addOrderBy('leave.id', 'ASC')
      .take(LeaveRequestsService.CALENDAR_MAX_ROWS)
      .getMany();
    return rows.map((l) => this.toCalendarItem(l));
  }

  /**
   * Lịch tháng của người KHÁC trong phạm vi người xem (cùng scope + rule với
   * Lịch sử duyệt - `applyApproverScope`). `includePending`: chỉ true khi người
   * xem cũng có `leave_requests.approve` (controller quyết định) - người chỉ có
   * `view` không được thấy đơn đang chờ duyệt, giống tab Lịch sử.
   */
  async findScopedCalendar(
    viewerId: number,
    viewerRole: string,
    scope: string | null | undefined,
    q: QueryLeaveCalendarDto,
    includePending: boolean,
  ) {
    this.assertCalendarRange(q);
    if (!this.hasApproverScope(viewerRole, scope)) return [];
    const statuses = includePending
      ? [LeaveStatus.PENDING, LeaveStatus.APPROVED, LeaveStatus.REJECTED]
      : [LeaveStatus.APPROVED, LeaveStatus.REJECTED];
    const query = this.leaveRequestRepo
      .createQueryBuilder('leave')
      // User (người gửi / người duyệt) bị XOÁ MỀM vẫn phải join được, nếu không requester = null làm FE crash.
      .withDeleted()
      .leftJoinAndSelect('leave.requester', 'requester')
      .leftJoinAndSelect('requester.department', 'department')
      .where('leave.status IN (:...statuses)', { statuses })
      .andWhere('leave.cancelledAt IS NULL')
      .andWhere('leave.startDate <= :calTo', { calTo: q.toDate })
      .andWhere('leave.endDate >= :calFrom', { calFrom: q.fromDate });
    await this.applyApproverScope(query, viewerId, viewerRole, scope);
    if (q.departmentId) {
      query.andWhere('COALESCE(requester.departmentId, leave.requesterSnapshotDepartmentId) = :calDeptId', {
        calDeptId: q.departmentId,
      });
    }
    if (q.leaveType) {
      query.andWhere('leave.leaveType = :calLeaveType', { calLeaveType: q.leaveType });
    }
    const rows = await query
      .orderBy('leave.startDate', 'ASC')
      .addOrderBy('leave.id', 'ASC')
      .take(LeaveRequestsService.CALENDAR_MAX_ROWS)
      .getMany();
    return rows.map((l) => this.toCalendarItem(l));
  }

  /** Chờ duyệt trong phạm vi người xem - week-mode (thay findPending() cho /duyet-phep). */
  async findPendingPaged(viewerId: number, viewerRole: string, scope: string | null | undefined, q: QueryLeaveRequestsDto) {
    if (!this.hasApproverScope(viewerRole, scope)) return this.emptyWeekModeResponse(q);
    const query = this.leaveRequestRepo
      .createQueryBuilder('leave')
      // User (người gửi / người duyệt) bị XOÁ MỀM vẫn phải join được, nếu không requester = null làm FE crash.
      .withDeleted()
      .leftJoinAndSelect('leave.requester', 'requester')
      .leftJoinAndSelect('requester.department', 'department')
      .loadRelationCountAndMap('leave.attachmentCount', 'leave.attachments')
      .where('leave.status = :status', { status: LeaveStatus.PENDING });
    await this.applyApproverScope(query, viewerId, viewerRole, scope);
    // status không áp dụng cho tab Chờ duyệt (luôn pending) nên bỏ qua q.status.
    this.applyListFilters(query, { ...q, status: undefined }, { includeRequester: true });
    return this.runWeekMode(query, q);
  }

  /** Lịch sử duyệt (approved/rejected) - week-mode (thay findHistory(), bỏ luôn cap cứng 200). */
  async findHistoryPaged(viewerId: number, viewerRole: string, scope: string | null | undefined, q: QueryLeaveRequestsDto) {
    if (!this.hasApproverScope(viewerRole, scope)) return this.emptyWeekModeResponse(q);
    const statuses = [LeaveStatus.APPROVED, LeaveStatus.REJECTED];
    const query = this.leaveRequestRepo
      .createQueryBuilder('leave')
      // User (người gửi / người duyệt) bị XOÁ MỀM vẫn phải join được, nếu không requester = null làm FE crash.
      .withDeleted()
      .leftJoinAndSelect('leave.requester', 'requester')
      .leftJoinAndSelect('requester.department', 'department')
      .leftJoinAndSelect('leave.approver', 'approver')
      .loadRelationCountAndMap('leave.attachmentCount', 'leave.attachments')
      .where('leave.status IN (:...statuses)', { statuses });
    await this.applyApproverScope(query, viewerId, viewerRole, scope);
    this.applyListFilters(query, q, { includeRequester: true, allowedStatuses: statuses });
    return this.runWeekMode(query, q);
  }

  /**
   * THÙNG RÁC - đơn đã bị huỷ/xoá mềm (`cancelled_at IS NOT NULL`), week-mode.
   * Gồm 2 nguồn: (1) đơn PENDING do chính chủ huỷ (`cancel()`), (2) đơn
   * APPROVED/REJECTED bị người có `leave_requests.delete` chuyển vào thùng rác
   * (`trash()`). Cùng phạm vi xem với lịch sử duyệt (`applyApproverScope`).
   * Tuần vẫn chia theo `created_at` (cột generated `week_start` có sẵn, không
   * thêm cột mới). Lọc `status` bị bỏ qua - mọi dòng ở đây đều là 'cancelled'.
   */
  async findTrashPaged(viewerId: number, viewerRole: string, scope: string | null | undefined, q: QueryLeaveRequestsDto) {
    if (!this.hasApproverScope(viewerRole, scope)) return this.emptyWeekModeResponse(q);
    const query = this.leaveRequestRepo
      .createQueryBuilder('leave')
      // User (người gửi / người duyệt) bị XOÁ MỀM vẫn phải join được, nếu không requester = null làm FE crash.
      .withDeleted()
      .leftJoinAndSelect('leave.requester', 'requester')
      .leftJoinAndSelect('requester.department', 'department')
      .leftJoinAndSelect('leave.approver', 'approver')
      .loadRelationCountAndMap('leave.attachmentCount', 'leave.attachments')
      .where('leave.cancelledAt IS NOT NULL');
    await this.applyApproverScope(query, viewerId, viewerRole, scope);
    this.applyListFilters(query, { ...q, status: undefined }, { includeRequester: true });
    return this.runWeekMode(query, q);
  }

  /** Số đơn đang chờ MÌNH duyệt - cho badge sidebar (thay tải cả list rồi .length). */
  async countPending(viewerId: number, viewerRole: string, scope?: string | null): Promise<{ count: number }> {
    if (!this.hasApproverScope(viewerRole, scope)) return { count: 0 };
    const query = this.leaveRequestRepo
      .createQueryBuilder('leave')
      // User (người gửi / người duyệt) bị XOÁ MỀM vẫn phải join được, nếu không requester = null làm FE crash.
      .withDeleted()
      .leftJoin('leave.requester', 'requester')
      .where('leave.status = :status', { status: LeaveStatus.PENDING });
    await this.applyApproverScope(query, viewerId, viewerRole, scope);
    return { count: await query.getCount() };
  }

  /** Số đơn của CHÍNH MÌNH đang pending - cho badge sidebar. */
  async countMyPending(userId: number): Promise<{ count: number }> {
    const count = await this.leaveRequestRepo.count({
      where: { requesterId: userId, status: LeaveStatus.PENDING },
    });
    return { count };
  }

  /**
   * Lịch sử duyệt (Approved/Rejected) trong phạm vi VIEWER CÓ QUYỀN DUYỆT -
   * cùng bộ lọc scope với findPending().
   */
  async findHistory(
    viewerId: number,
    viewerRole: string,
    scope?: string | null,
  ) {
    // Thuần theo scope từ role_permissions - không fallback cứng theo Role.
    const isDeptScopeH = scope === PermissionScope.DEPARTMENT;
    const isAllScopeH = scope === PermissionScope.ALL;

    if (viewerRole !== Role.ADMIN && !isAllScopeH && !isDeptScopeH) return [];

    const query = this.leaveRequestRepo
      .createQueryBuilder('leave')
      // User (người gửi / người duyệt) bị XOÁ MỀM vẫn phải join được, nếu không requester = null làm FE crash.
      .withDeleted()
      .leftJoinAndSelect('leave.requester', 'requester')
      .leftJoinAndSelect('requester.department', 'department')
      .leftJoinAndSelect('leave.approver', 'approver')
      // Mirror findPending() - xem comment ở `LeaveRequest.attachmentCount`.
      .loadRelationCountAndMap('leave.attachmentCount', 'leave.attachments')
      .where('leave.status IN (:...statuses)', {
        statuses: [LeaveStatus.APPROVED, LeaveStatus.REJECTED],
      });

    await this.applyApproverScope(query, viewerId, viewerRole, scope);

    // ⚠️ Trước đây không có take()/skip() nào - số đơn phép đã duyệt/từ chối
    // sẽ tích luỹ vô hạn theo thời gian sử dụng. Cap lại 200 bản ghi gần
    // nhất để tránh phình to dần mà không đổi contract (vẫn trả về mảng).
    // ⚠️ FIX BUG THẬT (2026-09-23, User báo "đơn Sửa bị nhảy lên đầu"): trước
    // đây sort theo `updatedAt` - mỗi lần "Sửa hộ" (update()) hoặc chính thao
    // tác duyệt/từ chối (cũng ghi updatedAt) đều đẩy record đó lên đầu danh
    // sách, sai với kỳ vọng "sort theo ngày TẠO mới nhất". Đổi sang
    // `createdAt DESC` - mirror đúng findPending() (đã đúng từ đầu, không
    // đụng vào).
    return query.orderBy('leave.createdAt', 'DESC').take(200).getMany();
  }

  /**
   * Chuyển đơn khỏi PENDING một cách nguyên tử: UPDATE ... WHERE id = ? AND
   * status = 'pending'. `affected = 0` nghĩa là có request khác vừa xử lý
   * đơn (duyệt/từ chối/huỷ) -> 409 để FE báo người dùng tải lại, KHÔNG làm
   * thêm bất cứ thay đổi số dư phép nào.
   */
  private async claimPendingTransition(
    requestId: number,
    changes: Partial<LeaveRequest>,
    repo: Repository<LeaveRequest> = this.leaveRequestRepo,
  ): Promise<void> {
    const result = await repo.update(
      { id: requestId, status: LeaveStatus.PENDING },
      changes,
    );
    if (!result?.affected) {
      throw new ConflictException(
        'Đơn vừa được xử lý bởi thao tác khác, vui lòng tải lại trang',
      );
    }
  }

  /**
   * Approve request
   * Permission: bảng role-cặp ở đầu file (isEligibleApprover) - thay hoàn
   * toàn kiểm tra RolePriority cũ.
   */
  async approve(
    requestId: number,
    approverId: number,
    userRole: string,
    scope?: string | null,
  ) {
    const request = await this.leaveRequestRepo.findOne({
      where: { id: requestId },
      relations: ['requester'],
      withDeleted: true, // giữ người gửi đã bị xoá mềm (tránh request.requester = undefined)
    });

    if (!request) {
      throw new NotFoundException('Leave request not found');
    }

    if (request.status !== LeaveStatus.PENDING) {
      throw new BadRequestException('Can only approve pending requests');
    }
    this.assertRequesterExists(request, 'duyệt');

    const allowed = await this.isEligibleApprover(
      this.requesterDeptId(request),
      approverId,
      userRole,
      scope,
      request.requester?.leaveApproverId ?? null,
    );
    if (!allowed) {
      throw new ForbiddenException(
        'Bạn không có quyền phê duyệt đơn của người này',
      );
    }
    this.assertNotOwnRequest(request, approverId, userRole, 'tự duyệt');

    // Deduct balance - đọc động deductsAnnualBalance theo leaveType.code
    // (thay so sánh cứng LeaveType.ANNUAL/SICK cũ). Loại phép có thể đã bị
    // xoá sau khi đơn được tạo (hiếm, race condition) - coi như false, không
    // chặn duyệt đơn vì lý do này.
    const leaveTypeRow = await this.leaveTypesService.getByCode(
      request.leaveType,
    );

    // CHỐT trạng thái bằng UPDATE có điều kiện `status = PENDING` TRƯỚC khi
    // trừ phép (audit 14/12/2026 - case LR-RACE-01): trước đây đọc -> kiểm
    // tra -> trừ phép -> save, nên bấm đúp/2 người duyệt cùng lúc làm CẢ HAI
    // request đều qua bước kiểm tra và trừ phép 2-3 lần (đo thực tế: đơn 3
    // ngày, 3 lệnh duyệt song song -> quỹ 8.5 về -0.5). Giờ chỉ request
    // thắng (affected=1) mới được trừ phép, request còn lại nhận 409.
    //
    // C-LEAVE-3 (audit 22/12/2026): create() chỉ kiểm tra đủ phép LÚC TẠO
    // ĐƠN, còn approve() trừ thẳng không điều kiện -> 2 đơn phép năm cùng
    // chờ (mỗi đơn đều <= số dư) được duyệt cả 2 làm số dư ÂM. Giờ chốt
    // trạng thái + trừ phép trong CÙNG 1 transaction, trừ bằng UPDATE có
    // điều kiện `annual_leave_balance >= totalDays`; không đủ -> rollback
    // (đơn vẫn PENDING, không có khoảnh khắc "đã duyệt" lọt ra ngoài).
    const approvedAt = new Date();
    const requesterId = request.requesterId;
    await this.leaveRequestRepo.manager.transaction(async (em) => {
      await this.claimPendingTransition(
        requestId,
        { status: LeaveStatus.APPROVED, approverId, approvedAt },
        em.getRepository(LeaveRequest),
      );

      if (leaveTypeRow?.deductsAnnualBalance) {
        const deducted = await em.getRepository(User).decrement(
          { id: requesterId, annualLeaveBalance: MoreThanOrEqual(request.totalDays) },
          'annualLeaveBalance',
          request.totalDays,
        );
        if (!deducted?.affected) {
          throw new BadRequestException(
            `Không đủ phép năm để duyệt đơn này (cần ${request.totalDays} ngày). Đơn vẫn ở trạng thái Chờ duyệt.`,
          );
        }
      }
    });

    request.status = LeaveStatus.APPROVED;
    request.approverId = approverId;
    request.approvedAt = approvedAt;
    const saved = request;

    this.auditService.logActionAsync(
      approverId,
      'APPROVE_LEAVE_REQUEST',
      'leave_request',
      saved.id,
      { status: LeaveStatus.PENDING },
      {
        status: LeaveStatus.APPROVED,
        requester: { id: request.requesterId ?? request.requesterSnapshotId, name: this.requesterName(request) },
        leaveType: request.leaveType,
        totalDays: request.totalDays,
      },
    );

    return saved;
  }

  /**
   * Reject request - cùng rule role-cặp với approve() (isEligibleApprover).
   */
  async reject(
    requestId: number,
    approverId: number,
    rejectionReason: string,
    userRole: string,
    scope?: string | null,
  ) {
    const request = await this.leaveRequestRepo.findOne({
      where: { id: requestId },
      relations: ['requester'],
      withDeleted: true, // giữ người gửi đã bị xoá mềm (tránh request.requester = undefined)
    });

    if (!request) {
      throw new NotFoundException('Leave request not found');
    }

    if (request.status !== LeaveStatus.PENDING) {
      throw new BadRequestException('Can only reject pending requests');
    }

    const allowed = await this.isEligibleApprover(
      this.requesterDeptId(request),
      approverId,
      userRole,
      scope,
      request.requester?.leaveApproverId ?? null,
    );
    if (!allowed) {
      throw new ForbiddenException(
        'Bạn không có quyền từ chối đơn của người này',
      );
    }

    // Body `{ reason }` không qua DTO: reason là số/object -> `.trim` ném
    // TypeError (500). Coi như thiếu lý do.
    if (typeof rejectionReason !== 'string' || rejectionReason.trim() === '') {
      throw new BadRequestException('Vui lòng nhập lý do từ chối');
    }

    // UPDATE có điều kiện `status = PENDING` (LR-RACE-02): tránh 1 người
    // duyệt + 1 người từ chối cùng lúc làm đơn bị ghi đè thành REJECTED trong
    // khi phép năm đã bị trừ bởi lệnh duyệt.
    const rejectedAt = new Date();
    await this.claimPendingTransition(requestId, {
      status: LeaveStatus.REJECTED,
      approverId,
      rejectedAt,
      rejectionReason,
    });

    request.status = LeaveStatus.REJECTED;
    request.approverId = approverId;
    request.rejectedAt = rejectedAt;
    request.rejectionReason = rejectionReason;
    const saved = request;

    this.auditService.logActionAsync(
      approverId,
      'REJECT_LEAVE_REQUEST',
      'leave_request',
      saved.id,
      { status: LeaveStatus.PENDING },
      {
        status: LeaveStatus.REJECTED,
        requester: { id: request.requesterId ?? request.requesterSnapshotId, name: this.requesterName(request) },
        rejectionReason,
      },
    );

    return saved;
  }

  /**
   * Cancel request (by requester)
   *
   * ⚠️ CẬP NHẬT (theo yêu cầu): huỷ đơn giờ dọn luôn ảnh đính kèm (nếu có) -
   * cả object thật trên B2 lẫn dòng `leave_request_attachments` trong DB.
   * Đơn đã huỷ không còn nghiệp vụ nào cần giữ ảnh (thường là giấy khám
   * bệnh - dữ liệu sức khoẻ nhạy cảm), không nên để tồn tại vô thời hạn.
   * Xoá B2 làm BEST-EFFORT (log warn nếu lỗi) - KHÔNG chặn việc huỷ đơn
   * nếu bước xoá ảnh gặp sự cố (giống pattern `deleteAvatar` ở uploads.service.ts).
   */
  async cancel(requestId: number, requesterId: number) {
    const request = await this.leaveRequestRepo.findOne({
      where: { id: requestId, requesterId },
      relations: ['attachments'],
    });

    if (!request) {
      throw new NotFoundException('Leave request not found');
    }

    if (request.status !== LeaveStatus.PENDING) {
      throw new BadRequestException('Chỉ có thể hủy đơn đang chờ duyệt');
    }

    // UPDATE có điều kiện (LR-RACE-03): chủ đơn huỷ đúng lúc quản lý duyệt
    // -> chỉ 1 bên thắng, tránh đơn CANCELLED mà phép năm vẫn bị trừ.
    const cancelledAt = new Date();
    await this.claimPendingTransition(requestId, {
      status: LeaveStatus.CANCELLED,
      cancelledAt,
    });

    request.status = LeaveStatus.CANCELLED;
    request.cancelledAt = cancelledAt;
    const saved = request;

    const attachments = request.attachments || [];
    if (attachments.length > 0) {
      await this.deleteAttachmentObjects(requestId, attachments, 'huỷ đơn');
      await this.attachmentRepo.remove(attachments);
    }

    this.auditService.logActionAsync(
      requesterId,
      'CANCEL_LEAVE_REQUEST',
      'leave_request',
      saved.id,
      { status: LeaveStatus.PENDING },
      { status: LeaveStatus.CANCELLED },
    );

    return saved;
  }

  /**
   * XOÁ MỀM đơn ĐÃ XỬ LÝ (APPROVED/REJECTED) -> chuyển vào Thùng rác
   * (`status=cancelled` + `cancelled_at`, KHÔNG thêm cột mới). Dùng cho nút
   * "Huỷ" ở tab Lịch sử duyệt phép, gate `leave_requests.delete` + scope (cùng
   * rule `isEligibleApprover` với duyệt/sửa hộ).
   *
   * RULE CỐT LÕI: đơn PENDING KHÔNG bao giờ đi qua đây (kể cả Admin) - chỉ
   * CHỦ ĐƠN được huỷ đơn đang chờ, qua `cancel()`. Người khác muốn bỏ đơn
   * pending phải đợi duyệt/từ chối rồi mới huỷ từ Lịch sử.
   *
   * Đơn APPROVED đã trừ phép năm ở `approve()` -> HOÀN lại đúng `totalDays`
   * (nếu loại phép `deductsAnnualBalance`). Chuyển trạng thái bằng UPDATE có
   * điều kiện (`status` cũ + `cancelled_at IS NULL`) và CHỈ hoàn phép khi
   * `affected=1` -> 2 request/bulk chạy song song không hoàn phép 2 lần.
   * Ảnh đính kèm được GIỮ (lưu trữ), chỉ bị dọn khi xoá vĩnh viễn.
   */
  async trash(requestId: number, actorId: number, actorRole: string, scope?: string | null) {
    const request = await this.leaveRequestRepo.findOne({
      where: { id: requestId },
      relations: ['requester'],
      withDeleted: true, // giữ người gửi đã bị xoá mềm (tránh request.requester = undefined)
    });
    if (!request) {
      throw new NotFoundException('Leave request not found');
    }

    const allowed = await this.isEligibleApprover(
      this.requesterDeptId(request),
      actorId,
      actorRole,
      scope,
      request.requester?.leaveApproverId ?? null,
    );
    if (!allowed) {
      throw new ForbiddenException('Bạn không có quyền xoá đơn của người này');
    }
    // Đưa đơn ĐÃ DUYỆT của chính mình vào thùng rác = tự hoàn phép năm.
    this.assertNotOwnRequest(request, actorId, actorRole, 'tự huỷ (hoàn phép)');

    if (request.cancelledAt || request.status === LeaveStatus.CANCELLED) {
      throw new BadRequestException('Đơn đã nằm trong thùng rác');
    }
    if (request.status === LeaveStatus.PENDING) {
      throw new ForbiddenException(
        'Đơn đang chờ duyệt - chỉ người tạo đơn mới được huỷ. Hãy duyệt/từ chối trước.',
      );
    }

    const previousStatus = request.status;
    const result = await this.leaveRequestRepo.update(
      {
        id: requestId,
        status: previousStatus,
        cancelledAt: IsNull(),
        // Khớp luôn loại phép/số ngày đã đọc: nếu đơn vừa bị sửa hộ (đổi số
        // ngày) thì không hoàn theo số ngày cũ đã lỗi thời (LR-RACE-05).
        leaveType: request.leaveType,
        totalDays: request.totalDays,
      },
      { status: LeaveStatus.CANCELLED, cancelledAt: new Date() },
    );
    if (!result.affected) {
      // Có request khác vừa xử lý cùng đơn (đã vào thùng rác/đổi trạng thái).
      throw new BadRequestException('Đơn vừa được xử lý bởi người khác, vui lòng tải lại');
    }

    let refundedDays = 0;
    // requesterId NULL = tài khoản đã bị xoá cứng -> không còn số dư phép để hoàn.
    if (previousStatus === LeaveStatus.APPROVED && request.requesterId != null) {
      const leaveTypeRow = await this.leaveTypesService.getByCode(request.leaveType);
      if (leaveTypeRow?.deductsAnnualBalance) {
        await this.userRepo.increment(
          { id: request.requesterId },
          'annualLeaveBalance',
          request.totalDays,
        );
        refundedDays = request.totalDays;
      }
    }

    this.auditService.logActionAsync(
      actorId,
      'TRASH_LEAVE_REQUEST',
      'leave_request',
      requestId,
      { status: previousStatus, cancelledAt: null },
      {
        status: LeaveStatus.CANCELLED,
        requester: { id: request.requesterId ?? request.requesterSnapshotId, name: this.requesterName(request) },
        leaveType: request.leaveType,
        totalDays: request.totalDays,
        refundedDays,
      },
    );

    return { id: requestId, status: LeaveStatus.CANCELLED, refundedDays };
  }

  /**
   * XOÁ VĨNH VIỄN 1 đơn - CHỈ khi đơn đã ở Thùng rác (`cancelled_at` có giá
   * trị), kể cả đơn từng PENDING (chủ đơn đã tự huỷ nên mới vào thùng rác).
   * Không có đường xoá cứng ngoài thùng rác. Gate `leave_requests.delete` +
   * scope (cùng `isEligibleApprover`). Không khôi phục được (theo yêu cầu).
   * Dọn ảnh B2 BEST-EFFORT (log warn, không chặn) rồi xoá dòng attachments +
   * dòng đơn.
   */
  async hardDelete(requestId: number, actorId: number, actorRole: string, scope?: string | null) {
    const request = await this.leaveRequestRepo.findOne({
      where: { id: requestId },
      relations: ['requester', 'attachments'],
      withDeleted: true, // giữ người gửi đã bị xoá mềm (tránh request.requester = undefined)
    });
    if (!request) {
      throw new NotFoundException('Leave request not found');
    }

    const allowed = await this.isEligibleApprover(
      this.requesterDeptId(request),
      actorId,
      actorRole,
      scope,
      request.requester?.leaveApproverId ?? null,
    );
    if (!allowed) {
      throw new ForbiddenException('Bạn không có quyền xoá đơn của người này');
    }

    if (!request.cancelledAt) {
      throw new BadRequestException(
        'Chỉ xoá vĩnh viễn được đơn trong thùng rác. Hãy huỷ đơn trước.',
      );
    }

    const attachments = request.attachments || [];
    if (attachments.length > 0) {
      await this.deleteAttachmentObjects(requestId, attachments, 'xoá vĩnh viễn đơn');
      await this.attachmentRepo.remove(attachments);
    }

    await this.leaveRequestRepo.delete(requestId);

    this.auditService.logActionAsync(
      actorId,
      'DELETE_LEAVE_REQUEST',
      'leave_request',
      requestId,
      {
        requester: { id: request.requesterId ?? request.requesterSnapshotId, name: this.requesterName(request) },
        leaveType: request.leaveType,
        startDate: request.startDate,
        endDate: request.endDate,
        totalDays: request.totalDays,
        cancelledAt: request.cancelledAt,
        approvedAt: request.approvedAt,
        rejectedAt: request.rejectedAt,
      },
      null,
    );

    return { id: requestId };
  }

  /** Xoá mềm hàng loạt (tab Lịch sử). Từng đơn độc lập: lỗi 1 đơn không huỷ cả lô. */
  async bulkTrash(ids: number[], actorId: number, actorRole: string, scope?: string | null) {
    return this.runBulk(ids, (id) => this.trash(id, actorId, actorRole, scope));
  }

  /** Xoá vĩnh viễn hàng loạt (tab Thùng rác) - cùng cơ chế partial-success. */
  async bulkHardDelete(ids: number[], actorId: number, actorRole: string, scope?: string | null) {
    return this.runBulk(ids, (id) => this.hardDelete(id, actorId, actorRole, scope));
  }

  /**
   * Chạy tuần tự (không song song: tránh race khi cộng/trừ phép năm cùng 1
   * user) và gom kết quả từng đơn. Lỗi nghiệp vụ (HttpException) -> đưa vào
   * `failed[].reason` để FE hiển thị; lỗi bất ngờ -> log error + reason chung
   * (không lộ chi tiết nội bộ ra client).
   */
  private async runBulk(ids: number[], fn: (id: number) => Promise<unknown>) {
    const succeeded: number[] = [];
    const failed: { id: number; reason: string }[] = [];
    for (const id of ids) {
      try {
        await fn(id);
        succeeded.push(id);
      } catch (err) {
        if (err instanceof HttpException) {
          failed.push({ id, reason: err.message });
        } else {
          this.logger.error(
            `Bulk leave-request #${id} thất bại ngoài dự kiến`,
            err instanceof Error ? err.stack : String(err),
          );
          failed.push({ id, reason: 'Lỗi hệ thống' });
        }
      }
    }
    return { succeeded, failed };
  }

  /**
   * Xoá 1 ảnh đính kèm ĐÃ upload thẳng lên B2 (qua presign) nhưng CHƯA
   * (hoặc không còn) gắn vào đơn nghỉ phép thật nào - dùng khi:
   *  - Người dùng bấm xoá ảnh khỏi picker TRƯỚC khi bấm "Tạo đơn".
   *  - Người dùng đóng/huỷ Modal tạo đơn sau khi đã chọn ảnh (chưa bấm
   *    "Tạo đơn") - dọn hết ảnh đã lỡ PUT lên B2 trong phiên đó.
   *
   * 2 lớp an toàn bắt buộc:
   *  1. Key phải đúng namespace `leave-attachments/{userId}/` của CHÍNH
   *     người gọi - không cho xoá object của người khác dù đoán được key.
   *  2. Key KHÔNG được đang gắn với bất kỳ đơn nào trong DB
   *     (`leave_request_attachments`) - nếu đã gắn (đơn đã tạo thật), từ
   *     chối xoá qua đường này (phải qua `cancel()`), tránh 1 request cũ
   *     tự ý xoá "bằng chứng" ảnh của đơn ĐÃ NỘP thành công.
   */
  async discardOrphanAttachments(userId: number, keys: string[]) {
    const uniqueKeys = Array.from(new Set(keys)).slice(0, 20);
    const prefix = `leave-attachments/${userId}/`;

    const linked = uniqueKeys.length
      ? await this.attachmentRepo.find({ where: { objectKey: In(uniqueKeys) } })
      : [];
    const linkedKeys = new Set(linked.map((a) => a.objectKey));

    return Promise.all(
      uniqueKeys.map(async (key) => {
        if (!key.startsWith(prefix)) {
          return { key, deleted: false, reason: 'not_owner' as const };
        }
        if (linkedKeys.has(key)) {
          return { key, deleted: false, reason: 'already_linked' as const };
        }
        try {
          await this.uploadsService.deleteObject(
            this.uploadsService.leaveAttachmentsBucket,
            key,
          );
          return { key, deleted: true as const };
        } catch (err) {
          this.logger.warn(
            `Không xoá được ảnh đính kèm bỏ dở: ${key}`,
            err as Error,
          );
          return { key, deleted: false, reason: 'error' as const };
        }
      }),
    );
  }

  /**
   * Calculate total days (handle half days)
   */
  private calculateDays(
    start: Date,
    end: Date,
    duration: LeaveDuration,
  ): number {
    const diffTime = Math.abs(end.getTime() - start.getTime());
    const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24)) + 1;

    if (diffDays === 1 && duration !== LeaveDuration.FULL_DAY) {
      return 0.5;
    }

    return diffDays;
  }
}