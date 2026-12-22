import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { LeaveRequest, LeaveStatus } from '../../database/entities/leave-request.entity';
import { User } from '../../database/entities/user.entity';
import { ApprovalStatus } from '../../common/enums/approval-status.enum';
import {
  resolveReportRange,
  resolvePreviousReportRange,
  spanDaysOf,
  ResolvedReportRange,
} from '../reports/report-range.util';
import { LeaveRequestsService } from './leave-requests.service';
import type { LeaveExportRequestRow } from './leave-export.model';
import { QueryLeaveStatsDto } from './dto/query-leave-stats.dto';
import { QueryLeaveStatsRequestsDto } from './dto/query-leave-stats-requests.dto';
import {
  buildLeaveStats,
  filterLeaveRowsForDrill,
  granularityFor,
  toYmd,
  summarize,
  HeadcountRow,
  LeaveStatRow,
  LeaveStatsResult,
  LeaveStatsSummary,
  StatsGranularity,
} from './leave-stats.util';

/** Trần độ dài kỳ của tab Thống kê / Xuất Excel nghỉ phép (2 năm). */
export const LEAVE_STATS_MAX_SPAN_DAYS = 731;

/**
 * C-LEAVE-7 (audit 22/12/2026): `period=custom` trước đây không giới hạn độ dài
 * (customFrom=0001-01-01, customTo=9999-12-31 hợp lệ với @IsDateString) -> getStats
 * dựng ~120.000 bucket tháng, export form D dựng ma trận nhân viên × bucket và
 * getExportRequests() tải TOÀN BỘ đơn (không LIMIT). Thiếu customFrom/customTo thì
 * getReportPeriodRange() ném Error thường -> 500. Giờ trả 400 rõ ràng cho cả 2 case.
 */
export function resolveLeaveStatsRange(q: Parameters<typeof resolveReportRange>[0]): ResolvedReportRange {
  let range: ResolvedReportRange;
  try {
    range = resolveReportRange(q);
  } catch (err) {
    throw new BadRequestException(err instanceof Error ? err.message : 'Kỳ thống kê không hợp lệ');
  }
  const span = spanDaysOf(range);
  if (!Number.isFinite(span) || span < 1) {
    throw new BadRequestException('Kỳ thống kê không hợp lệ (ngày kết thúc phải sau ngày bắt đầu).');
  }
  if (span > LEAVE_STATS_MAX_SPAN_DAYS) {
    throw new BadRequestException(`Kỳ thống kê tối đa ${LEAVE_STATS_MAX_SPAN_DAYS} ngày.`);
  }
  return range;
}

export interface LeaveStatsResponse extends LeaveStatsResult {
  period: { type: string; from: string; to: string; granularity: StatsGranularity; spanDays: number };
  previousPeriod: { from: string; to: string };
  /** Quân số hiện tại trong phạm vi + bộ lọc (tài khoản đang hoạt động, đã được duyệt). */
  headcount: number;
  previousSummary: LeaveStatsSummary;
}

/**
 * Thống kê nghỉ phép cho tab "Thống kê" ở trang Duyệt phép. Phạm vi xem dùng ĐÚNG
 * scope của `leave_requests.view` qua `LeaveRequestsService.applyApproverScope()`
 * (nguồn duy nhất, giống tab Lịch sử) - không tự viết lại rule phân quyền ở đây.
 * Số liệu/định nghĩa tỷ lệ: xem đầu `leave-stats.util.ts`.
 */
@Injectable()
export class LeaveRequestsStatsService {
  constructor(
    @InjectRepository(LeaveRequest)
    private readonly leaveRepo: Repository<LeaveRequest>,
    @InjectRepository(User)
    private readonly userRepo: Repository<User>,
    private readonly leaveRequestsService: LeaveRequestsService,
  ) {}

  async getStats(
    q: QueryLeaveStatsDto,
    viewerId: number,
    viewerRole: string,
    scope?: string | null,
  ): Promise<LeaveStatsResponse> {
    const range = resolveLeaveStatsRange(q);
    const prev = resolvePreviousReportRange(q);
    const spanDays = spanDaysOf(range);
    const granularity = granularityFor(spanDays);
    const period = { type: q.period, from: range.from, to: range.to, granularity, spanDays };
    const previousPeriod = { from: prev.from, to: prev.to };

    // Không có phạm vi xem hợp lệ -> trả bộ số 0 (cùng hành vi emptyWeekModeResponse ở các tab danh sách).
    if (!this.leaveRequestsService.hasApproverScope(viewerRole, scope)) {
      const empty = buildLeaveStats([], [], range, granularity);
      return { ...empty, period, previousPeriod, headcount: 0, previousSummary: summarize([], 0) };
    }

    const [headcountRows, rows, prevRows] = await Promise.all([
      this.loadHeadcount(q, viewerId, viewerRole, scope),
      this.loadRows(range, q, viewerId, viewerRole, scope),
      this.loadRows(prev, q, viewerId, viewerRole, scope),
    ]);

    const result = buildLeaveStats(rows, headcountRows, range, granularity);
    const memberIds = new Set(headcountRows.map((h) => h.userId));
    return {
      ...result,
      period,
      previousPeriod,
      headcount: headcountRows.length,
      previousSummary: summarize(prevRows, headcountRows.length, memberIds),
    };
  }

  /**
   * Mini Table đơn nghỉ đứng sau Card/Chart của tab Thống kê. Chọn đơn bằng ĐÚNG `loadRows()` của getStats()
   * (cùng kỳ, scope, bộ lọc, loại Thùng rác) rồi lọc drill-down bằng `filterLeaveRowsForDrill()` (cùng định nghĩa
   * bucket/thứ với biểu đồ) -> tổng số dòng luôn KHỚP con số được bấm. Sắp xếp: ngày bắt đầu nghỉ mới nhất trước.
   */
  async getRequests(q: QueryLeaveStatsRequestsDto, viewerId: number, viewerRole: string, scope?: string | null) {
    const page = q.page ?? 1;
    const limit = q.limit ?? 10;
    const range = resolveLeaveStatsRange(q);
    const granularity = granularityFor(spanDaysOf(range));
    const period = { type: q.period, from: range.from, to: range.to, granularity };
    const empty = { data: [] as LeaveRequest[], total: 0, totalDays: 0, page, limit, totalPages: 0, period };
    if (!this.leaveRequestsService.hasApproverScope(viewerRole, scope)) return empty;

    const rows = await this.loadRows(range, q, viewerId, viewerRole, scope);
    const matched = filterLeaveRowsForDrill(
      rows,
      {
        status: q.status as any,
        quick: q.quick,
        requesterIds: q.requesterIds ? q.requesterIds.split(',').map(Number) : undefined,
        weekday: q.weekday,
        bucket: q.bucket,
        fromDate: q.fromDate,
        toDate: q.toDate,
        search: q.search,
      },
      range,
      granularity,
    ).sort((a, b) => toYmd(b.startDate).localeCompare(toYmd(a.startDate)) || b.id - a.id);

    const total = matched.length;
    const totalDays = Math.round(matched.reduce((sum, r) => sum + r.totalDays, 0) * 10) / 10;
    const pageIds = matched.slice((page - 1) * limit, page * limit).map((r) => r.id);
    if (pageIds.length === 0) return { ...empty, total, totalDays, totalPages: Math.ceil(total / limit) };

    const entities = await this.leaveRepo
      .createQueryBuilder('leave')
      .withDeleted() // người gửi/người duyệt đã xoá mềm vẫn join được
      .leftJoinAndSelect('leave.requester', 'requester')
      .leftJoinAndSelect('requester.department', 'department')
      .leftJoinAndSelect('leave.approver', 'approver')
      .loadRelationCountAndMap('leave.attachmentCount', 'leave.attachments')
      .whereInIds(pageIds)
      .getMany();
    const byId = new Map(entities.map((e) => [e.id, e]));
    const data = pageIds.map((id) => byId.get(id)).filter((e): e is LeaveRequest => !!e);
    return { data, total, totalDays, page, limit, totalPages: Math.ceil(total / limit), period };
  }

  /**
   * [PLAN_WITHDRAWAL_LEAVE_EXPORT - L3] TOÀN BỘ đơn của kỳ (KHÔNG phân trang) cho form B/D của Xuất Excel.
   * Chọn đơn bằng ĐÚNG `buildRowsQuery()` của getStats() (cùng kỳ/scope/bộ lọc/loại Thùng rác) nên tổng
   * số đơn luôn khớp tab Thống kê; chỉ thêm các cột form B cần (người duyệt, lý do từ chối, ngày tạo).
   * Không có phạm vi hợp lệ (scope own/null) -> trả rỗng (applyApproverScope sẽ KHÔNG lọc gì với scope đó).
   * Không giới hạn ở DB: form B tự cap/sắp xếp trong model, form D cần ĐỦ đơn để tổng cột khớp biểu đồ.
   */
  async getExportRequests(
    q: QueryLeaveStatsDto,
    viewerId: number,
    viewerRole: string,
    scope?: string | null,
  ): Promise<LeaveExportRequestRow[]> {
    if (!this.leaveRequestsService.hasApproverScope(viewerRole, scope)) return [];
    const range = resolveLeaveStatsRange(q);
    const qb = await this.buildRowsQuery(range, q, viewerId, viewerRole, scope);
    qb.leftJoin('leave.approver', 'approver').addSelect([
      'leave.approverId',
      'leave.rejectionReason',
      'leave.createdAt',
      'approver.id',
      'approver.name',
      'leave.approverSnapshotName',
    ]);
    const entities = await qb.getMany();
    return entities.map((l) => ({
      id: l.id,
      requesterId: l.requesterId ?? l.requesterSnapshotId ?? 0,
      requesterName: requesterNameOf(l),
      departmentName: l.requester?.department?.name ?? (l.requester ? null : l.requesterSnapshotDepartmentName),
      leaveType: l.leaveType,
      status: l.status,
      startDate: l.startDate,
      endDate: l.endDate,
      totalDays: Number(l.totalDays) || 0,
      isSupplementary: !!l.isSupplementary,
      approverName: l.approver?.name ?? l.approverSnapshotName ?? null,
      rejectionReason: l.rejectionReason ?? null,
      createdAt: l.createdAt,
    }));
  }

  /**
   * Query CHỌN ĐƠN dùng chung cho getStats()/getExportRequests(): cùng kỳ, scope, bộ lọc, loại Thùng rác
   * => mọi nơi luôn ra CÙNG tập đơn. Chưa getMany() để nơi gọi có thể addSelect thêm cột.
   */
  private async buildRowsQuery(
    range: ResolvedReportRange,
    q: QueryLeaveStatsDto,
    viewerId: number,
    viewerRole: string,
    scope?: string | null,
  ) {
    const from = range.from.slice(0, 10);
    const to = range.to.slice(0, 10);
    const qb = this.leaveRepo
      .createQueryBuilder('leave')
      // Gồm cả đơn của nhân viên đã bị xoá MỀM (withDeleted) và xoá CỨNG (requester NULL ->
      // dùng snapshot) - lịch sử nghỉ phép không được biến mất khi xoá tài khoản.
      .withDeleted()
      .leftJoin('leave.requester', 'requester')
      .leftJoin('requester.department', 'department')
      .select([
        'leave.id',
        'leave.requesterId',
        'leave.leaveType',
        'leave.status',
        'leave.startDate',
        'leave.endDate',
        'leave.totalDays',
        'leave.isSupplementary',
        'leave.requesterSnapshotId',
        'leave.requesterSnapshotName',
        'leave.requesterSnapshotDepartmentId',
        'leave.requesterSnapshotDepartmentName',
        'requester.id',
        'requester.name',
        'requester.departmentId',
        'requester.deletedAt',
        'department.id',
        'department.name',
      ])
      // Đơn trong Thùng rác (cancelled) không tính vào thống kê.
      .where('leave.status IN (:...statuses)', {
        statuses: [LeaveStatus.PENDING, LeaveStatus.APPROVED, LeaveStatus.REJECTED],
      })
      // Giao khoảng: startDate <= to AND endDate >= from (cùng rule bộ lọc ngày các tab danh sách).
      .andWhere('leave.startDate <= :statsTo', { statsTo: to })
      .andWhere('leave.endDate >= :statsFrom', { statsFrom: from });

    await this.leaveRequestsService.applyApproverScope(qb, viewerId, viewerRole, scope);
    if (q.departmentId) {
      qb.andWhere('COALESCE(requester.departmentId, leave.requesterSnapshotDepartmentId) = :statsDeptId', {
        statsDeptId: q.departmentId,
      });
    }
    if (q.leaveType) qb.andWhere('leave.leaveType = :statsLeaveType', { statsLeaveType: q.leaveType });
    if (q.requesterId) {
      qb.andWhere('COALESCE(leave.requesterId, leave.requesterSnapshotId) = :statsRequesterId', {
        statsRequesterId: q.requesterId,
      });
    }
    return qb;
  }

  private async loadRows(
    range: ResolvedReportRange,
    q: QueryLeaveStatsDto,
    viewerId: number,
    viewerRole: string,
    scope?: string | null,
  ): Promise<LeaveStatRow[]> {
    const qb = await this.buildRowsQuery(range, q, viewerId, viewerRole, scope);
    const entities = await qb.getMany();
    return entities.map((l) => ({
      id: l.id,
      requesterId: l.requesterId ?? l.requesterSnapshotId ?? 0,
      requesterName: requesterNameOf(l),
      departmentId: l.requester ? (l.requester.departmentId ?? null) : l.requesterSnapshotDepartmentId,
      departmentName: l.requester?.department?.name ?? (l.requester ? null : l.requesterSnapshotDepartmentName),
      leaveType: l.leaveType,
      status: l.status,
      startDate: l.startDate,
      endDate: l.endDate,
      totalDays: Number(l.totalDays) || 0,
      isSupplementary: !!l.isSupplementary,
    }));
  }

  private async loadHeadcount(
    q: QueryLeaveStatsDto,
    viewerId: number,
    viewerRole: string,
    scope?: string | null,
  ): Promise<HeadcountRow[]> {
    const qb = this.userRepo
      .createQueryBuilder('user')
      .leftJoin('user.department', 'department')
      .select(['user.id', 'user.departmentId', 'department.id', 'department.name'])
      // BooleanTransformer KHÔNG chạy trong QueryBuilder.where() -> truyền số 1 thủ công (SKILL_NESTJS_BACKEND mục 10).
      .where('user.isActive = :statsActive', { statsActive: 1 })
      .andWhere('user.approvalStatus = :statsApproved', { statsApproved: ApprovalStatus.APPROVED });

    await this.leaveRequestsService.applyApproverScopeToUsers(qb, viewerId, viewerRole, scope);
    if (q.departmentId) qb.andWhere('user.departmentId = :statsDeptId', { statsDeptId: q.departmentId });
    if (q.requesterId) qb.andWhere('user.id = :statsRequesterId', { statsRequesterId: q.requesterId });

    const users = await qb.getMany();
    return users.map((u) => ({
      userId: u.id,
      departmentId: u.departmentId ?? null,
      departmentName: u.department?.name ?? null,
    }));
  }
}

/** Tên người gửi: user còn (kể cả xoá mềm, có hậu tố) -> snapshot khi đã xoá cứng. */
function requesterNameOf(l: LeaveRequest): string {
  if (l.requester) return l.requester.deletedAt ? `${l.requester.name} (đã xoá)` : l.requester.name;
  return `${l.requesterSnapshotName ?? `#${l.requesterSnapshotId ?? '?'}`} (đã xoá)`;
}
