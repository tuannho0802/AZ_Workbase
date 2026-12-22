import { Controller, Get, Post, Body, Patch, Param, Delete, Query, UseGuards, Request, UseInterceptors, ParseIntPipe } from '@nestjs/common';
import { safeLimit, safePage } from '../../common/utils/pagination.util';
import { AllowWhenPasswordChangeRequired } from '../../common/decorators/allow-when-password-change-required.decorator';
import { ApiTags, ApiOperation, ApiBearerAuth, ApiResponse } from '@nestjs/swagger';
import { UsersService } from './users.service';
import { PermissionsService } from '../permissions/permissions.service';
import { IpGeoService } from '../../common/security/ip-geo.service';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { PermissionGuard } from '../../common/guards/permission.guard';
import { RequirePermission } from '../../common/decorators/require-permission.decorator';
import { GetPermissionScope } from '../../common/decorators/get-permission-scope.decorator';
import { CreateUserDto } from './dto/create-user.dto';
import { UpdateUserDto } from './dto/update-user.dto';
import { ResetPasswordDto } from './dto/reset-password.dto';
import { ApproveUserDto } from './dto/approve-user.dto';
import { RejectUserDto } from './dto/reject-user.dto';
import { UpdateOwnProfileDto } from './dto/update-own-profile.dto';
import { UpdateOwnEmailDto } from './dto/update-own-email.dto';
import { ChangePasswordDto } from './dto/change-password.dto';
import { UpdateOwnAvatarDto } from './dto/update-own-avatar.dto';
import { CacheControlInterceptor, refDataCache } from '../../common/interceptors/cache-control.interceptor';

@ApiTags('Users')
@ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PermissionGuard)
@Controller('users')
export class UsersController {
  constructor(
    private readonly usersService: UsersService,
    // PermissionsModule là @Global(). Dùng để quyết định có trả `sessionCount` hay không.
    private readonly permissionsService: PermissionsService,
    private readonly ipGeo: IpGeoService,
  ) {}

  @Get('all')
    // KHÔNG gắn @RequirePermission - endpoint này CỐ TÌNH mở cho MỌI role đã
    // đăng nhập (dùng để đổ dropdown chọn nhân viên ở khắp nơi trong app,
    // không phải màn quản trị nhân sự) - khớp hành vi cũ (@Roles liệt kê đủ cả
    // 4 role = tương đương không giới hạn gì).
  @UseInterceptors(refDataCache())
  @ApiOperation({ summary: 'Lấy toàn bộ danh sách nhân viên (Không phân trang)' })
  async findAllList(
    @Request() req: any,
    @Query('role') role?: string,
  ) {
    const users = await this.usersService.findEmployees(req.user.id, req.user.role, role, true);
    return this.usersService.signAvatarUrls(users);
  }

  @Get()
  @RequirePermission('users.view')
  // ⚠️ FIX BUG THẬT (đúng nguyên nhân "update User xong phải đợi ~2 phút mới
  // đúng data"): trước đây dùng CacheControlInterceptor(60) - chế độ mù
  // (revalidate=false) sinh header "public, max-age=60,
  // stale-while-revalidate=120" -> trình duyệt có thể trả data CŨ tối đa
  // 60+120=180 giây mà KHÔNG hề hỏi lại server, dù PATCH /users/:id đã
  // chạy thành công (API call success nhưng UI vẫn thấy data cũ vì đọc
  // thẳng từ cache trình duyệt, chưa từng gửi request mới). Đổi sang
  // revalidate=true ("private, no-cache" + ETag) - trình duyệt LUÔN phải
  // hỏi lại server trước khi dùng bản cache, server tính lại ETag từ data
  // MỚI NHẤT mỗi lần - không thể trả nhầm data cũ nữa, vẫn giữ được lợi
  // ích 304 Not Modified khi data thực sự chưa đổi.
  @UseInterceptors(new CacheControlInterceptor(60, true))
  @ApiOperation({ summary: 'Danh sách nhân viên (Phân trang & Filter)' })
  async findAll(
    @Request() req: any,
    @GetPermissionScope() scope?: string | null,
    @Query('role') role?: string,
    @Query('departmentId') departmentId?: number,
    @Query('positionId') positionId?: number,
    @Query('isActive') isActive?: boolean,
    @Query('search') search?: string,
    @Query('page') page?: number,
    @Query('limit') limit?: number,
  ) {
    // ⚠️ Trước đây limit không qua validation nào (raw query param), client
    // có thể gọi ?limit=999999 để kéo toàn bộ bảng users. Clamp về tối đa
    // 100 mà không đổi hành vi với các giá trị limit hợp lệ (<=100).
    // PAGE-LIMIT-01: `?limit=abc` trước đây ra NaN -> 500.
    const limitSafe = safeLimit(limit, 20, 100);

    // `sessionCount` chỉ trả cho người có quyền `users.sessions` (Root Admin luôn có - khớp PermissionGuard).
    const canSeeSessions =
      (req.user.role === 'admin' && !!req.user.isRootAdmin) ||
      (await this.permissionsService.hasPermission(req.user.role, 'users.sessions', req.user.departmentId, req.user.positionId)).allowed;
    const canSeeIps = await this.canSeeLoginIps(req);
    const result = await this.usersService.findAll(req.user.id, req.user.role, scope, {
      includeSessionCount: canSeeSessions,
      role,
      departmentId,
      // ⚠️ MỚI - đối xứng `departmentId`, đáp ứng yêu cầu thêm dropdown lọc
      // "Vị trí" ở tab "Danh sách nhân viên" (trước đây BE chỉ hỗ trợ
      // departmentId, dropdown Vị trí ở FE chưa từng tồn tại dù `usersApi`
      // đã fetch sẵn danh sách Position cho Modal Thêm/Sửa).
      positionId,
      isActive,
      search,
      page: safePage(page),
      limit: limitSafe,
    });
    const signed = await this.usersService.signAvatarUrls(result.data);
    // P3.6: cờ cho `lastLoginIp` (chỉ có với user đang bị khoá) - 1 query cho cả trang.
    const geo = await this.ipGeo.resolveMany(signed.map((u: any) => u.lastLoginIp));
    const data = signed.map((u: any) => {
      if (!u.lastLoginIp) return u;
      const g = geo.get(u.lastLoginIp);
      return Object.assign(u, { lastLoginIpCountryCode: g?.countryCode ?? null, lastLoginIpKind: g?.ipKind ?? 'public' });
    });
    return { ...result, data: canSeeIps ? await this.attachLoginIps(data) : data };
  }

  /**
   * USERS-IP-01: chỉ người quản lý nhân viên PHẠM VI TOÀN HỆ THỐNG (cùng điều kiện với tab "IP bị khoá" /
   * SecurityController.assertGlobalScope) mới thấy IP đăng nhập / đăng ký của từng tài khoản.
   */
  private async canSeeLoginIps(req: any): Promise<boolean> {
    if (req.user?.role === 'admin') return true;
    const perm = await this.permissionsService.hasPermission(req.user.role, 'users.manage', req.user.departmentId, req.user.positionId);
    return perm.allowed && perm.scope === 'all';
  }

  /** Gắn `loginIps` (đăng nhập thành công / lần thử gần nhất / IP đăng ký) + cờ quốc gia cho danh sách user. */
  private async attachLoginIps<T extends { id: number; email?: string | null }>(users: T[]): Promise<Array<T & { loginIps: unknown }>> {
    const info = await this.usersService.getLoginIpInfo(users);
    const geo = await this.ipGeo.resolveMany(
      [...info.values()].flatMap((i) => [i.lastLogin?.ip, i.lastAttempt?.ip, i.register?.ip]),
    );
    const withGeo = <X extends { ip: string } | null>(x: X) =>
      x ? { ...x, countryCode: geo.get(x.ip)?.countryCode ?? null, ipKind: geo.get(x.ip)?.ipKind ?? 'public' } : null;
    return users.map((u) => {
      const i = info.get(Number(u.id));
      return Object.assign(u, {
        loginIps: {
          lastLogin: withGeo(i?.lastLogin ?? null),
          lastAttempt: withGeo(i?.lastAttempt ?? null),
          register: withGeo(i?.register ?? null),
        },
      });
    });
  }

  @Get('me')
  @AllowWhenPasswordChangeRequired()
  @ApiOperation({ summary: 'Lấy thông tin cá nhân của người đang đăng nhập' })
  async getProfile(@Request() req: any) {
    const user = await this.usersService.findById(req.user.id, ['department', 'position']);
    return this.usersService.signAvatarUrl(user);
  }

  @Get('pending-approvals')
  @RequirePermission('users.manage')
  @ApiOperation({ summary: 'Danh sách tài khoản tự đăng ký đang chờ duyệt (Admin/Assistant toàn bộ, Manager chỉ phòng ban mình quản lý)' })
  async getPendingApprovals(@Request() req: any, @GetPermissionScope() scope?: string | null) {
    const users = await this.usersService.findPendingApprovals(req.user.id, req.user.role, scope);
    const signed = await this.usersService.signAvatarUrls(users);
    // USERS-IP-01: thấy IP đăng ký / lần thử đăng nhập của tài khoản chờ duyệt để chặn spam ngay từ đầu.
    return (await this.canSeeLoginIps(req)) ? this.attachLoginIps(signed as any[]) : signed;
  }

  // ⚠️ THỨ TỰ QUAN TRỌNG: `Get('trash')` PHẢI đứng TRƯỚC `Get(':id')` bên
  // dưới - NestJS/Express khớp route theo đúng thứ tự khai báo, không tự ưu
  // tiên route "tĩnh" (literal) hơn route "động" (`:id`). Nếu đặt sau,
  // `GET /users/trash` sẽ bị `Get(':id')` nuốt mất (hiểu nhầm id="trash").
  @Get('trash')
  @RequirePermission('users.delete')
  @ApiOperation({ summary: 'Danh sách tài khoản đã xoá mềm (thùng rác)' })
  async getTrash(@Request() req: any) {
    const users = await this.usersService.listTrash();
    return (await this.canSeeLoginIps(req)) ? this.attachLoginIps(users) : users;
  }

  @Get(':id')
  @RequirePermission('users.view')
  @ApiOperation({ summary: 'Lấy thông tin chi tiết nhân viên theo ID' })
  async findOne(@Param('id', ParseIntPipe) id: number, @Request() req: any, @GetPermissionScope() scope?: string | null) {
    const user = await this.usersService.findOne(id, req.user.id, req.user.role, scope);
    return this.usersService.signAvatarUrl(user);
  }

  @Patch(':id/approve')
  @RequirePermission('users.manage')
  @ApiOperation({ summary: 'Duyệt tài khoản tự đăng ký (Admin/Assistant toàn bộ, Manager chỉ đúng phòng ban mình quản lý)' })
  async approveUser(@Param('id', ParseIntPipe) id: number, @Body() dto: ApproveUserDto, @Request() req: any, @GetPermissionScope() scope?: string | null) {
    return this.usersService.approveUser(id, req.user.id, req.user.role, scope, dto);
  }

  @Patch(':id/reject')
  @RequirePermission('users.manage')
  @ApiOperation({ summary: 'Từ chối tài khoản tự đăng ký (Admin/Assistant toàn bộ, Manager chỉ đúng phòng ban mình quản lý)' })
  async rejectUser(@Param('id', ParseIntPipe) id: number, @Body() dto: RejectUserDto, @Request() req: any, @GetPermissionScope() scope?: string | null) {
    return this.usersService.rejectUser(id, req.user.id, req.user.role, scope, dto.reason);
  }

  @Post()
  @RequirePermission('users.manage')
  @ApiOperation({ summary: 'Tạo nhân viên mới (Admin/Assistant toàn quyền, Manager chỉ trong phòng ban mình quản lý)' })
  async create(@Request() req: any, @Body() dto: CreateUserDto, @GetPermissionScope() scope?: string | null) {
    const user = await this.usersService.create(dto, req.user.id, req.user.role, scope, req.user.isRootAdmin);
    return this.usersService.signAvatarUrl(user);
  }

  @Patch(':id')
  @RequirePermission('users.manage')
  @ApiOperation({ summary: 'Cập nhật thông tin nhân viên' })
  async update(@Param('id', ParseIntPipe) id: number, @Body() dto: UpdateUserDto, @Request() req: any, @GetPermissionScope() scope?: string | null) {
    const user = await this.usersService.update(id, dto, req.user.id, req.user.role, scope, req.user.isRootAdmin);
    return this.usersService.signAvatarUrl(user);
  }

  // ⚠️ Endpoint GET/PUT `:id/profile` (Fanpage/Group thủ công) ĐÃ BỊ XOÁ -
  // xem user.entity.ts. Trang Profile giờ dùng
  // `GET /link-groups/managed-by-me` (LinkGroupManagersController) để lấy
  // danh sách nhóm user đang là Quản lý chính/phụ - tự động, không cần
  // nhập tay, không cần endpoint riêng ở đây nữa.

  @Patch(':id/reset-password')
  @RequirePermission('users.manage')
  @ApiOperation({ summary: 'Đặt lại mật khẩu nhân viên (Admin/Assistant toàn bộ, Manager trong phòng ban quản lý)' })
  async resetPassword(@Param('id', ParseIntPipe) id: number, @Body() dto: ResetPasswordDto, @Request() req: any, @GetPermissionScope() scope?: string | null) {
    return this.usersService.resetPassword(id, dto, req.user.id, req.user.role, scope, req.user.isRootAdmin);
  }

  // ── P5: thiết bị đăng nhập của nhân viên ── permission riêng `users.sessions` (mặc định chỉ Admin; scope all/department theo
  // ma trận Phân quyền) + canManageUser; Manager không đụng được Admin.
  @Get(':id/sessions')
  @RequirePermission('users.sessions')
  @ApiOperation({ summary: 'Danh sách thiết bị đang đăng nhập của 1 nhân viên (không lộ hash token)' })
  async listSessions(@Param('id', ParseIntPipe) id: number, @Request() req: any, @GetPermissionScope() scope?: string | null) {
    const res = await this.usersService.listSessionsOfUser(id, req.user.id, req.user.role, scope);
    return { ...res, sessions: await this.ipGeo.enrich(res.sessions, 'ip') };
  }

  @Delete(':id/sessions')
  @RequirePermission('users.sessions')
  @ApiOperation({ summary: 'Đăng xuất MỌI thiết bị của 1 nhân viên (audit FORCE_LOGOUT). Manager không áp dụng được cho Admin.' })
  async revokeAllSessions(@Param('id', ParseIntPipe) id: number, @Request() req: any, @GetPermissionScope() scope?: string | null) {
    return this.usersService.revokeSessionsOfUser(id, req.user.id, req.user.role, scope);
  }

  @Delete(':id/sessions/:sid')
  @RequirePermission('users.sessions')
  @ApiOperation({ summary: 'Đăng xuất 1 thiết bị của nhân viên (audit SESSION_REVOKED)' })
  async revokeSession(
    @Param('id', ParseIntPipe) id: number,
    @Param('sid') sid: string,
    @Request() req: any,
    @GetPermissionScope() scope?: string | null,
  ) {
    return this.usersService.revokeSessionsOfUser(id, req.user.id, req.user.role, scope, sid);
  }

  @Patch(':id/unlock-login')
  @RequirePermission('users.manage')
  @ApiOperation({ summary: 'Mở khoá đăng nhập sớm (sau khi bị khoá do sai mật khẩu quá ngưỡng trong `security_config`) - cùng phạm vi quyền với reset-password; trả thêm `lastLoginIp`' })
  async unlockLogin(@Param('id', ParseIntPipe) id: number, @Request() req: any, @GetPermissionScope() scope?: string | null) {
    const res = await this.usersService.unlockLogin(id, req.user.id, req.user.role, scope);
    const [geo] = await this.ipGeo.enrich([{ ip: res.lastLoginIp }], 'ip');
    return { ...res, lastLoginIpCountryCode: geo.countryCode, lastLoginIpKind: geo.ipKind };
  }

  // ==========================================================================
  // PROFILE TỰ PHỤC VỤ - CHÍNH MÌNH SỬA HỒ SƠ CỦA MÌNH (id luôn lấy từ JWT,
  // KHÔNG nhận :id tuỳ ý trên URL - tránh 1 user gọi API sửa hồ sơ NGƯỜI
  // KHÁC qua nhầm endpoint "của chính mình"). Đặt SAU route `:id/*` phía
  // trên để tránh NestJS match nhầm "me" vào param `:id`.
  // ==========================================================================

  @Patch('me/profile')
  @RequirePermission('profile.edit_info')
  @ApiOperation({ summary: 'Tự sửa thông tin cá nhân (tên, SĐT) - không gồm Email' })
  async updateOwnProfile(@Request() req: any, @Body() dto: UpdateOwnProfileDto) {
    const user = await this.usersService.updateOwnProfile(req.user.id, dto);
    return this.usersService.signAvatarUrl(user);
  }

  @Patch('me/avatar')
  @RequirePermission('profile.edit_avatar')
  @ApiOperation({ summary: 'Xác nhận avatar mới sau khi đã PUT thẳng lên B2 (dùng key từ POST /uploads/avatar/presign)' })
  async updateOwnAvatar(@Request() req: any, @Body() dto: UpdateOwnAvatarDto) {
    return this.usersService.updateOwnAvatar(req.user.id, dto.key);
  }

  @Patch('me/email')
  @RequirePermission('profile.edit_email')
  @ApiOperation({ summary: 'Tự đổi Email đăng nhập (mặc định chỉ Admin, cần nhập lại mật khẩu hiện tại)' })
  async updateOwnEmail(@Request() req: any, @Body() dto: UpdateOwnEmailDto) {
    const user = await this.usersService.updateOwnEmail(req.user.id, dto);
    return this.usersService.signAvatarUrl(user);
  }

  @Patch('me/password')
  @AllowWhenPasswordChangeRequired()
  @RequirePermission('profile.change_password')
  @ApiOperation({ summary: 'Tự đổi mật khẩu (cần nhập đúng mật khẩu hiện tại)' })
  async changeOwnPassword(@Request() req: any, @Body() dto: ChangePasswordDto) {
    return this.usersService.changeOwnPassword(req.user.id, dto);
  }

  // ==========================================================================
  // XOÁ TÀI KHOẢN: mềm/khôi phục = `users.delete`, cứng = `users.hard_delete`, mặc định CHỈ Admin, tuỳ
  // biến được qua trang "/phan-quyen" (xem UsersService.hardDeleteUser JSDoc
  // để biết cơ chế fallback gán lại dữ liệu liên quan).
  // ==========================================================================

  @Patch(':id/soft-delete')
  @RequirePermission('users.delete')
  @ApiOperation({ summary: 'Xoá mềm tài khoản (chuyển vào thùng rác - dữ liệu vẫn giữ nguyên)' })
  async softDelete(@Param('id', ParseIntPipe) id: number, @Request() req: any) {
    return this.usersService.softDeleteUser(id, req.user.id);
  }

  @Patch('trash/:id/restore')
  @RequirePermission('users.delete')
  @ApiOperation({ summary: 'Khôi phục tài khoản khỏi thùng rác' })
  async restore(@Param('id', ParseIntPipe) id: number, @Request() req: any) {
    return this.usersService.restoreUser(id, req.user.id);
  }

  // Quyền RIÊNG `users.hard_delete` (tách khỏi `users.delete`) - xoá vĩnh viễn không hoàn tác, mặc định chỉ Admin.
  @Delete('trash/:id/hard-delete')
  @RequirePermission('users.hard_delete')
  @ApiOperation({ summary: 'Xoá vĩnh viễn (bắt buộc đã xoá mềm trước) - auto fallback gán data liên quan cho người xoá' })
  async hardDelete(@Param('id', ParseIntPipe) id: number, @Request() req: any) {
    return this.usersService.hardDeleteUser(id, req.user.id);
  }
}