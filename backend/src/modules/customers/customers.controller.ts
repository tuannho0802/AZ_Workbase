import { Controller, Get, Post, Body, Patch, Param, Delete, Query, UseGuards, UploadedFile, UseInterceptors, Res, ParseIntPipe } from '@nestjs/common';
import { safeLimit, safePage, safeSortOrder } from '../../common/utils/pagination.util';
import { parseStatsWindow } from './helpers/stats-window.util';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Response } from 'express';
import { ApiTags, ApiOperation, ApiResponse, ApiBearerAuth, ApiConsumes, ApiBody } from '@nestjs/swagger';
import 'multer';
import { CustomersService } from './customers.service';
import { CustomersImportService } from './customers.import.service';
import { CustomersExportService } from './customers-export.service';
import { CustomersInvalidStatsService } from './customers-invalid-stats.service';
import { CustomersPeriodStatsService } from './customers-period-stats.service';
import { QueryCustomerPeriodStatsDto } from './dto/query-customer-period-stats.dto';
import { CreateCustomerDto } from './dto/create-customer.dto';
import { UpdateCustomerDto } from './dto/update-customer.dto';
import { CustomerFiltersDto } from './dto/customer-filters.dto';
import { ImportCustomerDto } from './dto/import-customer.dto';
import { BulkAssignDto } from './dto/bulk-assign.dto';
import { BulkRemoveUtmDto } from './dto/bulk-remove-utm.dto';
import { BulkStatusDto } from './dto/bulk-status.dto';
import { CustomersBulkService } from './customers-bulk.service';
import { UpdateAssignmentDto } from './dto/update-assignment.dto';
import { CreateCustomerNoteDto } from './dto/create-customer-note.dto';
import { UpdateCustomerNoteDto } from './dto/update-customer-note.dto';
import { CreateDepositDto } from './dto/create-deposit.dto';
import { UpdateDepositNoteDto } from './dto/update-deposit-note.dto';
import { CreateWithdrawalDto } from './dto/create-withdrawal.dto';
import { UpdateWithdrawalNoteDto } from './dto/update-withdrawal-note.dto';
import { CustomersWithdrawalsService } from './customers-withdrawals.service';
import { CustomerHistoryService } from './customer-history.service';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { PermissionGuard } from '../../common/guards/permission.guard';
import { RequirePermission } from '../../common/decorators/require-permission.decorator';
import { GetUser } from '../../common/decorators/get-user.decorator';
import { GetPermissionScope } from '../../common/decorators/get-permission-scope.decorator';
import { CacheControlInterceptor } from '../../common/interceptors/cache-control.interceptor';

@ApiTags('Customers')
@ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PermissionGuard)
@Controller('customers')
export class CustomersController {
  constructor(
    private readonly customersService: CustomersService,
    private readonly customersImportService: CustomersImportService,
    private readonly customersExportService: CustomersExportService,
    private readonly customersInvalidStatsService: CustomersInvalidStatsService,
    private readonly customersPeriodStatsService: CustomersPeriodStatsService,
    private readonly customersBulkService: CustomersBulkService,
    private readonly customersWithdrawalsService: CustomersWithdrawalsService,
    private readonly customerHistoryService: CustomerHistoryService,
  ) {}

  @Get('stats')
  @RequirePermission('customers.view')
  @ApiOperation({ summary: 'Lấy thống kê khách hàng (Option A - Theo quyền)' })
  async getStats(
    @GetUser() user: any,
    @GetPermissionScope() scope: string | null | undefined,
    @Query() filters: CustomerFiltersDto,
  ) {
    return this.customersService.getStats(user.id, user.role, scope, filters);
  }

  @Get('stats/period')
  @RequirePermission('customers.view')
  @ApiOperation({
    summary:
      'Thống kê khách theo giai đoạn Ngày/Tuần/Tháng/Năm: giai đoạn NHẬP (inputDate), XỬ LÝ (đã chốt - closedDate), NẠP (depositDate) + số nạp tương ứng - phạm vi = phạm vi danh sách khách',
  })
  async getPeriodStats(
    @GetUser() user: any,
    @GetPermissionScope() scope: string | null | undefined,
    @Query() query: QueryCustomerPeriodStatsDto,
  ) {
    return this.customersPeriodStatsService.getPeriodStats(query, user.id, user.role, scope);
  }

  @Get('stats/today')
  @RequirePermission('customers.view')
  @ApiOperation({ summary: 'Lấy danh sách khách hàng mới hôm nay' })
  async getStatsToday(
    @GetUser() user: any,
    @GetPermissionScope() scope: string | null | undefined,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    // STATS-SYNC-01: from/to = kỳ đang xem ở khối "Thống kê theo giai đoạn" (thiếu cả 2 = hành vi cũ).
    return this.customersService.getStatsToday(user.id, user.role, scope, parseStatsWindow(from, to));
  }

  @Get('stats/by-status')
  @RequirePermission('customers.view')
  @ApiOperation({ summary: 'Lấy danh sách khách hàng theo trạng thái chốt' })
  async getStatsByStatus(
    @GetUser() user: any,
    @GetPermissionScope() scope: string | null | undefined,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    // STATS-SYNC-01: from/to = kỳ đang xem ở khối "Thống kê theo giai đoạn" (thiếu cả 2 = hành vi cũ).
    return this.customersService.getStatsByStatus(user.id, user.role, scope, parseStatsWindow(from, to));
  }

  @Get('stats/deposits')
  @RequirePermission('customers.view')
  @ApiOperation({ summary: 'Lấy danh sách nạp tiền cho Dashboard (hỗ trợ lọc theo ngày)' })
  async getAllDepositsStats(
    @GetUser() user: any,
    @GetPermissionScope() scope: string | null | undefined,
    @Query('startDate') startDate?: string,
    @Query('endDate') endDate?: string,
    @Query('sortBy') sortBy?: string,
    @Query('sortOrder') sortOrder?: string,
  ) {
    // SORT-01: `?sortOrder=asc` (chữ thường) trước đây làm TypeORM ném lỗi -> 500.
    return this.customersService.getAllDepositsStats(user.id, user.role, startDate, endDate, sortBy, safeSortOrder(sortOrder), scope);
  }

  @Get('stats/withdrawals')
  @RequirePermission('customers.view')
  @ApiOperation({ summary: 'Lấy danh sách rút tiền cho Dashboard (hỗ trợ lọc theo ngày)' })
  async getAllWithdrawalsStats(
    @GetUser() user: any,
    @GetPermissionScope() scope: string | null | undefined,
    @Query('startDate') startDate?: string,
    @Query('endDate') endDate?: string,
  ) {
    return this.customersService.getAllWithdrawalsStats(user.id, user.role, startDate, endDate, scope);
  }

  @Get('reports/invalid-data')
  @RequirePermission('customers.invalid_report')
  @ApiOperation({
    summary:
      'Report: khách hàng có data không hợp lệ (Ngày nhập sai, thiếu SĐT, thiếu Email, v.v.) - CHỈ ADMIN',
  })
  async getInvalidDataReport(
    @GetUser() user: any,
    @GetPermissionScope() scope: string | null | undefined,
    @Query('invalidType') invalidType?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('search') search?: string,
    @Query('status') status?: string,
    @Query('salesUserId') salesUserId?: string,
    @Query('marketingUserId') marketingUserId?: string,
    @Query('creatorId') creatorId?: string,
    @Query('joinedGroups') joinedGroups?: 'joined' | 'not_joined',
    @Query('groupId') groupId?: string,
    // ⚠️ MỚI (yêu cầu người dùng): thêm 2 khoảng ngày lọc RIÊNG - `dateFrom`/
    // `dateTo` lọc "Ngày nhập" (inputDate, ngày người nhập tự chọn) và
    // `createdAtFrom`/`createdAtTo` lọc "Ngày nhập thực tế" (createdAt, có
    // giờ:phút) - ĐÚNG tên param dùng chung với getUnassigned()/getAssigned()
    // ở /chia-data để nhất quán toàn hệ thống.
    @Query('dateFrom') dateFrom?: string,
    @Query('dateTo') dateTo?: string,
    @Query('createdAtFrom') createdAtFrom?: string,
    @Query('createdAtTo') createdAtTo?: string,
  ) {
    return this.customersService.getInvalidDataReport(
      user.id,
      user.role,
      invalidType,
      safePage(page),
      safeLimit(limit, 20, 200),
      scope,
      search,
      status,
      salesUserId ? parseInt(salesUserId, 10) : undefined,
      marketingUserId ? parseInt(marketingUserId, 10) : undefined,
      creatorId ? parseInt(creatorId, 10) : undefined,
      joinedGroups,
      groupId ? parseInt(groupId, 10) : undefined,
      dateFrom,
      dateTo,
      createdAtFrom,
      createdAtTo,
    );
  }

  @Get('reports/invalid-data/stats')
  @RequirePermission('customers.invalid_report')
  @ApiOperation({
    summary:
      'Thống kê data lỗi (tab Thống kê của trang invalid-data): tổng quan mọi loại lỗi + chi tiết trùng SĐT/Email (KPI, xu hướng, Top người nhập, Top cụm trùng)',
  })
  async getInvalidDataStats(
    @GetUser() user: any,
    @GetPermissionScope() scope: string | null | undefined,
    @Query('invalidType') invalidType?: string,
    // Kỳ thống kê theo "Ngày nhập thực tế" (giờ VN, YYYY-MM-DD). Không truyền = toàn bộ thời gian.
    @Query('dateFrom') dateFrom?: string,
    @Query('dateTo') dateTo?: string,
  ) {
    return this.customersInvalidStatsService.getStats(
      user.id,
      user.role,
      scope,
      invalidType || 'duplicate_phone',
      dateFrom,
      dateTo,
    );
  }

  @Post('import')
  @RequirePermission('customers.import')
  // [AGENT] Giới hạn 5MB ngay tại multer (trước đây không giới hạn -> cả file bị nạp vào RAM rồi mới kiểm tra)
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 5 * 1024 * 1024, files: 1 } }))
  @ApiOperation({ summary: 'Import dữ liệu khách hàng từ file Excel' })
  @ApiConsumes('multipart/form-data')
  @ApiBody({ type: ImportCustomerDto })
  async importExcel(@UploadedFile() file: Express.Multer.File, @GetUser('id') userId: number) {
    return this.customersImportService.importExcel(file, userId);
  }

  @Get('export')
  @RequirePermission('customers.export')
  @ApiOperation({
    summary:
      'Xuất Excel danh sách khách hàng (kèm sheet Ghi chú) - dữ liệu ĐỒNG BỘ TUYỆT ĐỐI với bảng đang hiển thị ở trang Khách hàng (cùng RBAC/scope, cùng bộ filter, cùng field bị ẩn theo UI Visibility)',
  })
  async exportExcel(
    @GetUser() user: any,
    @Query() filters: CustomerFiltersDto,
    @GetPermissionScope() scope: string | null | undefined,
    @Res() res: Response,
  ) {
    const { buffer, filename } = await this.customersExportService.exportCustomers(
      filters,
      user.id,
      user.role,
      scope,
      user.departmentId,
      user.positionId,
      user.isRootAdmin,
      user.name,
    );
    res.set({
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      // encodeURIComponent để tên file có dấu tiếng Việt/khoảng trắng vẫn
      // tải xuống đúng tên trên mọi trình duyệt (RFC 5987 - filename*), cùng
      // pattern với attendance-export.controller.ts.
      'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`,
    });
    res.send(buffer);
  }

  @Patch('bulk-assign')
  @RequirePermission('customers.assign')
  @ApiOperation({ summary: 'Bàn giao Khách hàng hàng loạt cho Sales' })
  async bulkAssign(
    @Body() dto: BulkAssignDto,
    @GetUser() user: any,
    @GetPermissionScope() scope: string | null | undefined,
  ) {
    return this.customersService.bulkAssign(
      dto.customerIds,
      dto.salesUserIds,
      user.id,
      user.role,
      dto.reason,
      scope,
    );
  }

  // Khai TRƯỚC `@Patch(':id')` (Nest khớp theo thứ tự).
  // Khai TRƯỚC `@Patch(':id')`. Cùng permission với sửa 1 khách (`customers.edit`).
  @Patch('bulk-status')
  @RequirePermission('customers.edit')
  @ApiOperation({
    summary:
      'Đổi trạng thái nhiều khách hàng (≤ 500) - trả { succeeded, unchanged, failed, operationId, undoExpiresInSeconds }. Hoàn tác 5 phút qua POST /bulk-operations/:id/undo',
  })
  bulkStatus(
    @Body() dto: BulkStatusDto,
    @GetUser() user: any,
    @GetPermissionScope() scope: string | null | undefined,
  ) {
    return this.customersBulkService.bulkUpdateStatus(dto.customerIds, dto.status, user, scope);
  }

  @Patch('bulk-remove-utm')
  @RequirePermission('customers.edit')
  @ApiOperation({ summary: 'Gỡ UTM khỏi nhiều khách hàng - từng khách vẫn qua update() (scope + audit), trả { succeeded, failed }' })
  bulkRemoveUtm(
    @Body() dto: BulkRemoveUtmDto,
    @GetUser() user: any,
    @GetPermissionScope() scope: string | null | undefined,
  ) {
    return this.customersService.bulkRemoveUtm(dto.utmId, dto.customerIds, user, scope);
  }

  @Get('unassigned')
  @RequirePermission('customers.view')
  @ApiOperation({ summary: 'Lấy danh sách khách hàng chưa assign (salesUserId IS NULL)' })
  getUnassigned(
    @GetUser() user: any,
    @Query() filters: CustomerFiltersDto,
    @GetPermissionScope() scope: string | null | undefined,
  ) {
    return this.customersService.getUnassigned(filters, user.id, user.role, scope);
  }

  @Get('assigned')
  @RequirePermission('customers.view')
  @ApiOperation({ summary: 'Lấy danh sách khách hàng đã gán cho Sales (có phân quyền theo role)' })
  async getAssigned(
    @GetUser() user: any,
    @GetPermissionScope() scope: string | null | undefined,
    @Query('page') page = '1',
    @Query('limit') limit = '20',
    @Query('salesUserId') salesUserId?: string,
    @Query('sourceUserId') sourceUserId?: string,
    @Query('search') search?: string,
    @Query('status') status?: string,
    @Query('dateFrom') dateFrom?: string,
    @Query('dateTo') dateTo?: string,
    @Query('createdAtFrom') createdAtFrom?: string,
    @Query('createdAtTo') createdAtTo?: string,
    @Query('primaryUserId') primaryUserId?: string,
    @Query('sharedUserId') sharedUserId?: string,
  ) {
    return this.customersService.getAssigned({
      page: safePage(page),
      limit: safeLimit(limit, 20, 200),
      salesUserId: salesUserId ? parseInt(salesUserId, 10) : null,
      sourceUserId: sourceUserId ? parseInt(sourceUserId, 10) : null,
      search,
      status,
      dateFrom,
      dateTo,
      createdAtFrom,
      createdAtTo,
      primaryUserId: primaryUserId ? parseInt(primaryUserId, 10) : null,
      sharedUserId: sharedUserId ? parseInt(sharedUserId, 10) : null,
      userId: user.id,
      userRole: user.role,
      scope,
    });
  }

  @Patch('assignments/:id')
  @RequirePermission('customers.assign')
  @ApiOperation({
    summary: 'Sửa 1 lượt gán data (đổi người nhận hoặc lý do) - quyền kiểm tra chi tiết trong service',
  })
  async updateAssignment(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateAssignmentDto,
    @GetUser() user: any,
    @GetPermissionScope() scope: string | null | undefined,
  ) {
    return this.customersService.updateAssignment(id, dto, user.id, user.role, scope);
  }

  @Patch('assignments/:id/reclaim')
  @RequirePermission('customers.assign')
  @ApiOperation({
    summary: 'Thu hồi 1 lượt gán data - quyền kiểm tra chi tiết trong service',
  })
  async reclaimAssignment(
    @Param('id', ParseIntPipe) id: number,
    @GetUser() user: any,
    @GetPermissionScope() scope: string | null | undefined,
  ) {
    return this.customersService.reclaimAssignment(id, user.id, user.role, scope);
  }

  @Post()
  @RequirePermission('customers.create')
  @ApiOperation({ summary: 'Tạo khách hàng mới' })
  @ApiResponse({ status: 201, description: 'Khách hàng tạo thành công' })
  @ApiResponse({ status: 400, description: 'Lỗi validation hoặc trùng số điện thoại' })
  create(@GetUser() user: any, @Body() createCustomerDto: CreateCustomerDto) {
    return this.customersService.create(createCustomerDto, user.id, user);
  }

  @Get()
  @RequirePermission('customers.view')
  @UseInterceptors(new CacheControlInterceptor(0, true))
  @ApiOperation({ summary: 'Lấy danh sách khách hàng (có phân quyền)' })
  @ApiResponse({ status: 200, description: 'Trả về danh sách khách hàng và thông tin phân trang' })
  findAll(
    @GetUser() user: any,
    @Query() filters: CustomerFiltersDto,
    @GetPermissionScope() scope: string | null | undefined,
  ) {
    return this.customersService.findAll(
      filters,
      user.id,
      user.role,
      scope,
      user.departmentId,
      user.positionId,
      user.isRootAdmin,
    );
  }

  @Get('creators')
  @RequirePermission('customers.view')
  @ApiOperation({ summary: 'Danh sách "Người nhập Data" - chỉ user đã từng tạo >=1 khách hàng, dùng cho dropdown filter (tách riêng khỏi Marketing vì người nhập data có thể ở phòng ban khác)' })
  getCreators() {
    return this.customersService.getCreatorsList();
  }

  @Get('trash')
  @RequirePermission('customers.trash_manage')
  @ApiOperation({ summary: 'Lấy danh sách khách hàng đã xóa mềm' })
  getTrash(@Query() filters: CustomerFiltersDto) {
    return this.customersService.getTrash(filters);
  }

  @Patch('trash/:id/restore')
  @RequirePermission('customers.trash_manage')
  @ApiOperation({ summary: 'Khôi phục khách hàng từ trash' })
  restore(@Param('id', ParseIntPipe) id: number, @GetUser() user: any) {
    return this.customersService.restore(id, user.id);
  }

  @Delete('trash/:id/hard-delete')
  @RequirePermission('customers.hard_delete')
  @ApiOperation({ summary: 'Xóa vĩnh viễn khách hàng (Hard Delete)' })
  hardDelete(@Param('id', ParseIntPipe) id: number, @GetUser() user: any) {
    return this.customersService.hardDelete(id, user.id);
  }

  /**
   * ⚠️ MỚI: Kiểm tra trùng SĐT/Email TRƯỚC khi tạo khách hàng - phục vụ
   * Modal cảnh báo ở FE ("SĐT này đã được X thêm, vẫn muốn tạo?"). Cố tình
   * gắn `customers.create` (KHÔNG phải `customers.view`) - vì đây chính là
   * bước tiền-tạo, người gọi chắc chắn đã có quyền tạo khách hàng rồi.
   *
   * Đặt route TĨNH này TRƯỚC `@Get(':id')` bên dưới - NestJS khớp route
   * theo đúng thứ tự khai báo, nếu đảo ngược thứ tự thì `/check-duplicate`
   * sẽ bị nuốt nhầm vào `:id` (lỗi 400 "id không hợp lệ").
   */
  @Get('check-duplicate')
  @RequirePermission('customers.create')
  @ApiOperation({
    summary:
      'Kiểm tra SĐT/Email đã tồn tại ở khách hàng khác chưa (mọi phạm vi, KHÔNG chỉ trong quyền xem của người gọi) - trả về thông tin tối thiểu (tên người tạo/sales, tên nhóm), KHÔNG trả full record',
  })
  checkDuplicateContact(
    @Query('phone') phone?: string,
    @Query('email') email?: string,
    @Query('excludeId') excludeId?: string,
  ) {
    return this.customersService.checkDuplicateContact(
      phone,
      email,
      excludeId ? +excludeId : undefined,
    );
  }

  @Get(':id/locate')
  @RequirePermission('customers.view')
  @UseInterceptors(new CacheControlInterceptor(0, true))
  @ApiOperation({ summary: 'Xác định trang chứa khách hàng trong danh sách (deep-link /customers?id=X)' })
  @ApiResponse({ status: 200, description: '{ found, position, page, limit } theo đúng bộ lọc + sắp xếp + phân quyền hiện tại' })
  locateInList(
    @GetUser() user: any,
    @Param('id', ParseIntPipe) id: number,
    @Query() filters: CustomerFiltersDto,
    @GetPermissionScope() scope: string | null | undefined,
  ) {
    return this.customersService.locateInList(id, filters, user.id, user.role, scope);
  }

  @Get(':id')
  @RequirePermission('customers.view')
  @ApiOperation({ summary: 'Lấy thông tin chi tiết khách hàng' })
  @ApiResponse({ status: 200, description: 'Chi tiết khách hàng (kèm Sales, Department, Deposits, Notes)' })
  @ApiResponse({ status: 404, description: 'Không tìm thấy khách hàng hoặc không có quyền xem' })
  findOne(
    @GetUser() user: any,
    @Param('id', ParseIntPipe) id: number,
    @GetPermissionScope() scope: string | null | undefined,
  ) {
    return this.customersService.findOne(
      id,
      user.id,
      user.role,
      scope,
      user.departmentId,
      user.positionId,
      user.isRootAdmin,
    );
  }

  @Post(':id/notes')
  @RequirePermission('customer_notes.create')
  @ApiOperation({ summary: 'Thêm ghi chú khách hàng' })
  async createNote(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: CreateCustomerNoteDto,
    @GetUser() user: any,
    @GetPermissionScope() scope: string | null | undefined,
  ) {
    return this.customersService.createNote(id, dto, user.id, user.role, scope);
  }

  @Patch(':id/notes/:noteId')
  @ApiOperation({ summary: 'Sửa ghi chú khách hàng (Check quyền trong service)' })
  async updateNote(
    @Param('id', ParseIntPipe) id: number,
    @Param('noteId', ParseIntPipe) noteId: number,
    @Body() dto: UpdateCustomerNoteDto,
    @GetUser() user: any,
  ) {
    return this.customersService.updateNote(id, noteId, dto, user.id, user.role, user.departmentId);
  }

  @Delete(':id/notes/:noteId')
  @ApiOperation({ summary: 'Xoá ghi chú khách hàng (Check quyền trong service)' })
  async deleteNote(
    @Param('id', ParseIntPipe) id: number,
    @Param('noteId', ParseIntPipe) noteId: number,
    @GetUser() user: any,
  ) {
    return this.customersService.deleteNote(id, noteId, user.id, user.role, user.departmentId);
  }

  @Post(':id/deposits')
  // ⚠️ FIX BUG THẬT (cùng nguyên nhân với PATCH group-memberships - xem
  // `customer-group-memberships.controller.ts`): route này SÓT LẠI
  // permission key CŨ `customers.manage` sau khi migration
  // `1778900000000-SplitCustomersManagePermission` tách quyền sửa khách
  // hàng thành `customers.create`/`customers.edit`. `customers.manage` chỉ
  // được seed cho admin/assistant/manager, KHÔNG tự có ở Employee dù
  // Employee đã có `customers.edit` - Sales tạo/sửa KH bình thường được
  // nhưng KHÔNG NẠP ĐƯỢC TIỀN (FTD) cho khách của chính mình, 403 im lặng.
  // Đổi sang `customers.edit` cho nhất quán: ai sửa được thông tin KH thì
  // cũng ghi nhận được deposit của KH đó.
  @RequirePermission('customers.edit')
  @ApiOperation({ summary: 'Thêm nạp tiền cho khách hàng - phạm vi kiểm tra trong service (giống findOne)' })
  async createDeposit(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: CreateDepositDto,
    @GetUser() user: any,
    @GetPermissionScope() scope: string | null | undefined,
  ) {
    return this.customersService.createDeposit(id, dto, user.id, user.role, scope);
  }

  @Get(':id/deposits')
  @RequirePermission('customers.view')
  @ApiOperation({ summary: 'Lấy danh sách nạp tiền (5 bản ghi gần nhất)' })
  async getDeposits(
    @Param('id', ParseIntPipe) id: number,
    @GetUser() user: any,
    @GetPermissionScope() scope: string | null | undefined,
  ) {
    return this.customersService.getDeposits(id, user.id, user.role, scope);
  }

  // ── RÚT TIỀN (PLAN_WITHDRAWAL_LEAVE_EXPORT W2) - dùng lại permission có sẵn, KHÔNG key mới:
  // tạo/sửa ghi chú = `customers.edit` (cùng key nạp tiền), xem = `customers.view`, xoá = `customers.delete`.
  // Phạm vi khách kiểm tra trong service (ngoài phạm vi -> 404). Route 2 đoạn `withdrawals/:id` khai báo
  // trước `@Patch(':id')`/`@Delete(':id')` nên không bị route 1 đoạn nuốt.
  @Post(':id/withdrawals')
  @RequirePermission('customers.edit')
  @ApiOperation({ summary: 'Thêm phiếu rút tiền cho khách hàng - phạm vi kiểm tra trong service' })
  async createWithdrawal(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: CreateWithdrawalDto,
    @GetUser() user: any,
    @GetPermissionScope() scope: string | null | undefined,
  ) {
    return this.customersWithdrawalsService.create(id, dto, user.id, user.role, scope);
  }

  @Get(':id/withdrawals')
  @RequirePermission('customers.view')
  @ApiOperation({ summary: 'Danh sách phiếu rút tiền của khách (mới nhất trước, tối đa 50)' })
  async getWithdrawals(
    @Param('id', ParseIntPipe) id: number,
    @GetUser() user: any,
    @GetPermissionScope() scope: string | null | undefined,
  ) {
    return this.customersWithdrawalsService.list(id, user.id, user.role, scope);
  }

  @Get(':id/finance-summary')
  @RequirePermission('customers.view')
  @ApiOperation({ summary: '3 chỉ số toàn thời gian của 1 khách: Tổng nạp / Đã rút / Nạp thực (nạp - rút)' })
  async getFinanceSummary(
    @Param('id', ParseIntPipe) id: number,
    @GetUser() user: any,
    @GetPermissionScope() scope: string | null | undefined,
  ) {
    return this.customersWithdrawalsService.getFinanceSummary(id, user.id, user.role, scope);
  }

  @Patch('withdrawals/:id')
  @RequirePermission('customers.edit')
  @ApiOperation({ summary: 'Sửa ghi chú phiếu rút tiền (không sửa được số tiền)' })
  async updateWithdrawalNote(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateWithdrawalNoteDto,
    @GetUser() user: any,
    @GetPermissionScope() scope: string | null | undefined,
  ) {
    return this.customersWithdrawalsService.updateNote(id, dto, user.id, user.role, scope);
  }

  @Delete('withdrawals/:id')
  @RequirePermission('customers.delete')
  @ApiOperation({ summary: 'Xoá phiếu rút tiền - cùng key `customers.delete` với xoá phiếu nạp' })
  async deleteWithdrawal(
    @Param('id', ParseIntPipe) id: number,
    @GetUser() user: any,
    @GetPermissionScope() scope: string | null | undefined,
  ) {
    return this.customersWithdrawalsService.remove(id, user.id, user.role, scope);
  }

  @Get(':id/history')
  @RequirePermission('customers.view')
  @ApiOperation({
    summary:
      'Lịch sử cập nhật của 1 khách (tab trong Chi tiết khách hàng): log từ Nhật ký hệ thống - sửa thông tin, ghi chú, nạp / rút, chia data, nhóm - kèm người thực hiện và dữ liệu trước / sau',
  })
  getHistory(
    @Param('id', ParseIntPipe) id: number,
    @GetUser() user: any,
    @GetPermissionScope() scope: string | null | undefined,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('userId') userId?: string,
    @Query('action') action?: string,
  ) {
    return this.customerHistoryService.getHistory(
      id,
      {
        id: user.id,
        role: user.role,
        departmentId: user.departmentId,
        positionId: user.positionId,
        isRootAdmin: user.isRootAdmin,
      },
      scope,
      { page, limit, userId, action },
    );
  }

  @Get(':id/assignment-history')
  @RequirePermission('customers.view')
  @ApiOperation({ summary: 'Lịch sử gán data của 1 khách hàng' })
  async getAssignmentHistory(
    @Param('id', ParseIntPipe) id: number,
    @GetUser() user: any,
    @GetPermissionScope() scope: string | null | undefined,
  ) {
    return this.customersService.getAssignmentHistory(id, user.id, user.role, scope);
  }

  // Sửa GHI CHÚ phiếu nạp - KHÔNG migration, KHÔNG permission key mới: dùng lại
  // `customers.edit` (cùng key với tạo phiếu nạp ở POST :id/deposits ngay trên).
  // Số tiền cố định, không sửa được (xem UpdateDepositNoteDto) - chỉ Xoá.
  // Path 2 đoạn `deposits/:id` nên KHÔNG đụng `@Patch(':id')` (1 đoạn) ở dưới.
  @Patch('deposits/:id')
  @RequirePermission('customers.edit')
  @ApiOperation({ summary: 'Sửa ghi chú phiếu nạp tiền (không sửa được số tiền) - phạm vi kiểm tra trong service' })
  async updateDepositNote(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateDepositNoteDto,
    @GetUser() user: any,
    @GetPermissionScope() scope: string | null | undefined,
  ) {
    return this.customersService.updateDepositNote(id, dto, user.id, user.role, scope);
  }

  @Delete('deposits/:id')
  @RequirePermission('customers.delete')
  @ApiOperation({
    summary:
      'Xóa bản ghi nạp tiền - theo quyền `customers.delete`; phạm vi khách kiểm tra trong service (ngoài phạm vi -> 404)',
  })
  async deleteDeposit(
    @Param('id', ParseIntPipe) id: number,
    @GetUser() user: any,
    @GetPermissionScope() scope: string | null | undefined,
  ) {
    return this.customersService.deleteDeposit(id, user.id, user.role, scope);
  }

  @Patch(':id')
  @RequirePermission('customers.edit')
  @ApiOperation({ summary: 'Cập nhật thông tin khách hàng' })
  @ApiResponse({ status: 200, description: 'Cập nhật khách hàng thành công' })
  update(
    @GetUser() user: any,
    @Param('id', ParseIntPipe) id: number,
    @Body() updateCustomerDto: UpdateCustomerDto,
    @GetPermissionScope() scope: string | null | undefined,
  ) {
    return this.customersService.update(id, updateCustomerDto, user.id, user.role, scope, user);
  }

  @Delete(':id')
  @RequirePermission('customers.delete')
  @ApiOperation({ summary: 'Xóa mềm khách hàng (đưa vào thùng rác) - theo quyền `customers.delete` cấu hình ở trang Phân quyền, không còn cứng CHỈ Admin' })
  @ApiResponse({ status: 200, description: 'Đã xóa mềm khách hàng thành công' })
  @ApiResponse({ status: 403, description: 'Không có quyền xoá khách hàng này (thiếu permission hoặc khách hàng ngoài phạm vi xem của bạn)' })
  remove(@GetUser() user: any, @Param('id', ParseIntPipe) id: number, @GetPermissionScope() scope: string | null | undefined) {
    return this.customersService.remove(id, user.id, user.role, scope);
  }
}