import { Controller, Get, Post, Patch, Delete, Body, Param, UseGuards, Request, Query, Res, BadRequestException, ParseIntPipe } from '@nestjs/common';
import type { Response } from 'express';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { PermissionGuard } from '../../common/guards/permission.guard';
import { RequirePermission } from '../../common/decorators/require-permission.decorator';
import { GetPermissionScope } from '../../common/decorators/get-permission-scope.decorator';
import { LeaveRequestsService } from './leave-requests.service';
import { UploadsService } from '../uploads/uploads.service';
import { PresignAttachmentDto } from '../uploads/dto/presign-attachment.dto';
import { DiscardAttachmentsDto } from './dto/discard-attachments.dto';
import { QueryLeaveRequestsDto } from './dto/query-leave-requests.dto';
import { BulkLeaveIdsDto } from './dto/bulk-leave-ids.dto';
import { QueryLeaveStatsDto } from './dto/query-leave-stats.dto';
import { QueryLeaveStatsRequestsDto } from './dto/query-leave-stats-requests.dto';
import { LeaveRequestsStatsService } from './leave-requests-stats.service';
import { LeaveRequestsExportService } from './leave-requests-export.service';
import { ExportLeaveRequestsDto } from './dto/export-leave-requests.dto';
import { getClientIp } from '../../common/security/client-ip';
import { QueryLeaveCalendarDto } from './dto/query-leave-calendar.dto';
import { PermissionsService } from '../permissions/permissions.service';
import { Role } from '../../common/enums/role.enum';
import { PermissionScope } from '../../database/entities/role-permission.entity';

@Controller('leave-requests')
@UseGuards(JwtAuthGuard, PermissionGuard)
export class LeaveRequestsController {
  constructor(
    private leaveRequestsService: LeaveRequestsService,
    private uploadsService: UploadsService,
    private leaveRequestsStatsService: LeaveRequestsStatsService,
    private leaveRequestsExportService: LeaveRequestsExportService,
    private permissionsService: PermissionsService,
  ) { }

  // Presign đặt ở đây (không phải UploadsController chung) vì gắn đúng
  // permission `leave_requests.request` - chưa có leaveRequestId lúc gọi
  // (đang điền form tạo đơn), key trả về được gửi kèm khi POST / bên dưới.
  @Post('attachments/presign')
  @RequirePermission('leave_requests.request')
  async presignAttachment(@Body() dto: PresignAttachmentDto, @Request() req) {
    return this.uploadsService.presignAttachmentUpload(req.user.id, dto.contentType, dto.leaveType, dto.index);
  }

  // Dọn ảnh đã PUT lên B2 nhưng CHƯA gắn vào đơn nào (huỷ Modal / xoá khỏi
  // picker trước khi bấm "Tạo đơn") - xem comment chi tiết ở
  // LeaveRequestsService.discardOrphanAttachments().
  @Post('attachments/discard')
  @RequirePermission('leave_requests.request')
  async discardAttachments(@Body() dto: DiscardAttachmentsDto, @Request() req) {
    return this.leaveRequestsService.discardOrphanAttachments(req.user.id, dto.keys);
  }

  // [FIX] Trước đây gắn @RequirePermission('leave_requests.request') nên
  // `scope` luôn là scope của quyền "tạo đơn" (supports_scope=FALSE → NULL) →
  // isEligibleApprover() luôn false với Manager/Assistant/role tuỳ chỉnh → 403
  // (FE nuốt lỗi, hiện "Đơn này không có ảnh đính kèm"). Giờ KHÔNG gate bằng
  // `request` nữa: tự tra scope rộng nhất của `approve`/`view` (cùng cách
  // GET calendar). Chủ đơn vẫn xem được qua nhánh isOwner trong service.
  @Get(':id/attachment-urls')
  async getAttachmentUrls(@Param('id', ParseIntPipe) id: number, @Request() req) {
    const { id: userId, role, departmentId, positionId } = req.user;
    let scope: string | null = null;
    if (role !== Role.ADMIN) {
      const [approve, view] = await Promise.all([
        this.permissionsService.hasPermission(role, 'leave_requests.approve', departmentId, positionId),
        this.permissionsService.hasPermission(role, 'leave_requests.view', departmentId, positionId),
      ]);
      const scopes = [approve, view].filter((p) => p.allowed).map((p) => p.scope);
      scope = scopes.includes(PermissionScope.ALL)
        ? PermissionScope.ALL
        : scopes.includes(PermissionScope.DEPARTMENT)
          ? PermissionScope.DEPARTMENT
          : null;
    }
    return this.leaveRequestsService.getAttachmentViewUrls(id, userId, role, scope);
  }

  @Post()
  @RequirePermission('leave_requests.request')
  async create(@Body() dto: any, @Request() req) {
    return this.leaveRequestsService.create(dto, req.user.id);
  }

  // Sửa đơn (User báo lỡ set sai ngày) - hành động QUẢN TRỊ "sửa hộ", tách
  // hẳn quyền với `leave_requests.request` (chỉ tạo/xem đơn của CHÍNH
  // MÌNH). Không giới hạn ':id/...' đứng sau route tĩnh nào ở controller
  // này nên không có rủi ro route-order như 'poll'/'read-all' ở Thông báo.
  @Patch(':id')
  @RequirePermission('leave_requests.edit')
  async update(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: any,
    @Request() req,
    @GetPermissionScope() scope?: string | null,
  ) {
    return this.leaveRequestsService.update(
      id,
      dto,
      req.user.id,
      req.user.role,
      scope,
    );
  }

  // ── WEEK-MODE (phân trang theo TUẦN, lazy-load từng tuần) ───────────────────
  // Thay findAll()/findPending()/findHistory() ở 2 trang /nghi-phep và
  // /duyet-phep để dữ liệu lớn dần không làm lag. 3 route cũ bên dưới VẪN
  // giữ nguyên (không đổi contract) cho các nơi gọi khác. Route tĩnh
  // ('mine/...', 'pending/...', 'history/...') không đụng ':id/...' vì khác
  // segment cuối.
  @Get('mine/paged')
  @RequirePermission('leave_requests.request')
  async findMinePaged(@Request() req, @Query() query: QueryLeaveRequestsDto) {
    return this.leaveRequestsService.findMinePaged(req.user.id, query);
  }

  @Get('mine/pending-count')
  @RequirePermission('leave_requests.request')
  async countMyPending(@Request() req) {
    return this.leaveRequestsService.countMyPending(req.user.id);
  }

  // ── LỊCH THÁNG ──────────────────────────────────────────────────────────────
  // /mine/calendar: đơn CỦA MÌNH (trang /nghi-phep). /calendar: đơn người khác trong
  // phạm vi `leave_requests.view` (trang /duyet-phep); đơn đang CHỜ DUYỆT chỉ trả cho
  // người có thêm `leave_requests.approve` (giống tách tab Chờ duyệt / Lịch sử).
  @Get('mine/calendar')
  @RequirePermission('leave_requests.request')
  async findMineCalendar(@Request() req, @Query() query: QueryLeaveCalendarDto) {
    return this.leaveRequestsService.findMineCalendar(req.user.id, query);
  }

  @Get('calendar')
  @RequirePermission('leave_requests.view')
  async findCalendar(
    @Request() req,
    @Query() query: QueryLeaveCalendarDto,
    @GetPermissionScope() scope?: string | null,
  ) {
    const approve = await this.permissionsService.hasPermission(
      req.user.role,
      'leave_requests.approve',
      req.user.departmentId,
      req.user.positionId,
    );
    const includePending = req.user.role === Role.ADMIN || approve.allowed;
    return this.leaveRequestsService.findScopedCalendar(req.user.id, req.user.role, scope, query, includePending);
  }

  @Get('pending/paged')
  @RequirePermission('leave_requests.approve')
  async findPendingPaged(
    @Request() req,
    @Query() query: QueryLeaveRequestsDto,
    @GetPermissionScope() scope?: string | null,
  ) {
    return this.leaveRequestsService.findPendingPaged(req.user.id, req.user.role, scope, query);
  }

  @Get('pending/count')
  @RequirePermission('leave_requests.approve')
  async countPending(@Request() req, @GetPermissionScope() scope?: string | null) {
    return this.leaveRequestsService.countPending(req.user.id, req.user.role, scope);
  }

  @Get('history/paged')
  @RequirePermission('leave_requests.view')
  async findHistoryPaged(
    @Request() req,
    @Query() query: QueryLeaveRequestsDto,
    @GetPermissionScope() scope?: string | null,
  ) {
    return this.leaveRequestsService.findHistoryPaged(req.user.id, req.user.role, scope, query);
  }

  // Thống kê nghỉ phép (tab "Thống kê" trang Duyệt phép) - cùng quyền + scope với tab
  // Lịch sử (`leave_requests.view`). Route tĩnh 'stats' không đụng ':id/...' (khác số segment).
  @Get('stats')
  @RequirePermission('leave_requests.view')
  async getStats(
    @Request() req,
    @Query() query: QueryLeaveStatsDto,
    @GetPermissionScope() scope?: string | null,
  ) {
    return this.leaveRequestsStatsService.getStats(query, req.user.id, req.user.role, scope);
  }

  // Mini Table đơn nghỉ đứng sau Card/Chart của tab Thống kê (drill-down) - cùng quyền + scope với 'stats'.
  @Get('stats/requests')
  @RequirePermission('leave_requests.view')
  async getStatsRequests(
    @Request() req,
    @Query() query: QueryLeaveStatsRequestsDto,
    @GetPermissionScope() scope?: string | null,
  ) {
    return this.leaveRequestsStatsService.getRequests(query, req.user.id, req.user.role, scope);
  }

  // ── XUẤT EXCEL THỐNG KÊ NGHỈ PHÉP (PLAN_WITHDRAWAL_LEAVE_EXPORT L3) ─────────────────────
  // Gate `leave_requests.approve` + scope CỦA CHÍNH KEY NÀY (xem LeaveRequestsExportService.resolveScope).
  // Route tĩnh 'export'/'export/preview' (POST) không đụng ':id/...' (khác số segment).
  @Post('export/preview')
  @RequirePermission('leave_requests.approve')
  async previewExport(
    @Request() req,
    @Body() dto: ExportLeaveRequestsDto,
    @GetPermissionScope() scope?: string | null,
  ) {
    return this.leaveRequestsExportService.preview(dto, {
      id: req.user.id,
      role: req.user.role,
      name: req.user.name,
      approveScope: scope,
    });
  }

  @Post('export')
  @RequirePermission('leave_requests.approve')
  async exportExcel(
    @Request() req,
    @Body() dto: ExportLeaveRequestsDto,
    @Res() res: Response,
    @GetPermissionScope() scope?: string | null,
  ) {
    const { buffer, filename } = await this.leaveRequestsExportService.export(
      dto,
      { id: req.user.id, role: req.user.role, name: req.user.name, approveScope: scope },
      getClientIp(req) ?? req.ip,
      req.headers?.['user-agent'],
    );
    res.set({
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      // filename* (RFC 5987) để tên file có dấu/khoảng trắng tải đúng tên trên mọi trình duyệt.
      'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`,
    });
    res.send(buffer);
  }

  // ── THÙNG RÁC + XOÁ (xem LeaveRequestsService.trash/hardDelete) ─────────────
  // Xem thùng rác dùng chung quyền `view` (cùng phạm vi lịch sử duyệt); mọi
  // hành động xoá gate `leave_requests.delete` (có scope, mặc định chỉ Admin).
  // Đơn PENDING chỉ chủ đơn huỷ được (PATCH :id/cancel bên dưới) - `:id/trash`
  // từ chối pending với MỌI role. Route tĩnh 'trash/...'/'bulk-trash' không đụng
  // ':id/...' (khác số segment / method).
  @Get('trash/paged')
  @RequirePermission('leave_requests.view')
  async findTrashPaged(
    @Request() req,
    @Query() query: QueryLeaveRequestsDto,
    @GetPermissionScope() scope?: string | null,
  ) {
    return this.leaveRequestsService.findTrashPaged(req.user.id, req.user.role, scope, query);
  }

  @Post('bulk-trash')
  @RequirePermission('leave_requests.delete')
  async bulkTrash(
    @Body() dto: BulkLeaveIdsDto,
    @Request() req,
    @GetPermissionScope() scope?: string | null,
  ) {
    return this.leaveRequestsService.bulkTrash(dto.ids, req.user.id, req.user.role, scope);
  }

  @Post('trash/bulk-delete')
  @RequirePermission('leave_requests.delete')
  async bulkHardDelete(
    @Body() dto: BulkLeaveIdsDto,
    @Request() req,
    @GetPermissionScope() scope?: string | null,
  ) {
    return this.leaveRequestsService.bulkHardDelete(dto.ids, req.user.id, req.user.role, scope);
  }

  @Get()
  @RequirePermission('leave_requests.request')
  async findAll(@Request() req) {
    return this.leaveRequestsService.findAll(req.user.id);
  }
  
  @Get('pending')
  @RequirePermission('leave_requests.approve')
  async findPending(@Request() req, @GetPermissionScope() scope?: string | null) {
    return this.leaveRequestsService.findPending(req.user.id, req.user.role, scope);
  }
  
  @Get('history')
  @RequirePermission('leave_requests.view')
  async findHistory(@Request() req, @GetPermissionScope() scope?: string | null) {
    return this.leaveRequestsService.findHistory(req.user.id, req.user.role, scope);
  }

  @Get('approved-range')
  @RequirePermission('leave_requests.view')
  async findApprovedInRange(
    @Query('from') from: string,
    @Query('to') to: string,
  ) {
    const dateRegex = /^\d{4}-\d{2}-\d{2}$/;
    if (!from || !to || !dateRegex.test(from) || !dateRegex.test(to)) {
      throw new BadRequestException('from/to phải theo định dạng YYYY-MM-DD');
    }
    // Không lọc theo role của người gọi - xem comment ở service. Route này
    // chỉ phục vụ bảng tổng hợp chấm công nội bộ (đã có JwtAuthGuard ở class).
    return this.leaveRequestsService.findApprovedInRange(from, to);
  }
  
  @Patch(':id/approve')
  @RequirePermission('leave_requests.approve')
  async approve(@Param('id', ParseIntPipe) id: number, @Request() req, @GetPermissionScope() scope?: string | null) {
    return this.leaveRequestsService.approve(
      id,
      req.user.id,
      req.user.role,
      scope,
    );
  }
  
  @Patch(':id/reject')
  @RequirePermission('leave_requests.approve')
  async reject(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: { reason: string },
    @Request() req,
    @GetPermissionScope() scope?: string | null,
  ) {
    return this.leaveRequestsService.reject(
      id,
      req.user.id,
      body.reason,
      req.user.role,
      scope,
    );
  }
  
  @Patch(':id/cancel')
  @RequirePermission('leave_requests.request')
  async cancel(@Param('id', ParseIntPipe) id: number, @Request() req) {
    return this.leaveRequestsService.cancel(
      id,
      req.user.id
    );
  }

  // Chuyển đơn ĐÃ DUYỆT/TỪ CHỐI vào thùng rác (nút "Huỷ" ở tab Lịch sử).
  @Patch(':id/trash')
  @RequirePermission('leave_requests.delete')
  async trash(@Param('id', ParseIntPipe) id: number, @Request() req, @GetPermissionScope() scope?: string | null) {
    return this.leaveRequestsService.trash(id, req.user.id, req.user.role, scope);
  }

  // Xoá vĩnh viễn - CHỈ đơn đã ở thùng rác (service chặn nếu chưa có cancelled_at).
  @Delete(':id')
  @RequirePermission('leave_requests.delete')
  async hardDelete(@Param('id', ParseIntPipe) id: number, @Request() req, @GetPermissionScope() scope?: string | null) {
    return this.leaveRequestsService.hardDelete(id, req.user.id, req.user.role, scope);
  }
}