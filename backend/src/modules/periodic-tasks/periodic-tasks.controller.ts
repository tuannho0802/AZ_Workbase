import { Logger, Controller, HttpCode, Get, Post, Body, Patch, Param, Delete, Query, UseGuards, ParseIntPipe, NotFoundException, ForbiddenException } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiResponse, ApiBearerAuth } from '@nestjs/swagger';
import { PeriodicTasksService } from './periodic-tasks.service';
import { PeriodicTaskLinksService } from './periodic-task-links.service';
import { PeriodicTaskCustomersService } from './periodic-task-customers.service';
import { PeriodicTaskSecondaryAssigneesService } from './periodic-task-secondary-assignees.service';
import { PeriodicTaskChecklistItemsService } from './periodic-task-checklist-items.service';
import { CreatePeriodicTaskDto } from './dto/create-periodic-task.dto';
import { UpdatePeriodicTaskDto } from './dto/update-periodic-task.dto';
import { PeriodicTaskFiltersDto } from './dto/periodic-task-filters.dto';
import { PeriodicTaskTrashFiltersDto, HardDeletePeriodicTasksDto, RestorePeriodicTasksDto } from './dto/periodic-task-trash.dto';
import { PeriodicTaskTrashService } from './periodic-task-trash.service';
import { CreatePeriodicTaskLinkDto } from './dto/create-periodic-task-link.dto';
import { LinkPeriodicTaskCustomersDto } from './dto/link-periodic-task-customers.dto';
import { AddPeriodicTaskSecondaryAssigneeDto } from './dto/add-periodic-task-secondary-assignee.dto';
import { LockPeriodicTaskDto } from './dto/lock-periodic-task.dto';
import { CreatePeriodicTaskChecklistItemDto } from './dto/create-periodic-task-checklist-item.dto';
import { UpdatePeriodicTaskChecklistItemDto } from './dto/update-periodic-task-checklist-item.dto';
import { ReorderPeriodicTaskChecklistItemsDto } from './dto/reorder-periodic-task-checklist-items.dto';
import { PeriodicTaskChecklistPageDto, PeriodicTaskChecklistItemsQueryDto, MovePeriodicTaskChecklistItemDto } from './dto/periodic-task-checklist-page.dto';
import {
  GetPeriodicTaskAuditLogsDto,
  GetPeriodicTaskAuditLogsGlobalDto,
  BulkDeletePeriodicTaskAuditLogsDto,
  CleanupPeriodicTaskAuditLogsDto,
} from './dto/get-periodic-task-audit-logs.dto';
import { CleanupRangesDto } from '../audit/dto/audit-cleanup.dto';
import { GetPeriodicTaskLinksBatchDto } from './dto/get-periodic-task-links-batch.dto';
import { PeriodicTaskAuditService } from './periodic-task-audit.service';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { PermissionGuard } from '../../common/guards/permission.guard';
import { RequirePermission } from '../../common/decorators/require-permission.decorator';
import { GetUser } from '../../common/decorators/get-user.decorator';
import { Role } from '../../common/enums/role.enum';
import { GetPermissionScope } from '../../common/decorators/get-permission-scope.decorator';
import { markDeletedAssignees } from './helpers/deleted-assignee.helper';

/**
 * PeriodicTasksController - Phase 1 + 2 + 3 + 4 + 5 + 6 (PLAN mục 5 + mục 6).
 */
@ApiTags('Periodic Tasks (Công việc định kỳ)')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionGuard)
@Controller('periodic-tasks')
export class PeriodicTasksController {
  private readonly logger = new Logger(PeriodicTasksController.name);

  constructor(
    private readonly periodicTasksService: PeriodicTasksService,
    private readonly periodicTaskLinksService: PeriodicTaskLinksService,
    private readonly periodicTaskCustomersService: PeriodicTaskCustomersService,
    private readonly periodicTaskSecondaryAssigneesService: PeriodicTaskSecondaryAssigneesService,
    private readonly periodicTaskChecklistItemsService: PeriodicTaskChecklistItemsService,
    private readonly periodicTaskAuditService: PeriodicTaskAuditService,
    private readonly periodicTaskTrashService: PeriodicTaskTrashService,
  ) { }

  @Post()
  @RequirePermission('periodic_tasks.create')
  @ApiOperation({ summary: 'Tạo Công việc định kỳ mới (thủ công, không có recurrence)' })
  @ApiResponse({ status: 201, description: 'Tạo thành công' })
  create(
    @Body() dto: CreatePeriodicTaskDto,
    @GetUser() user: any,
    @GetPermissionScope() scope: string | null | undefined,
  ) {
    return this.periodicTasksService.create(dto, user.id, { role: user.role, scope });
  }

  /** Phòng ban trong phạm vi scope department của người gọi (quản lý + phòng ban của chính mình) - FE dùng lọc dropdown Người/Phòng ban khi scope = department. */
  @Get('managed-departments')
  @RequirePermission('periodic_tasks.view')
  @ApiOperation({ summary: 'Danh sách id phòng ban trong phạm vi scope department (quản lý + phòng ban của mình)' })
  async managedDepartments(@GetUser('id') userId: number) {
    return { departmentIds: await this.periodicTasksService.getScopeDepartmentIds(userId) };
  }

  @Get()
  @RequirePermission('periodic_tasks.view')
  @ApiOperation({ summary: 'Danh sách Công việc định kỳ (có phân quyền + lọc theo kỳ hạn/khoảng thời gian)' })
  async findAll(
    @GetUser() user: any,
    @Query() filters: PeriodicTaskFiltersDto,
    @GetPermissionScope() scope: string | null | undefined,
  ) {
    // [PERF] Đo từng bước khi bật env CPU_TIMING=true (không đổi hành vi khi tắt) - PLAN_CPU_OPTIMIZATION_ROUND2 Mục 3A.
    const timing = process.env.CPU_TIMING === 'true';
    const t0 = timing ? Date.now() : 0;
    const result = await this.periodicTasksService.findAll(filters, user.id, user.role, scope);
    const t1 = timing ? Date.now() : 0;
    // [PERF] 3 bước đính (checklistProgress / secondaryAssignees / customerCount) chỉ phụ thuộc danh sách id Task + user,
    // KHÔNG phụ thuộc kết quả của nhau -> chạy SONG SONG (trước: nối tiếp ~4 lượt chờ DB). Số truy vấn không đổi.
    //  - `checklistProgress` ({done,total}): FE hiện "X/Z" trên nút Checklist - xem `attachChecklistProgressToList()`.
    //  - `secondaryAssignees` ({id,name}[]) - 1 query gom nhóm cho cả trang.
    //  - `customerCount`: số Khách hàng liên quan (đã lọc theo `customers.view` của người xem; KHÔNG có key nếu không
    //    có quyền) - 1 query gom nhóm, tránh N+1 - xem `attachCustomerCountToList()`.
    // [AGENT] OLD CODE (giữ lại để rollback): 3 lệnh `await attachX(...)` nối tiếp, mỗi bước spread lại cả mảng.
    const rows = result.data;
    const [withProgress, withSecondary, withCustomerCount] = await Promise.all([
      this.periodicTaskChecklistItemsService.attachChecklistProgressToList(rows, user.id, user.role, scope),
      this.periodicTaskSecondaryAssigneesService.attachSecondaryAssigneesToList(rows),
      this.periodicTaskCustomersService.attachCustomerCountToList(rows, user),
    ]);
    // Gộp 1 lần: `withCustomerCount[i]` đã là Task (+ customerCount nếu có quyền); thêm 2 field còn lại.
    const data = withCustomerCount.map((task, i) => ({
      ...task,
      checklistProgress: withProgress[i].checklistProgress,
      secondaryAssignees: withSecondary[i].secondaryAssignees,
    }));
    if (timing) {
      const t2 = Date.now();
      this.logger.log(
        `[PT-List] total=${t2 - t0}ms findAll=${t1 - t0}ms attach(parallel)=${t2 - t1}ms rows=${result.data.length} limit=${filters.limit ?? 20}`,
      );
    }
    return { ...result, data };
  }

  // ⚠️ Route tĩnh `links` PHẢI khai TRƯỚC route `:id` ngay bên dưới - mirror
  // ĐÚNG lưu ý đã ghi ở route `reorder` (Phase 6) - Nest/Express khớp route
  // theo THỨ TỰ ĐĂNG KÝ, khai sau sẽ bị `:id` (+ `ParseIntPipe`) nuốt mất và
  // trả 400 "Validation failed (numeric string is expected)" sai, không bao
  // giờ chạm tới handler thật bên dưới.
  @Get('links')
  @RequirePermission('periodic_tasks.view')
  @ApiOperation({ summary: 'Cạnh liên kết cha-con giữa 1 tập Task (Phase 8 - UI nối/xếp hàng Task đã liên kết)' })
  getLinksAmong(
    @Query() filters: GetPeriodicTaskLinksBatchDto,
    @GetUser() user: any,
    @GetPermissionScope() scope: string | null | undefined,
  ) {
    return this.periodicTaskLinksService.getLinksAmong(filters.taskIds, user.id, user.role, scope, filters.expand === true);
  }

  // ⚠️ Route tĩnh `audit-logs*` PHẢI khai TRƯỚC route `:id` ngay bên dưới -
  // CÙNG LÝ DO đã ghi ở route `links` phía trên (Nest/Express khớp route
  // theo thứ tự đăng ký, `:id` + `ParseIntPipe` sẽ nuốt mất và trả 400 sai
  // nếu khai sau). Trang riêng "Lịch sử Công việc định kỳ" (yêu cầu người
  // dùng: lịch sử hiện chỉ xem được theo TỪNG Task, cần trang gộp kiểu
  // `audit.controller.ts` có filter + bulk xoá/dọn dẹp).

  // ⚠️ FIX BUG THẬT (migration SplitPeriodicTasksAuditViewPermission - tách
  // permission cho trang "Lịch sử Công việc" GỘP): trước đây 2 endpoint dưới
  // đây dùng CHUNG `periodic_tasks.view` với chính danh sách Task, nên Admin
  // KHÔNG THỂ bật/tắt trang Lịch sử độc lập với trang Công việc định kỳ -
  // đổi sang `periodic_tasks.audit_view` riêng. KHÔNG đụng `:id/audit-logs`
  // bên dưới (lịch sử của 1 Task cụ thể, xem JSDoc đầy đủ ở migration).
  @Get('audit-logs')
  @RequirePermission('periodic_tasks.audit_view')
  @ApiOperation({ summary: 'Lịch sử audit GỘP của mọi Công việc định kỳ trong phạm vi scope (có filter + phân trang)' })
  getGlobalAuditLogs(
    @Query() filters: GetPeriodicTaskAuditLogsGlobalDto,
    @GetUser() user: any,
    @GetPermissionScope() scope: string | null | undefined,
  ) {
    return this.periodicTaskAuditService.getGlobalLogs(filters, user.id, user.role, scope);
  }

  @Get('audit-logs/actions')
  @RequirePermission('periodic_tasks.audit_view')
  @ApiOperation({ summary: 'Danh sách action dùng để dựng bộ lọc "Loại hành động"' })
  getAuditLogActions() {
    return this.periodicTaskAuditService.getDistinctActions();
  }

  @Get('audit-logs/:id')
  @RequirePermission('periodic_tasks.audit_view')
  @ApiOperation({ summary: 'Chi tiết 1 dòng nhật ký GỘP (kèm old_data/new_data) - dùng khi mở Drawer/expand row' })
  async getGlobalAuditLogDetail(
    @Param('id', ParseIntPipe) id: number,
    @GetUser() user: any,
    @GetPermissionScope() scope: string | null | undefined,
  ) {
    const log = await this.periodicTaskAuditService.getGlobalLogDetail(id, user.id, user.role, scope);
    if (!log) {
      throw new NotFoundException(`Không tìm thấy nhật ký #${id}`);
    }
    return log;
  }

  // Xoá Task giờ THEO SCOPE của `periodic_tasks.delete` (own/department/all,
  // đổi 2026-09-24). ⚠️ Bulk-xoá/dọn dẹp LOG lịch sử dùng chung permission này
  // nhưng là thao tác vận hành toàn hệ thống -> BẮT BUỘC scope `all` (hoặc
  // Admin), tránh Employee scope `own` được cấp quyền xoá Task của mình lại
  // xoá luôn được log của người khác.
  private assertCanManageAuditLogs(user: any, scope: string | null | undefined): void {
    if (user?.role === Role.ADMIN || scope === 'all') return;
    throw new ForbiddenException('Chỉ quyền xoá phạm vi "Toàn bộ" mới được xoá/dọn dẹp lịch sử Công việc');
  }

  // ── Thùng rác Công việc (xoá vĩnh viễn Task đã xoá mềm) ──
  // 1 permission duy nhất `periodic_tasks.trash_manage` (nhị phân, mặc định
  // chỉ Admin). ⚠️ PHẢI khai báo TRƯỚC `@Get(':id')`/`@Delete(':id')` bên dưới
  // - nếu không "trash" bị ParseIntPipe hiểu là id và trả 400.

  @Get('trash')
  @RequirePermission('periodic_tasks.trash_manage')
  @ApiOperation({ summary: 'Thùng rác: danh sách Công việc đã xoá mềm' })
  getTrash(@Query() dto: PeriodicTaskTrashFiltersDto) {
    return this.periodicTaskTrashService.getTrash(dto);
  }

  @Patch('trash/restore')
  @RequirePermission('periodic_tasks.trash_manage')
  @ApiOperation({ summary: 'Thùng rác: khôi phục các Công việc đã chọn' })
  restoreTrash(@Body() dto: RestorePeriodicTasksDto, @GetUser('id') adminId: number) {
    return this.periodicTaskTrashService.restore(dto.ids, adminId);
  }

  @Delete('trash/bulk')
  @RequirePermission('periodic_tasks.trash_manage')
  @ApiOperation({ summary: 'Thùng rác: xoá VĨNH VIỄN các Công việc đã chọn (KHÔNG thể khôi phục)' })
  hardDeleteTrash(@Body() dto: HardDeletePeriodicTasksDto, @GetUser('id') adminId: number) {
    return this.periodicTaskTrashService.hardDelete(dto.ids, adminId);
  }

  @Delete('trash/empty')
  @RequirePermission('periodic_tasks.trash_manage')
  @ApiOperation({ summary: 'Thùng rác: dọn sạch - xoá VĨNH VIỄN toàn bộ Công việc đã xoá mềm' })
  emptyTrash(@GetUser('id') adminId: number) {
    return this.periodicTaskTrashService.emptyTrash(adminId);
  }

  @Delete('audit-logs/bulk')
  @RequirePermission('periodic_tasks.delete')
  @ApiOperation({ summary: 'Xoá hàng loạt log lịch sử theo ID' })
  bulkDeleteAuditLogs(
    @Body() dto: BulkDeletePeriodicTaskAuditLogsDto,
    @GetUser() user: any,
    @GetPermissionScope() scope: string | null | undefined,
  ) {
    this.assertCanManageAuditLogs(user, scope);
    return this.periodicTaskAuditService.bulkDelete(dto.ids, user.id);
  }

  @Delete('audit-logs/cleanup')
  @RequirePermission('periodic_tasks.delete')
  @ApiOperation({ summary: 'Dọn dẹp log lịch sử theo khoảng ngày' })
  cleanupAuditLogs(
    @Query() dto: CleanupPeriodicTaskAuditLogsDto,
    @GetUser() user: any,
    @GetPermissionScope() scope: string | null | undefined,
  ) {
    this.assertCanManageAuditLogs(user, scope);
    return this.periodicTaskAuditService.cleanupByDateRange(dto.from, dto.to, user.id);
  }

  // PLAN_RETENTION Phase 2 (A2): cùng permission + cùng rule phạm vi "Toàn bộ" với `DELETE audit-logs/cleanup` cũ.
  @Post('audit-logs/cleanup-ranges')
  @HttpCode(200)
  @RequirePermission('periodic_tasks.delete')
  @ApiOperation({ summary: 'Dọn dẹp log lịch sử theo NHIỀU khoảng ngày (tối đa 20). `?dryRun=true` chỉ xem trước.' })
  cleanupAuditLogsRanges(
    @Body() dto: CleanupRangesDto,
    @Query('dryRun') dryRun: string | undefined,
    @GetUser() user: any,
    @GetPermissionScope() scope: string | null | undefined,
  ) {
    this.assertCanManageAuditLogs(user, scope);
    return this.periodicTaskAuditService.cleanupByRanges(dto, user.id, dryRun === 'true');
  }

  @Get(':id')
  @RequirePermission('periodic_tasks.view')
  @ApiOperation({ summary: 'Chi tiết 1 Công việc định kỳ (kèm linkedCustomers nếu có quyền customers.view)' })
  @ApiResponse({ status: 404, description: 'Không tìm thấy hoặc không có quyền xem' })
  async findOne(
    @Param('id', ParseIntPipe) id: number,
    @GetUser() user: any,
    @GetPermissionScope() scope: string | null | undefined,
  ) {
    const task = await this.periodicTasksService.findOne(id, user.id, user.role, scope);
    // Người phụ trách chính đã xoá (mềm/cứng) -> gắn cờ + tên cho FE (không làm ở service.findOne vì update/audit dùng chung).
    markDeletedAssignees(task);
    // Phase 3 (PLAN mục 2.4 bước 3+4): xoá hẳn key `linkedCustomers` nếu
    // người xem không có `customers.view` - xem JSDoc `attachLinkedCustomers()`.
    const withCustomers = await this.periodicTaskCustomersService.attachLinkedCustomers(task, user);
    // Phase 4: đính thêm `secondaryAssignees` - không cần ẩn theo quyền
    // (xem JSDoc `attachSecondaryAssignees()`).
    const withSecondary = await this.periodicTaskSecondaryAssigneesService.attachSecondaryAssignees(withCustomers);
    // Checklist (item thật + Task con liên kết) KHÔNG còn đính vào `GET /:id` - modal
    // Checklist tự phân trang qua `GET /:id/checklist-items` và
    // `GET /:id/linked-children-checklist` (tối đa 10 dòng/trang), tránh kéo cả checklist mỗi lần mở.
    return withSecondary;
  }

  @Get(':id/status-logs')
  @RequirePermission('periodic_tasks.view')
  @ApiOperation({ summary: 'Lịch sử chuyển trạng thái (ngày/giờ/phút) của Task - chỉ các status bật is_time_tracked' })
  statusLogs(
    @Param('id', ParseIntPipe) id: number,
    @GetUser() user: any,
    @GetPermissionScope() scope: string | null | undefined,
  ) {
    return this.periodicTasksService.getStatusLogs(id, user.id, user.role, scope);
  }

  @Patch(':id')
  @RequirePermission('periodic_tasks.edit')
  @ApiOperation({ summary: 'Sửa Công việc định kỳ (đổi tiêu đề/kỳ hạn/trạng thái/người phụ trách chính/phòng ban)' })
  update(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdatePeriodicTaskDto,
    @GetUser() user: any,
    @GetPermissionScope() scope: string | null | undefined,
  ) {
    return this.periodicTasksService.update(id, dto, user, scope);
  }

  @Delete(':id')
  @RequirePermission('periodic_tasks.delete')
  @ApiOperation({ summary: 'Xoá mềm Công việc định kỳ - theo scope own/department/all' })
  remove(
    @Param('id', ParseIntPipe) id: number,
    @GetUser() user: any,
    @GetPermissionScope() scope: string | null | undefined,
  ) {
    return this.periodicTasksService.remove(id, user.id, user.role, scope);
  }

  // ── Phase 2: Liên kết phân cấp DAG (multi-parent, skip-level) + Rollup % ──

  @Post(':id/links')
  @RequirePermission('periodic_tasks.edit')
  @ApiOperation({ summary: 'Gán 1 Công việc cha cho Công việc này (:id = con, body.parentTaskId = cha)' })
  @ApiResponse({ status: 400, description: 'Sai chiều rank / trùng cạnh / tạo thành vòng lặp' })
  addLink(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: CreatePeriodicTaskLinkDto,
    @GetUser() user: any,
    @GetPermissionScope() scope: string | null | undefined,
  ) {
    return this.periodicTaskLinksService.addLink(id, dto, user, scope);
  }

  @Delete(':id/links/:parentTaskId')
  @RequirePermission('periodic_tasks.edit')
  @ApiOperation({ summary: 'Gỡ liên kết cha khỏi Công việc này' })
  removeLink(
    @Param('id', ParseIntPipe) id: number,
    @Param('parentTaskId', ParseIntPipe) parentTaskId: number,
    @GetUser() user: any,
    @GetPermissionScope() scope: string | null | undefined,
  ) {
    return this.periodicTaskLinksService.removeLink(id, parentTaskId, user, scope);
  }

  @Get(':id/children')
  @RequirePermission('periodic_tasks.view')
  @ApiOperation({ summary: 'Danh sách Công việc con TRỰC TIẾP' })
  async getChildren(
    @Param('id', ParseIntPipe) id: number,
    @GetUser() user: any,
    @GetPermissionScope() scope: string | null | undefined,
  ) {
    const rows = await this.periodicTaskLinksService.getChildren(id, user.id, user.role, scope);
    // Đính `secondaryAssignees` ({id,name}[], 1 query gom nhóm) để Modal Liên kết hiện Phụ trách chính/phụ của từng Task con.
    return this.periodicTaskSecondaryAssigneesService.attachSecondaryAssigneesToList(rows);
  }

  @Get(':id/parents')
  @RequirePermission('periodic_tasks.view')
  @ApiOperation({ summary: 'Danh sách Công việc cha TRỰC TIẾP (multi-parent)' })
  async getParents(
    @Param('id', ParseIntPipe) id: number,
    @GetUser() user: any,
    @GetPermissionScope() scope: string | null | undefined,
  ) {
    const rows = await this.periodicTaskLinksService.getParents(id, user.id, user.role, scope);
    return this.periodicTaskSecondaryAssigneesService.attachSecondaryAssigneesToList(rows);
  }

  @Get(':id/rollup')
  @RequirePermission('periodic_tasks.view')
  @ApiOperation({ summary: '% hoàn thành (tính LIVE theo con trực tiếp, không đệ quy cộng dồn)' })
  getRollup(
    @Param('id', ParseIntPipe) id: number,
    @GetUser() user: any,
    @GetPermissionScope() scope: string | null | undefined,
  ) {
    return this.periodicTaskLinksService.getRollup(id, user.id, user.role, scope);
  }

  // ── Phase 3: Gắn Customer vào Task (kèm ẩn field theo quyền) ──

  @Post(':id/customers')
  @RequirePermission('periodic_tasks.edit')
  @ApiOperation({ summary: 'Gắn danh sách Khách hàng vào Công việc (cần thêm periodic_tasks.link_customer)' })
  @ApiResponse({ status: 403, description: 'Thiếu periodic_tasks.link_customer hoặc customers.view' })
  @ApiResponse({ status: 400, description: 'Customer không tồn tại hoặc ngoài phạm vi quyền xem' })
  addCustomers(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: LinkPeriodicTaskCustomersDto,
    @GetUser() user: any,
    @GetPermissionScope() scope: string | null | undefined,
  ) {
    return this.periodicTaskCustomersService.addCustomers(id, dto, user, scope);
  }

  @Delete(':id/customers/:customerId')
  @RequirePermission('periodic_tasks.edit')
  @ApiOperation({ summary: 'Gỡ 1 Khách hàng khỏi Công việc (cần thêm periodic_tasks.link_customer)' })
  removeCustomer(
    @Param('id', ParseIntPipe) id: number,
    @Param('customerId', ParseIntPipe) customerId: number,
    @GetUser() user: any,
    @GetPermissionScope() scope: string | null | undefined,
  ) {
    return this.periodicTaskCustomersService.removeCustomer(id, customerId, user, scope);
  }

  // ── Phase 4: Phụ trách chính/phụ ("1 chính + N phụ") ──

  @Post(':id/secondary-assignees')
  @RequirePermission('periodic_tasks.edit')
  @ApiOperation({ summary: 'Thêm 1 Phụ trách phụ cho Công việc' })
  @ApiResponse({ status: 400, description: 'Người này đang là Phụ trách chính, hoặc không tồn tại/đã bị khoá' })
  @ApiResponse({ status: 409, description: 'Người này đã là Phụ trách phụ rồi' })
  addSecondaryAssignee(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: AddPeriodicTaskSecondaryAssigneeDto,
    @GetUser() user: any,
    @GetPermissionScope() scope: string | null | undefined,
  ) {
    return this.periodicTaskSecondaryAssigneesService.addSecondaryAssignee(id, dto, user, scope);
  }

  @Delete(':id/secondary-assignees/:userId')
  @RequirePermission('periodic_tasks.edit')
  @ApiOperation({ summary: 'Gỡ 1 Phụ trách phụ khỏi Công việc' })
  removeSecondaryAssignee(
    @Param('id', ParseIntPipe) id: number,
    @Param('userId', ParseIntPipe) userId: number,
    @GetUser() user: any,
    @GetPermissionScope() scope: string | null | undefined,
  ) {
    return this.periodicTaskSecondaryAssigneesService.removeSecondaryAssignee(id, userId, user, scope);
  }

  // ── Phase 5: Khoá/mở khoá (approve) - PLAN mục 2.9 + mục 5 ──

  @Patch(':id/lock')
  @RequirePermission('periodic_tasks.approve')
  @ApiOperation({ summary: 'Khoá Công việc định kỳ - idempotent, gọi lại nhiều lần không lỗi (2 chiều tự do)' })
  @ApiResponse({ status: 403, description: 'Thiếu periodic_tasks.approve trong phạm vi scope của Task' })
  lock(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: LockPeriodicTaskDto,
    @GetUser() user: any,
    @GetPermissionScope() scope: string | null | undefined,
  ) {
    return this.periodicTasksService.lock(id, dto, user, scope);
  }

  @Patch(':id/unlock')
  @RequirePermission('periodic_tasks.approve')
  @ApiOperation({ summary: 'Mở khoá Công việc định kỳ - tự do gọi lại bất kỳ lúc nào, không giới hạn số lần' })
  unlock(
    @Param('id', ParseIntPipe) id: number,
    @GetUser() user: any,
    @GetPermissionScope() scope: string | null | undefined,
  ) {
    return this.periodicTasksService.unlock(id, user, scope);
  }

  // ── Đánh dấu / gỡ "Quá hạn" thủ công (dùng chung permission `periodic_tasks.approve`) ──

  @Patch(':id/mark-overdue')
  @RequirePermission('periodic_tasks.approve')
  @ApiOperation({ summary: 'Đánh dấu Quá hạn thủ công - chỉ khi Task đã qua period_end_date và chưa hoàn thành' })
  @ApiResponse({ status: 400, description: 'Chưa qua hạn kỳ hoặc Task đã hoàn thành' })
  markOverdue(
    @Param('id', ParseIntPipe) id: number,
    @GetUser() user: any,
    @GetPermissionScope() scope: string | null | undefined,
  ) {
    return this.periodicTasksService.markOverdue(id, user, scope);
  }

  @Patch(':id/unmark-overdue')
  @RequirePermission('periodic_tasks.approve')
  @ApiOperation({ summary: 'Gỡ đánh dấu Quá hạn thủ công - idempotent' })
  unmarkOverdue(
    @Param('id', ParseIntPipe) id: number,
    @GetUser() user: any,
    @GetPermissionScope() scope: string | null | undefined,
  ) {
    return this.periodicTasksService.unmarkOverdue(id, user, scope);
  }

  // ── Phase 6: Checklist con kiểu Trello (không có permission riêng - thừa
  // hưởng periodic_tasks.view/edit của chính Task cha, xem PLAN mục 6) ──

  @Get(':id/checklist-items')
  @RequirePermission('periodic_tasks.view')
  @ApiOperation({ summary: 'Danh sách checklist item của Công việc, sắp xếp theo position' })
  getChecklistItems(
    @Param('id', ParseIntPipe) id: number,
    @Query() page: PeriodicTaskChecklistItemsQueryDto,
    @GetUser() user: any,
    @GetPermissionScope() scope: string | null | undefined,
  ) {
    return this.periodicTaskChecklistItemsService.findPage(id, page, user.id, user.role, scope);
  }

  @Get(':id/linked-children-checklist')
  @RequirePermission('periodic_tasks.view')
  @ApiOperation({ summary: 'Task con liên kết (checklist tích hợp) - phân trang tối đa 10 dòng/trang' })
  getLinkedChildrenChecklist(
    @Param('id', ParseIntPipe) id: number,
    @Query() page: PeriodicTaskChecklistPageDto,
    @GetUser() user: any,
    @GetPermissionScope() scope: string | null | undefined,
  ) {
    return this.periodicTaskLinksService.getChildrenChecklistPage(
      id,
      page.page ?? 1,
      page.limit ?? 10,
      user.id,
      user.role,
      scope,
    );
  }

  @Post(':id/checklist-items')
  @RequirePermission('periodic_tasks.edit')
  @ApiOperation({ summary: 'Thêm 1 checklist item mới vào cuối danh sách' })
  addChecklistItem(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: CreatePeriodicTaskChecklistItemDto,
    @GetUser() user: any,
    @GetPermissionScope() scope: string | null | undefined,
  ) {
    return this.periodicTaskChecklistItemsService.create(id, dto, user, scope);
  }

  // ⚠️ Route tĩnh `reorder` PHẢI khai TRƯỚC route `:itemId` bên dưới - Nest/
  // Express khớp route theo THỨ TỰ ĐĂNG KÝ (không theo độ cụ thể), khai sau
  // sẽ khiến "reorder" bị `:itemId` (+ ParseIntPipe) nuốt mất, trả 400 sai.
  @Patch(':id/checklist-items/reorder')
  @RequirePermission('periodic_tasks.edit')
  @ApiOperation({ summary: 'Sắp xếp lại thứ tự TOÀN BỘ checklist item (kéo-thả kiểu Trello)' })
  @ApiResponse({ status: 400, description: 'itemIds không phải hoán vị đầy đủ của checklist hiện có' })
  reorderChecklistItems(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: ReorderPeriodicTaskChecklistItemsDto,
    @GetUser() user: any,
    @GetPermissionScope() scope: string | null | undefined,
  ) {
    return this.periodicTaskChecklistItemsService.reorder(id, dto, user, scope);
  }

  @Patch(':id/checklist-items/:itemId/move')
  @RequirePermission('periodic_tasks.edit')
  @ApiOperation({ summary: 'Đổi chỗ 1 checklist item với item liền kề (lên/xuống, xuyên trang)' })
  moveChecklistItem(
    @Param('id', ParseIntPipe) id: number,
    @Param('itemId', ParseIntPipe) itemId: number,
    @Body() dto: MovePeriodicTaskChecklistItemDto,
    @GetUser() user: any,
    @GetPermissionScope() scope: string | null | undefined,
  ) {
    return this.periodicTaskChecklistItemsService.move(id, itemId, dto.direction, user, scope);
  }

  @Patch(':id/checklist-items/:itemId')
  @RequirePermission('periodic_tasks.edit')
  @ApiOperation({ summary: 'Sửa nội dung và/hoặc đánh dấu xong/chưa xong 1 checklist item' })
  updateChecklistItem(
    @Param('id', ParseIntPipe) id: number,
    @Param('itemId', ParseIntPipe) itemId: number,
    @Body() dto: UpdatePeriodicTaskChecklistItemDto,
    @GetUser() user: any,
    @GetPermissionScope() scope: string | null | undefined,
  ) {
    return this.periodicTaskChecklistItemsService.update(id, itemId, dto, user, scope);
  }

  @Delete(':id/checklist-items/:itemId')
  @RequirePermission('periodic_tasks.edit')
  @ApiOperation({ summary: 'Xoá 1 checklist item' })
  removeChecklistItem(
    @Param('id', ParseIntPipe) id: number,
    @Param('itemId', ParseIntPipe) itemId: number,
    @GetUser() user: any,
    @GetPermissionScope() scope: string | null | undefined,
  ) {
    return this.periodicTaskChecklistItemsService.remove(id, itemId, user, scope);
  }

  // ── Phase 7 (cuối): Audit log riêng - PLAN mục 2.6 + mục 5 ──

  @Get(':id/audit-logs')
  @RequirePermission('periodic_tasks.view')
  @ApiOperation({ summary: 'Lịch sử audit của 1 Công việc định kỳ (mới nhất trước, có phân trang)' })
  @ApiResponse({ status: 404, description: 'Không tìm thấy hoặc không có quyền xem' })
  async getAuditLogs(
    @Param('id', ParseIntPipe) id: number,
    @Query() filters: GetPeriodicTaskAuditLogsDto,
    @GetUser() user: any,
    @GetPermissionScope() scope: string | null | undefined,
  ) {
    // "1 cổng gác" - Task ngoài phạm vi periodic_tasks.view của người gọi
    // tự 404 trước khi kịp truy vấn bảng audit (đúng JSDoc
    // `PeriodicTaskAuditService.getLogsForTask()`).
    // [PERF 14B-1] Dùng cổng gác NHẸ `assertCanView()` (chỉ `task.id` + applyViewFilter)
    // thay vì `findOne()` 5 join + 3 User đầy đủ mà kết quả bị bỏ.
    // [AGENT] OLD CODE (giữ lại để rollback):
    // await this.periodicTasksService.findOne(id, user.id, user.role, scope);
    await this.periodicTasksService.assertCanView(id, user.id, user.role, scope);
    return this.periodicTaskAuditService.getLogsForTask(id, filters);
  }
}