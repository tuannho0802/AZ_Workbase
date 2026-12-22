import { invalidateAuthUser } from '../../common/utils/auth-user-cache.util';
import {
  addRefreshSession,
  countRefreshSessions,
  listRefreshSessions,
  RefreshSessionMeta,
  RefreshSessionSlot,
  revokeRefreshSessions as revokeRefreshSessionsInStore,
  rotateRefreshSession,
  toSessionView,
  SessionView,
} from '../../common/utils/refresh-session-store.util';
import { getCachedSessionIds, invalidateSessionIds, setCachedSessionIds } from '../../common/utils/session-alive-cache.util';
import { Injectable, Logger } from '@nestjs/common';

import { InjectRepository, InjectDataSource } from '@nestjs/typeorm';
import { Repository, In, DataSource, Not } from 'typeorm';
import { User } from '../../database/entities/user.entity';
import { Department } from '../../database/entities/department.entity';
import { RoleEntity } from '../../database/entities/role.entity';
import { Role } from '../../common/enums/role.enum';
import { CreateUserDto } from './dto/create-user.dto';
import { UpdateUserDto } from './dto/update-user.dto';
import { ResetPasswordDto } from './dto/reset-password.dto';
import { UpdateOwnProfileDto } from './dto/update-own-profile.dto';
import { UpdateOwnEmailDto } from './dto/update-own-email.dto';
import { ChangePasswordDto } from './dto/change-password.dto';
import { ConflictException, NotFoundException, ForbiddenException, BadRequestException, UnauthorizedException } from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import { ChangePasswordRequiredDto } from '../auth/dto/change-password-required.dto';
import {
  getCachedPasswordPolicy,
  invalidatePasswordPolicy,
  PasswordPolicyState,
  setCachedPasswordPolicy,
} from '../../common/utils/password-policy-cache.util';
import { AuditService } from '../audit/audit.service';
import { PermissionsVersionService } from '../permissions/permissions-version.service';
import { ApprovalStatus } from '../../common/enums/approval-status.enum';
import { DepartmentsService } from '../departments/departments.service';
import { PositionsService } from '../positions/positions.service';
import { UsersAccessHelper } from './helpers/users-access.helper';
import { PermissionScope } from '../../database/entities/role-permission.entity';
import { referencedTableOf, releaseRemainingUserReferences } from './helpers/user-references.helper';
import { UploadsService } from '../uploads/uploads.service';

/** Loại bỏ field password khỏi object trước khi trả ra API hoặc ghi vào audit log */
function omitPassword<T extends { password?: unknown }>(obj: T): Omit<T, 'password'> {
  const clone: any = { ...obj };
  delete clone.password;
  return clone;
}

/** MySQL UNIQUE bị vi phạm (2 request song song cùng qua bước "kiểm tra rồi ghi"). */
const isDuplicateEntryError = (e: unknown): boolean => {
  const err = e as { code?: string; errno?: number } | null | undefined;
  return err?.code === 'ER_DUP_ENTRY' || err?.errno === 1062;
};

/** [A1-LIKE] Escape ký tự đại diện của LIKE (`%`, `_`, `\`) - ô tìm kiếm phải khớp đúng chuỗi người dùng gõ. */
const escapeLike = (s: string): string => s.replace(/[\\%_]/g, '\\$&');

const REFRESH_STORE_MAX_ATTEMPTS = 3;
const nowEpochSeconds = () => Math.floor(Date.now() / 1000);

/** USERS-IP-01: IP của 1 tài khoản (trang Nhân viên). Mỗi mục null = chưa có dữ liệu. */
export interface UserLoginIpInfo {
  lastLogin: { ip: string; at: string | null } | null;
  lastAttempt: { ip: string; at: string | null; outcome: string } | null;
  register: { ip: string; at: string | null } | null;
}

@Injectable()
export class UsersService {
  private readonly logger = new Logger(UsersService.name);

  constructor(

    @InjectRepository(User)
    private usersRepository: Repository<User>,
    @InjectRepository(Department)
    private departmentsRepository: Repository<Department>,
    @InjectRepository(RoleEntity)
    private roleRepository: Repository<RoleEntity>,
    private readonly auditService: AuditService,
    private readonly departmentsService: DepartmentsService,
    private readonly positionsService: PositionsService,
    private readonly uploadsService: UploadsService,
    @InjectDataSource()
    private readonly dataSource: DataSource,
    // [9D] PermissionsModule là @Global() nên không cần import module. Chỉ dùng cho `hardDeleteUser` (SQL thô, subscriber không thấy).
    private readonly permissionsVersionService: PermissionsVersionService,
  ) {}

  // --- Avatar (Backblaze B2, bucket Private) ------------------------------
  // Xem PLAN_AVATAR_LEAVE_ATTACHMENT_BACKBLAZE_B2.md mục 5.4a: avatarUrl
  // trong DB là OBJECT KEY, KHÔNG PHẢI URL - PHẢI ký lại thành Presigned GET
  // URL (TTL 1h) trước khi trả ra khỏi service cho bất kỳ controller nào.
  // Gọi `signAvatarUrl`/`signAvatarUrls` ở TẤT CẢ nơi trả User(s) ra ngoài -
  // thiếu 1 chỗ là avatar hiện ra key thô, không load được ảnh.

  // ⚠️ Giữ thêm `avatarKey` (= key thô, chính giá trị avatarUrl cột DB TRƯỚC
  // khi ký) song song với avatarUrl đã ký - FE dùng key này làm cache key ổn
  // định cho Cache Storage API (useCachedImage), vì avatarUrl đổi mỗi lần
  // ký lại (query string HMAC khác nhau) nên không dùng làm cache key được.
  async signAvatarUrl<T extends { avatarUrl?: string | null }>(
    user: T | null,
  ): Promise<(T & { avatarKey?: string | null }) | null> {
    if (!user || !user.avatarUrl) return user as (T & { avatarKey?: string | null }) | null;
    const rawKey = user.avatarUrl;
    const signedUrl = await this.uploadsService.signAvatarGetUrl(rawKey);
    return { ...user, avatarUrl: signedUrl, avatarKey: rawKey };
  }

  async signAvatarUrls<T extends { avatarUrl?: string | null }>(
    users: T[],
  ): Promise<(T & { avatarKey?: string | null })[]> {
    return Promise.all(users.map((u) => this.signAvatarUrl(u))) as Promise<(T & { avatarKey?: string | null })[]>;
  }

  /**
   * Xác nhận avatar mới sau khi FE đã PUT thẳng lên B2 (xem
   * UploadsController.presignAvatar). Validate dung lượng thật qua
   * `assertUploadedSizeWithinLimit` (giới hạn đọc động từ settings), xoá
   * avatar cũ trên B2 (best-effort, không chặn luồng chính nếu lỗi).
   *
   * ⚠️ FIX BUG THẬT: từ khi object key avatar đổi sang tên deterministic
   * "{TenNhanVien}_{PhongBan}_{Role}.{ext}" (xem uploads.service.ts -
   * buildReadableFileName), 2 lần upload liên tiếp của CÙNG 1 người (chưa
   * đổi tên/phòng/role) ra ĐÚNG 1 key - PUT sau ghi đè PUT trước lên B2.
   * Nếu vẫn gọi deleteAvatar(oldKey) như cũ, sẽ tự xoá NHẦM ảnh VỪA upload
   * xong (vì oldKey === newKey), để lại avatar vỡ. Chỉ xoá khi 2 key thật
   * sự khác nhau.
   */
  async updateOwnAvatar(userId: number, newKey: string): Promise<User> {
    // [BUG-FIX S8] IDOR: chỉ nhận key do CHÍNH người gọi presign
    // (`avatars/{userId}/...`). Trước đây nhận key bất kỳ -> user A gắn được
    // file avatar của B, lần đổi avatar sau `deleteAvatar(oldKey)` xoá mất
    // file của B (B vỡ ảnh). Chặn cả `..` để không thoát khỏi namespace.
    if (
      typeof newKey !== 'string' ||
      !newKey.startsWith(`avatars/${userId}/`) ||
      newKey.includes('..')
    ) {
      throw new BadRequestException('Key avatar không hợp lệ');
    }
    const limits = await this.uploadsService.getLimits();
    await this.uploadsService.assertUploadedSizeWithinLimit(
      this.uploadsService.avatarsBucket,
      newKey,
      limits.avatarMaxSizeKb,
    );

    const user = await this.usersRepository.findOne({ where: { id: userId } });
    if (!user) {
      throw new NotFoundException('Không tìm thấy nhân viên');
    }
    const oldKey = user.avatarUrl;

    await this.usersRepository.update(userId, { avatarUrl: newKey });

    if (oldKey && oldKey !== newKey) {
      this.uploadsService.deleteAvatar(oldKey);
    }

    // Key avatar có thể TRÙNG (ghi đè cùng tên) -> bỏ URL đã cache để ký URL mới, tránh trình duyệt giữ ảnh cũ.
    this.uploadsService.invalidateAvatarUrl(newKey);

    const updated = await this.usersRepository.findOne({ where: { id: userId } });
    return (await this.signAvatarUrl(updated)) as User;
  }

  /**
   * ⚠️ FIX BUG THẬT (400 "role must be one of the following values" khi gán
   * role tuỳ chỉnh qua trang Nhân viên): DTO giờ chỉ validate ĐỊNH DẠNG mã
   * role (xem update-user.dto.ts), KHÔNG còn hardcode enum 4 role hệ thống
   * nữa - phải tự kiểm tra ở đây role đó có THẬT SỰ tồn tại trong bảng
   * `roles` không (kể cả role tuỳ chỉnh Admin tạo qua trang "Phân quyền").
   * Nếu không check, `usersRepository.save()` sẽ rơi xuống lỗi FK thô từ
   * MySQL (`FK_users_role`) - vẫn CHẶN ĐÚNG nhưng thông báo lỗi khó hiểu,
   * không phải message rõ ràng cho người dùng.
   */
  /**
   * [A1-PRIV] "Manager Full trừ Admin": người KHÔNG phải role `admin` (Assistant/Manager/role tuỳ chỉnh có
   * `users.manage` scope all/department) không được thao tác quản trị (sửa, đặt lại mật khẩu, mở khoá đăng nhập)
   * lên tài khoản role `admin` - nếu không, Assistant đặt lại mật khẩu của Admin rồi đăng nhập bằng tài khoản đó
   * (chiếm quyền Admin). Cùng quy tắc đã có ở `loadSessionTarget()` (thiết bị đăng nhập). Tự thao tác lên chính
   * mình không thuộc trường hợp này (đã có rào chắn riêng ở từng hàm).
   */
  private assertNotAdminTargetForNonAdmin(
    target: Pick<User, 'id' | 'role'>,
    callerId: number,
    callerRole: string,
    message: string,
  ): void {
    if (target.id !== callerId && target.role === Role.ADMIN && callerRole !== Role.ADMIN) {
      throw new ForbiddenException(message);
    }
  }

  /** [A1-DUP] Sau khi DB báo trùng UNIQUE: nếu email thật sự đã có người giữ (kể cả Thùng rác) -> 409 rõ ràng. */
  private async throwIfEmailTaken(email: string, excludeUserId?: number): Promise<void> {
    const existing = await this.usersRepository.findOne({ where: { email }, withDeleted: true });
    if (existing && existing.id !== excludeUserId) {
      throw new ConflictException(UsersService.takenMessage('Email', existing));
    }
  }

  private async validateRoleExists(code: string): Promise<void> {
    const exists = await this.roleRepository.exists({ where: { code } });
    if (!exists) {
      throw new BadRequestException(`Vai trò "${code}" không tồn tại - có thể đã bị xoá, vui lòng chọn lại`);
    }
  }

  async findByEmail(email: string): Promise<User | null> {
    // password có select: false trong entity -> phải addSelect thủ công vì cần so khớp lúc login
    return this.usersRepository
      .createQueryBuilder('user')
      .addSelect('user.password')
      .where('user.email = :email', { email })
      .getOne();
  }

  /**
   * Như `findByEmail()` nhưng KÈM tài khoản đã xoá mềm (thùng rác) - dùng cho luồng login (để báo đúng "đã bị
   * từ chối/đã bị xoá" thay vì "không tồn tại") và đăng ký (email của tài khoản đã xoá vẫn bị UNIQUE giữ chỗ).
   */
  async findByEmailIncludingDeleted(email: string): Promise<User | null> {
    return this.usersRepository
      .createQueryBuilder('user')
      .withDeleted()
      .addSelect('user.password')
      .where('user.email = :email', { email })
      .getOne();
  }

  // ⚠️ MỚI - thêm tham số `relations` (mặc định RỖNG - giữ nguyên hành vi
  // cũ cho hot-path `JwtStrategy.validate()` chạy trên MỌI request đã đăng
  // nhập, không cần JOIN gì thêm vì chỉ đọc field scalar departmentId/
  // positionId/isRootAdmin trực tiếp trên entity, không cần object quan hệ
  // đầy đủ). FIX BUG THẬT: `GET /users/me` (getProfile()) gọi hàm này mà
  // KHÔNG truyền relations -> `department`/`position` luôn `undefined` trên
  // response -> trang Profile (xem chính mình, `isSelf=true` ở
  // `profile/page.tsx`) LUÔN hiển thị "Chưa có phòng ban" dù user thực sự
  // có phòng ban/vị trí trong DB (trong khi xem NGƯỜI KHÁC qua GET
  // /users/:id vẫn đúng vì `findOne()` có JOIN sẵn) - lỗi phát hiện khi rà
  // soát để thêm hiển thị Vị trí ở FE.
  async findById(id: number, relations: string[] = []): Promise<User | null> {
    // [PERF] findOne() + relations tự gắn `take: 1` -> TypeORM sinh query 2 bước
    // `SELECT DISTINCT ... FROM (SELECT <toàn bộ cột + JOIN>) distinctAlias
    // ORDER BY id LIMIT 1` (derived table), chậm trên DB remote. Với JOIN
    // ManyToOne + lọc theo PK thì không cần DISTINCT -> dùng QueryBuilder.getOne().
    if (relations.length === 0) {
      return this.usersRepository.findOne({ where: { id } });
    }
    const qb = this.usersRepository.createQueryBuilder('user').where('user.id = :id', { id });
    relations.forEach((rel) => qb.leftJoinAndSelect(`user.${rel}`, rel));
    return qb.getOne();
  }

  async findOne(id: number, currentUserId: number, currentUserRole: string, scope?: string | null): Promise<User | null> {
    // ⚠️ MỚI - thêm 'position' cùng 'department' (rà soát BE Position
    // 2026-09-10): trước đây FE (trang Chi tiết nhân viên/Profile xem người
    // khác, dùng GET /users/:id) không có cách nào hiển thị Vị trí dù
    // `positionId` đã lưu đúng trong DB - quan hệ chỉ được khai ở entity,
    // KHÔNG được join ở đây nên `user.position` luôn undefined trên response.
    // [PERF] QueryBuilder.getOne() thay findOne()+relations để tránh query DISTINCT 2 bước (xem findById).
    const user = await this.usersRepository
      .createQueryBuilder('user')
      .leftJoinAndSelect('user.department', 'department')
      .leftJoinAndSelect('user.position', 'position')
      .where('user.id = :id', { id })
      .getOne();
    if (!user) {
      throw new NotFoundException('Không tìm thấy nhân viên');
    }
    // ⚠️ FIX PERMISSIONS.md mục 2.2: trước đây CHỈ Admin/chính mình xem
    // được (Assistant/Manager bị chặn dù đã đúng @Roles ở controller) -
    // giờ dùng chung UsersAccessHelper: Assistant xem mọi người ngang
    // Admin; Manager xem được user trong phòng ban mình quản lý + chính
    // mình; Employee chỉ xem chính mình.
    const allowed = await UsersAccessHelper.canManageUser(
      this.departmentsRepository,
      user.id,
      user.departmentId,
      currentUserId,
      currentUserRole,
      scope,
    );
    if (!allowed) {
      throw new ForbiddenException('Bạn không có quyền xem thông tin nhân viên này');
    }
    return user;
  }

  /**
   * Khoá đăng nhập tạm thời. Mọi lệnh dùng đồng hồ DB (NOW()) + `updated_at = updated_at` để KHÔNG làm đổi
   * "Sửa cuối" của user (cột có ON UPDATE CURRENT_TIMESTAMP).
   */
  /** Số giây còn khoá của nhiều user trong 1 query. Chỉ trả các user ĐANG bị khoá (Map rỗng nếu không ai). */
  async getLoginLockSecondsMap(userIds: number[]): Promise<Map<number, number>> {
    const map = new Map<number, number>();
    if (userIds.length === 0) return map;
    const rows: Array<{ id: number; s: number | string }> = await this.usersRepository.query(
      `SELECT id, TIMESTAMPDIFF(SECOND, NOW(), locked_until) AS s FROM users
       WHERE id IN (${userIds.map(() => '?').join(',')}) AND locked_until IS NOT NULL AND locked_until > NOW()`,
      userIds,
    );
    for (const r of rows) map.set(Number(r.id), Math.max(Number(r.s), 0));
    return map;
  }

  /**
   * USERS-IP-01: thông tin IP của nhiều tài khoản cho trang Nhân viên (chỉ người quản lý nhân viên phạm vi toàn hệ thống
   * được xem - controller kiểm quyền). Mỗi user:
   *  - `lastLogin`: IP + lúc đăng nhập THÀNH CÔNG gần nhất (`users.last_login_ip` / `last_login_at`).
   *  - `lastAttempt`: lần GỌI ĐĂNG NHẬP gần nhất (mọi kết quả: sai mật khẩu, chờ duyệt bị từ chối, bị khoá...) từ cột
   *    `users.last_attempt_*` - thấy được IP của tài khoản chưa đăng nhập thành công lần nào.
   *  - `register`: IP tự đăng ký (audit `USER_SELF_REGISTER`, có IP từ bản này).
   * Từng nguồn lỗi (chưa chạy migration / bảng chưa có) -> bỏ qua nguồn đó, không ném.
   */
  async getLoginIpInfo(users: Array<{ id: number; email?: string | null }>): Promise<Map<number, UserLoginIpInfo>> {
    const out = new Map<number, UserLoginIpInfo>();
    const ids = [...new Set(users.map((u) => Number(u.id)).filter((id) => Number.isInteger(id) && id > 0))];
    if (!ids.length) return out;
    for (const id of ids) out.set(id, { lastLogin: null, lastAttempt: null, register: null });
    const ph = (n: number) => Array.from({ length: n }, () => '?').join(',');
    const toIso = (v: unknown) => (v ? new Date(v as string).toISOString() : null);

    try {
      const rows: Array<{ id: number; ip: string | null; at: Date | null }> = await this.usersRepository.query(
        `SELECT id, last_login_ip AS ip, last_login_at AS at FROM users WHERE id IN (${ph(ids.length)}) AND last_login_ip IS NOT NULL`,
        ids,
      );
      for (const r of rows) if (r.ip) out.get(Number(r.id))!.lastLogin = { ip: r.ip, at: toIso(r.at) };
    } catch {
      this.logger.warn('USERS-IP-01: không đọc được last_login_ip');
    }

    // USERS-IP-03: lần thử đăng nhập gần nhất đọc từ cột trên `users` (ghi lúc đăng nhập + backfill bằng migration
    // 1786548000000), KHÔNG quét `ip_access_logs` nữa (bảng log rất lớn; câu quét đó từng góp phần làm đứng prod).
    // Chưa chạy migration -> cột chưa có -> bỏ qua, trang vẫn hiện "Chưa xác nhận IP".
    try {
      const rows: Array<{ id: number; ip: string | null; at: Date | null; outcome: string | null }> = await this.usersRepository.query(
        `SELECT id, last_attempt_ip AS ip, last_attempt_at AS at, last_attempt_outcome AS outcome FROM users
          WHERE id IN (${ph(ids.length)}) AND last_attempt_ip IS NOT NULL`,
        ids,
      );
      for (const r of rows) {
        if (r.ip) out.get(Number(r.id))!.lastAttempt = { ip: r.ip, at: toIso(r.at), outcome: r.outcome ?? 'unknown' };
      }
    } catch {
      this.logger.warn('USERS-IP-03: chưa có cột last_attempt_ip (chưa chạy migration 1786548000000)');
    }

    try {
      const rows: Array<{ entity_id: number; ip_address: string | null; created_at: Date }> = await this.usersRepository.query(
        `SELECT entity_id, ip_address, created_at FROM audit_logs
          WHERE action = 'USER_SELF_REGISTER' AND entity_type = 'user' AND entity_id IN (${ph(ids.length)}) AND ip_address IS NOT NULL
          ORDER BY id DESC`,
        ids,
      );
      for (const r of rows) {
        const info = out.get(Number(r.entity_id));
        if (info && !info.register && r.ip_address) info.register = { ip: r.ip_address, at: toIso(r.created_at) };
      }
    } catch {
      this.logger.warn('USERS-IP-01: không đọc được IP đăng ký');
    }
    return out;
  }

  /**
   * USERS-IP-03: lưu IP của lần thử đăng nhập gần nhất lên chính tài khoản (theo id, không có id thì theo email).
   * Email so theo collation của cột (không phân biệt hoa thường, dùng được index unique). Email không tồn tại -> không dòng nào bị đổi. Lỗi (chưa chạy migration 1786548000000) -> bỏ qua, không ném.
   */
  async recordLoginAttemptIp(args: { userId?: number | null; email?: string | null; ip: string | null; outcome: string }): Promise<void> {
    if (!args.ip) return;
    const byId = typeof args.userId === 'number' && Number.isInteger(args.userId) && args.userId > 0;
    const email = typeof args.email === 'string' ? args.email.trim() : '';
    if (!byId && !email) return;
    try {
      await this.usersRepository.query(
        `UPDATE users SET last_attempt_ip = ?, last_attempt_at = NOW(), last_attempt_outcome = ?
          WHERE ${byId ? 'id = ?' : 'email = ?'} LIMIT 1`,
        [args.ip.slice(0, 45), args.outcome.slice(0, 32), byId ? args.userId : email],
      );
    } catch {
      this.logger.warn('USERS-IP-03: không lưu được IP thử đăng nhập (chưa chạy migration 1786548000000?)');
    }
  }

  /** `last_login_ip` của nhiều user (chỉ trả user có giá trị). Lỗi (chưa chạy migration) -> Map rỗng, không ném. */
  async getLastLoginIpMap(userIds: number[]): Promise<Map<number, string>> {
    const map = new Map<number, string>();
    if (userIds.length === 0) return map;
    try {
      const rows: Array<{ id: number; ip: string | null }> = await this.usersRepository.query(
        `SELECT id, last_login_ip AS ip FROM users WHERE id IN (${userIds.map(() => '?').join(',')}) AND last_login_ip IS NOT NULL`,
        userIds,
      );
      for (const r of rows) if (r.ip) map.set(Number(r.id), r.ip);
    } catch (err) {
      this.logger.warn('Không đọc được last_login_ip (đã chạy migration AddLoginIpSecurity chưa?)');
    }
    return map;
  }

  /**
   * Mở khoá đăng nhập sớm cho 1 nhân viên (xoá bộ đếm sai + `locked_until`). Cùng phạm vi quyền với
   * `resetPassword` (`users.manage` + `canManageUser`).
   */
  async unlockLogin(id: number, callerId: number, callerRole: string, scope?: string | null) {
    const user = await this.findById(id);
    if (!user) {
      throw new NotFoundException('Không tìm thấy nhân viên');
    }

    const allowed = await UsersAccessHelper.canManageUser(
      this.departmentsRepository,
      user.id,
      user.departmentId,
      callerId,
      callerRole,
      scope,
    );
    if (!allowed) {
      throw new ForbiddenException('Bạn không có quyền mở khoá đăng nhập của nhân viên này');
    }
    this.assertNotAdminTargetForNonAdmin(user, callerId, callerRole, 'Chỉ Admin mới mở khoá đăng nhập được cho tài khoản Admin');

    await this.clearLoginFailures(id);

    // P3.3: trả thêm IP đăng nhập gần nhất để Admin biết có cần mở khoá IP ở tab "IP bị khoá" không.
    const lastLoginIp = (await this.getLastLoginIpMap([id])).get(id) ?? null;

    this.auditService.logActionAsync(callerId, 'UNLOCK_LOGIN', 'user', id, null, {
      targetUser: { id, name: user.name },
      lastLoginIp,
    });
    this.logger.log(`[Users] User ID ${id} được mở khoá đăng nhập bởi ${callerId}`);

    return { success: true, message: 'Đã mở khoá đăng nhập', lastLoginIp };
  }

  /** Số giây còn bị khoá (0 = không bị khoá). */
  async getLoginLockRemainingSeconds(userId: number): Promise<number> {
    const rows: Array<{ s: number | string | null }> = await this.usersRepository.query(
      `SELECT GREATEST(TIMESTAMPDIFF(SECOND, NOW(), locked_until), 0) AS s FROM users WHERE id = ?`,
      [userId],
    );
    return Number(rows[0]?.s ?? 0);
  }

  /**
   * [SECURITY-BF-01] GIỮ CHỖ 1 lượt thử mật khẩu TRƯỚC khi so bcrypt (1 câu UPDATE nguyên tử).
   *
   * Lỗi cũ (TOCTOU): `getLoginLockRemainingSeconds()` -> bcrypt -> `recordFailedLogin()` không nguyên tử, nên N request
   * bắn SONG SONG đều qua được bước kiểm tra khoá rồi mới cộng bộ đếm -> mỗi "loạt" kẻ tấn công thử được N mật khẩu thay
   * vì `maxAttempts` (đã tái hiện: 20 mật khẩu song song, mật khẩu đúng ở lượt 20 vẫn đăng nhập được).
   *
   * Giờ: chỉ cộng (và cho phép so mật khẩu) khi tài khoản KHÔNG bị khoá và số lượt đã tính (kể cả lượt đang chạy) còn
   * dưới ngưỡng; khoá đã hết hạn -> đếm lại từ 1. Đăng nhập đúng -> `clearLoginFailures()` trả về 0 như cũ; sai ->
   * `recordFailedLogin()` CHỈ chốt khoá (KHÔNG cộng thêm lần nữa). Không giữ được chỗ -> chốt khoá nếu đã chạm ngưỡng
   * và trả số giây còn khoá.
   */
  async reserveLoginAttempt(
    userId: number,
    maxAttempts: number,
    lockMinutes: number,
  ): Promise<{ reserved: boolean; lockedSeconds: number }> {
    const result: unknown = await this.usersRepository.query(
      `UPDATE users SET
         failed_login_attempts = CASE WHEN locked_until IS NOT NULL AND locked_until <= NOW() THEN 1 ELSE failed_login_attempts + 1 END,
         locked_until = CASE WHEN locked_until IS NOT NULL AND locked_until <= NOW() THEN NULL ELSE locked_until END,
         updated_at = updated_at
       WHERE id = ?
         AND ((locked_until IS NOT NULL AND locked_until <= NOW())
              OR (locked_until IS NULL AND failed_login_attempts < ?))`,
      [userId, maxAttempts],
    );
    if (affectedRowsOf(result) > 0) return { reserved: true, lockedSeconds: 0 };
    const { lockedSeconds } = await this.recordFailedLogin(userId, maxAttempts, lockMinutes);
    return { reserved: false, lockedSeconds };
  }

  /**
   * Chốt 1 lần SAI mật khẩu đã được giữ chỗ bằng `reserveLoginAttempt()` (bộ đếm ĐÃ được cộng ở đó - hàm này KHÔNG
   * cộng nữa). Đạt `maxAttempts` -> đặt `locked_until = NOW() + lockMinutes`. Trả số lần sai hiện tại + số giây còn khoá.
   */
  async recordFailedLogin(
    userId: number,
    maxAttempts: number,
    lockMinutes: number,
  ): Promise<{ attempts: number; lockedSeconds: number }> {
    // [AGENT] OLD CODE (giữ để rollback - đi cùng bỏ gọi reserveLoginAttempt ở AuthService.loginCore):
    // await this.usersRepository.query(
    //   `UPDATE users SET
    //      failed_login_attempts = CASE WHEN locked_until IS NOT NULL AND locked_until <= NOW() THEN 1 ELSE failed_login_attempts + 1 END,
    //      locked_until = CASE WHEN locked_until IS NOT NULL AND locked_until <= NOW() THEN NULL ELSE locked_until END,
    //      updated_at = updated_at
    //    WHERE id = ?`,
    //   [userId],
    // );
    await this.usersRepository.query(
      `UPDATE users SET locked_until = DATE_ADD(NOW(), INTERVAL ? MINUTE), updated_at = updated_at
       WHERE id = ? AND failed_login_attempts >= ? AND (locked_until IS NULL OR locked_until <= NOW())`,
      [lockMinutes, userId, maxAttempts],
    );
    const rows: Array<{ a: number | string; s: number | string | null }> = await this.usersRepository.query(
      `SELECT failed_login_attempts AS a, GREATEST(TIMESTAMPDIFF(SECOND, NOW(), locked_until), 0) AS s FROM users WHERE id = ?`,
      [userId],
    );
    return { attempts: Number(rows[0]?.a ?? 0), lockedSeconds: Number(rows[0]?.s ?? 0) };
  }

  /** Đăng nhập đúng -> xoá bộ đếm + khoá. Chỉ ghi DB khi thật sự có gì để xoá (tiết kiệm CPU). */
  async clearLoginFailures(userId: number): Promise<void> {
    await this.usersRepository.query(
      `UPDATE users SET failed_login_attempts = 0, locked_until = NULL, updated_at = updated_at
       WHERE id = ? AND (failed_login_attempts > 0 OR locked_until IS NOT NULL)`,
      [userId],
    );
  }

  async updateLastLogin(id: number, ip?: string | null): Promise<void> {
    await this.usersRepository.update(id, { lastLoginAt: new Date() });
    if (ip) {
      // P3.2: best-effort — chưa chạy migration AddLoginIpSecurity thì KHÔNG được làm hỏng đăng nhập.
      try {
        await this.usersRepository.query(`UPDATE users SET last_login_ip = ?, updated_at = updated_at WHERE id = ?`, [ip, id]);
      } catch (err) {
        this.logger.warn(`Không ghi được last_login_ip cho user ${id} (đã chạy migration AddLoginIpSecurity chưa?)`);
      }
    }
  }

  /**
   * `token = null` -> THU HỒI toàn bộ phiên (đăng xuất / đổi mật khẩu / khoá tài khoản).
   * `token` có giá trị -> THÊM 1 phiên (đăng nhập) vào danh sách phiên của user, các thiết bị khác KHÔNG bị ảnh hưởng.
   * Xem `common/utils/refresh-session-store.util.ts` (đã bỏ bcrypt: bcrypt chỉ đọc 72 byte đầu của JWT).
   */
  async saveRefreshToken(userId: number, token: string | null, meta?: RefreshSessionMeta): Promise<void> {
    // [AGENT] OLD CODE: const hashedRefreshToken = token ? await bcrypt.hash(token, 10) : null; rồi UPDATE ... SET hashed_refresh_token
    if (token === null) {
      await this.setRefreshStore(userId, null);
      return;
    }
    for (let attempt = 0; attempt < REFRESH_STORE_MAX_ATTEMPTS; attempt++) {
      const current = await this.findByIdWithRefreshToken(userId);
      const next = addRefreshSession(current?.hashedRefreshToken, token, nowEpochSeconds(), meta);
      const isLast = attempt === REFRESH_STORE_MAX_ATTEMPTS - 1;
      if (isLast || (await this.compareAndSetRefreshStore(userId, current?.hashedRefreshToken ?? null, next))) {
        if (isLast) await this.setRefreshStore(userId, next);
        return;
      }
    }
  }

  /**
   * Làm mới 1 phiên: `presentedToken` phải thuộc 1 phiên của user -> thay bằng `newToken`.
   * Trả `false` nếu không thuộc phiên nào (tái sử dụng/giả mạo) - NGƯỜI GỌI quyết định thu hồi.
   * Ghi bằng so-sánh-và-đặt (compare-and-set) để 2 thiết bị làm mới CÙNG LÚC không ghi đè phiên của nhau.
   */
  async rotateRefreshToken(
    userId: number,
    presentedToken: string,
    newToken: string,
    initialStored?: string | null,
    meta?: RefreshSessionMeta,
  ): Promise<boolean> {
    let stored = initialStored;
    for (let attempt = 0; attempt < REFRESH_STORE_MAX_ATTEMPTS; attempt++) {
      if (stored === undefined) stored = (await this.findByIdWithRefreshToken(userId))?.hashedRefreshToken ?? null;
      const result = await rotateRefreshSession(stored, presentedToken, newToken, nowEpochSeconds(), meta);
      if (!result.ok) return false;
      const isLast = attempt === REFRESH_STORE_MAX_ATTEMPTS - 1;
      if (isLast) {
        await this.setRefreshStore(userId, result.next);
        return true;
      }
      if (await this.compareAndSetRefreshStore(userId, stored ?? null, result.next)) return true;
      stored = undefined; // thua cuộc đua ghi -> đọc lại bản mới nhất rồi thử lại
    }
    return false;
  }

  private async setRefreshStore(userId: number, value: string | null): Promise<void> {
    // Query builder vì cột `select: false`.
    await this.usersRepository
      .createQueryBuilder()
      .update(User)
      .set({ hashedRefreshToken: value })
      .where('id = :id', { id: userId })
      .execute();
    invalidateSessionIds(userId); // P5: cache `sid` còn hiệu lực - thu hồi ở instance này có hiệu lực ngay
  }

  private async compareAndSetRefreshStore(
    userId: number,
    expected: string | null,
    next: string | null,
  ): Promise<boolean> {
    const result = await this.usersRepository
      .createQueryBuilder()
      .update(User)
      .set({ hashedRefreshToken: next })
      .where('id = :id', { id: userId })
      .andWhere('hashed_refresh_token <=> :expected', { expected })
      .execute();
    const ok = (result.affected ?? 0) > 0;
    if (ok) invalidateSessionIds(userId);
    return ok;
  }

  // ==========================================================================
  // PLAN P5 - Quản lý phiên & thiết bị (JSON v3 trong `users.hashed_refresh_token`, KHÔNG migration)
  // ==========================================================================

  /** Đọc thô cột `hashed_refresh_token` (select:false). `undefined` = không có user. */
  private async readRefreshStoreRaw(userId: number): Promise<string | null | undefined> {
    const rows: Array<{ raw: string | null }> = await this.usersRepository.query(
      `SELECT hashed_refresh_token AS raw FROM users WHERE id = ?`,
      [userId],
    );
    if (!rows || rows.length === 0) return undefined;
    return rows[0].raw ?? null;
  }

  /**
   * `JwtStrategy` hỏi: phiên `sid` còn hiệu lực không? Cache 15s/instance CHỈ dùng để CHO PHÉP; không có trong cache
   * thì đọc lại DB (nguồn sự thật) để không 401 oan khi vừa đăng nhập ở instance khác.
   */
  async isSessionAlive(userId: number, sid: string): Promise<boolean> {
    if (getCachedSessionIds(userId)?.has(sid)) return true;
    const raw = await this.readRefreshStoreRaw(userId);
    if (raw === undefined) return false;
    const ids = listRefreshSessions(raw, nowEpochSeconds()).map((x) => x.id);
    setCachedSessionIds(userId, ids);
    return ids.includes(sid);
  }

  /** Các phiên còn hạn của 1 user (hoạt động gần nhất trước). */
  async getRefreshSessions(userId: number): Promise<RefreshSessionSlot[]> {
    const raw = await this.readRefreshStoreRaw(userId);
    return listRefreshSessions(raw ?? null, nowEpochSeconds());
  }

  /**
   * Thu hồi phiên: `sid` = 1 phiên, `exceptSid` = mọi phiên trừ phiên đó, không truyền = tất cả. Trả số phiên đã gỡ.
   * Đọc-sửa-ghi bằng compare-and-set (cùng cơ chế `rotateRefreshToken`); lần cuối ghi thẳng để không kẹt.
   */
  async revokeRefreshSessions(userId: number, opts: { sid?: string; exceptSid?: string } = {}): Promise<number> {
    for (let attempt = 0; attempt < REFRESH_STORE_MAX_ATTEMPTS; attempt++) {
      const raw = (await this.readRefreshStoreRaw(userId)) ?? null;
      const { next, removed } = revokeRefreshSessionsInStore(raw, opts, nowEpochSeconds());
      if (removed === 0 && (opts.sid || opts.exceptSid)) return 0; // không có gì để gỡ -> không ghi DB
      const isLast = attempt === REFRESH_STORE_MAX_ATTEMPTS - 1;
      if (isLast) {
        await this.setRefreshStore(userId, next);
        return removed;
      }
      if (await this.compareAndSetRefreshStore(userId, raw, next)) return removed;
    }
    return 0;
  }

  /** Số phiên của nhiều user - đếm Ở ỨNG DỤNG (dòng bcrypt cũ/NULL/JSON hỏng không làm lỗi, chỉ không có trong Map). */
  async getSessionCountMap(userIds: number[]): Promise<Map<number, number>> {
    const map = new Map<number, number>();
    if (userIds.length === 0) return map;
    try {
      const rows: Array<{ id: number; raw: string | null }> =
        (await this.usersRepository.query(
          `SELECT id, hashed_refresh_token AS raw FROM users WHERE id IN (${userIds.map(() => '?').join(',')}) AND hashed_refresh_token IS NOT NULL`,
          userIds,
        )) ?? [];
      const now = nowEpochSeconds();
      for (const r of rows) {
        const n = countRefreshSessions(r.raw, now);
        if (n > 0) map.set(Number(r.id), n);
      }
    } catch (err) {
      this.logger.warn('Không đếm được số phiên đăng nhập');
    }
    return map;
  }

  /** Nạp user đích + kiểm tra quyền quản lý. Manager/role khác KHÔNG xem/đăng xuất được tài khoản `admin`. */
  private async loadSessionTarget(targetId: number, callerId: number, callerRole: string, scope?: string | null) {
    const target = await this.usersRepository.findOne({
      where: { id: targetId },
      select: ['id', 'name', 'departmentId', 'role'] as any,
    });
    if (!target) throw new NotFoundException('Không tìm thấy nhân viên');
    const allowed = await UsersAccessHelper.canManageUser(
      this.departmentsRepository,
      target.id,
      target.departmentId,
      callerId,
      callerRole,
      scope,
    );
    if (!allowed || (target.role === Role.ADMIN && callerRole !== Role.ADMIN)) {
      throw new ForbiddenException('Bạn không có quyền quản lý thiết bị đăng nhập của nhân viên này');
    }
    return target;
  }

  async listSessionsOfUser(
    targetId: number,
    callerId: number,
    callerRole: string,
    scope?: string | null,
  ): Promise<{ user: { id: number; name: string }; sessions: SessionView[] }> {
    const target = await this.loadSessionTarget(targetId, callerId, callerRole, scope);
    const slots = await this.getRefreshSessions(targetId);
    const now = nowEpochSeconds();
    return { user: { id: target.id, name: target.name }, sessions: slots.map((x) => toSessionView(x, now, null)) };
  }

  /** `sid` = đăng xuất 1 thiết bị (404 nếu không có); bỏ trống = đăng xuất MỌI thiết bị. Có audit. */
  async revokeSessionsOfUser(
    targetId: number,
    callerId: number,
    callerRole: string,
    scope?: string | null,
    sid?: string,
  ): Promise<{ success: boolean; removed: number }> {
    const target = await this.loadSessionTarget(targetId, callerId, callerRole, scope);
    const removed = await this.revokeRefreshSessions(targetId, sid ? { sid } : {});
    if (sid && removed === 0) throw new NotFoundException('Thiết bị này không còn đăng nhập');

    this.auditService.logSecurityEventAsync({
      userId: callerId,
      action: sid ? 'SESSION_REVOKED' : 'FORCE_LOGOUT',
      entityId: targetId,
      detail: { targetUser: { id: target.id, name: target.name }, ...(sid ? { sid } : { removed }) },
    });
    this.logger.log(`[Users] User ID ${callerId} đăng xuất ${sid ? 'thiết bị' : 'mọi thiết bị'} của user ID ${targetId}`);
    return { success: true, removed };
  }

  async findByIdWithRefreshToken(id: number): Promise<User | null> {
    return this.usersRepository
      .createQueryBuilder('user')
      .addSelect('user.hashedRefreshToken')
      .where('user.id = :id', { id })
      .getOne();
  }

  async findEmployees(callerId: number, callerRole: string, targetRole?: string, isFullList = false): Promise<User[]> {
    // [A1-PENDING] Chỉ tài khoản ĐÃ DUYỆT: trước đây tài khoản tự đăng ký đang CHỜ DUYỆT (isActive=true mặc định)
    // cũng hiện ở mọi dropdown chọn nhân viên -> giao được khách/nhóm cho người chưa đăng nhập được, và ai gọi
    // /auth/register (công khai) cũng chen được tên vào danh sách này. (Bị từ chối = đã xoá mềm nên vốn đã bị loại.)
    const whereCondition: any = { isActive: true, approvalStatus: ApprovalStatus.APPROVED };
    if (targetRole) {
      whereCondition.role = targetRole;
    }

    // ⚠️ FIX BUG THẬT: endpoint này (GET /users/all) là nguồn dữ liệu DUY
    // NHẤT cho MỌI dropdown chọn nhân viên trong app (SalesUserSelect,
    // BulkAssignModal, CustomerAssignmentsTab, GroupManagersModal,
    // nhom-lien-ket, chia-data) - trước đây chỉ JOIN 'department', thiếu
    // 'position' -> dù FE có hiển thị Tag Vị trí thì cũng luôn undefined ở
    // TẤT CẢ các dropdown này. Thêm relations đối xứng với findAll()
    // (GET /users) đã JOIN đủ cả 2 từ trước.
    return this.usersRepository.find({
      where: whereCondition,
      relations: ['department', 'position'],
      order: { name: 'ASC' }
    });
  }

  async findAll(userId: number, userRole: string, scope?: string | null, options: { role?: string; departmentId?: number; positionId?: number; isActive?: boolean; search?: string; page?: number; limit?: number; includeSessionCount?: boolean } = {}) {
    const { role, departmentId, positionId, isActive, search, page = 1, limit = 20, includeSessionCount = false } = options;

    const queryBuilder = this.usersRepository.createQueryBuilder('user')
      .leftJoinAndSelect('user.department', 'department')
      // ⚠️ MỚI - cùng lý do ở findOne() phía trên: danh sách Nhân viên
      // (GET /users, bảng chính ở trang /users) cần join 'position' để FE
      // hiển thị cột Vị trí, tránh phải gọi thêm request riêng cho từng dòng.
      .leftJoinAndSelect('user.position', 'position')
      .where('1=1');

    // ⚠️ FIX PERMISSIONS.md mục 2.2: trước đây có comment "Visibility logic:
    // All roles can see all users (Department agnostic)" - KHÔNG áp filter
    // gì cả, mọi role đã đăng nhập (kể cả Employee) thấy được toàn bộ danh
    // sách phân trang đầy đủ thông tin. Giờ dùng UsersAccessHelper: Admin/
    // Assistant thấy tất cả; Manager chỉ phòng ban mình quản lý (+ chính
    // mình); Employee chỉ chính mình.
    UsersAccessHelper.applyViewFilter(queryBuilder, userId, userRole, scope);

    // Tài khoản bị từ chối đăng ký không thuộc danh sách Nhân viên (đã xoá mềm ở rejectUser(); dòng cũ chưa dọn
    // cũng bị loại ở đây cho chắc).
    queryBuilder.andWhere('user.approvalStatus != :rejected', { rejected: ApprovalStatus.REJECTED });

    if (role) {
      queryBuilder.andWhere('user.role = :role', { role });
    }
    if (departmentId) {
      queryBuilder.andWhere('user.departmentId = :departmentId', { departmentId });
    }
    if (positionId) {
      queryBuilder.andWhere('user.positionId = :positionId', { positionId });
    }
    if (isActive !== undefined) {
      queryBuilder.andWhere('user.isActive = :isActive', { isActive });
    }
    // [A1-LIKE] Trước đây ghép thẳng `%${search}%`: gõ "%" hoặc "_" khớp MỌI nhân viên, "a_b" khớp cả "axb".
    // Escape ký tự đại diện + bỏ khoảng trắng 2 đầu (chỉ gõ dấu cách = không lọc).
    const searchTerm = typeof search === 'string' ? search.trim() : '';
    if (searchTerm) {
      queryBuilder.andWhere('(user.name LIKE :search OR user.email LIKE :search)', { search: `%${escapeLike(searchTerm)}%` });
    }

    const [data, total] = await queryBuilder
      .offset((page - 1) * limit)
      .limit(limit)
      .orderBy('user.id', 'DESC')
      .getManyAndCount();

    // Số giây còn bị khoá đăng nhập (0 = không khoá) cho từng dòng - FE hiện đồng hồ đếm ngược + nút "Mở khoá".
    const lockMap = await this.getLoginLockSecondsMap(data.map((u) => u.id));
    // P3.3: kèm IP đăng nhập thành công gần nhất cho các user ĐANG bị khoá (để Admin đối chiếu với danh sách IP bị khoá).
    const lockedIps = await this.getLastLoginIpMap([...lockMap.keys()]);
    // P5: số thiết bị đang đăng nhập (đếm ở ứng dụng, chỉ đọc đúng các user của trang hiện tại).
    // CHỈ khi người gọi có quyền `users.sessions` (controller truyền `includeSessionCount`).
    const sessionMap = includeSessionCount ? await this.getSessionCountMap(data.map((u) => u.id)) : new Map<number, number>();
    const dataWithLock = data.map((u) =>
      Object.assign(u, {
        loginLockSeconds: lockMap.get(u.id) ?? 0,
        lastLoginIp: lockedIps.get(u.id) ?? null,
      }, includeSessionCount ? { sessionCount: sessionMap.get(u.id) ?? 0 } : {}),
    );

    return {
      data: dataWithLock,
      total,
      page,
      limit
    };
  }

  /**
   * Thông báo trùng email / mã nhân viên. Cột UNIQUE tính CẢ tài khoản trong Thùng rác (xoá mềm vẫn giữ dòng),
   * nên nói rõ khi bản trùng đang nằm trong Thùng rác để Admin biết khôi phục hoặc xoá vĩnh viễn nó.
   */
  static takenMessage(label: string, existing: Pick<User, 'name' | 'deletedAt'>): string {
    if (existing.deletedAt) {
      return `${label} đang thuộc tài khoản "${existing.name}" trong Thùng rác. Hãy khôi phục tài khoản đó, hoặc xoá vĩnh viễn nó rồi thử lại.`;
    }
    return `${label} đã tồn tại`;
  }

  /**
   * Sinh mã nhân viên tiếp theo dạng AZ+số tăng dần (AZ001, AZ002...) - dựa
   * trên mã LỚN NHẤT hiện có KHỚP ĐÚNG định dạng AZ<số> (không dùng COUNT số
   * dòng, vì admin có thể đặt tay mã tuỳ ý/không liên tục, hoặc user đã bị
   * xoá tạo khoảng trống - COUNT dễ sinh trùng mã đã tồn tại).
   */
  private async generateNextEmployeeCode(): Promise<string> {
    const result = await this.usersRepository
      .createQueryBuilder('user')
      // [AGENT] FIX: bắt buộc withDeleted() - cột employee_code UNIQUE áp dụng cả
      // cho user đã xóa mềm (deleted_at != NULL). Thiếu dòng này, QueryBuilder tự
      // thêm `deleted_at IS NULL` -> bỏ sót mã lớn nhất đang nằm trong thùng rác
      // -> sinh lại đúng mã đó -> ER_DUP_ENTRY (500 khi đăng ký/tạo nhân viên).
      .withDeleted()
      .select(
        'MAX(CAST(SUBSTRING(user.employee_code, 3) AS UNSIGNED))',
        'maxNum',
      )
      .where("user.employee_code REGEXP '^AZ[0-9]+$'")
      .getRawOne();

    const nextNum = (Number(result?.maxNum) || 0) + 1;
    return `AZ${String(nextNum).padStart(3, '0')}`;
  }

  /**
   * ⚠️ FIX BUG THẬT (báo lỗi trực tiếp từ người dùng: trang "Nhật ký hệ
   * thống" / audit log tài khoản hiển thị raw FK thô kiểu "positionId: Trống
   * -> 3" - vô nghĩa với người đọc, lộ ID nội bộ) - mirror ĐÚNG
   * `CustomersService.buildCustomerAuditSnapshot()`: dựng 1 snapshot "sạch"
   * cho oldData/newData của audit log user, thay vì log thẳng cả entity
   * `User` (nơi `department`/`position`/`leaveApprover` là relation CHỈ có
   * khi được load tường minh - `findOne({ where: { id } })` mặc định KHÔNG
   * load - nên trước đây oldData/newData chỉ còn lại đúng cột FK thô
   * `departmentId`/`positionId`/`leaveApproverId` dạng số).
   *
   * Yêu cầu gọi hàm này với 1 `User` đã LOAD ĐỦ 3 relation
   * (`department`/`position`/`leaveApprover`) - xem các điểm gọi ở
   * `create()`/`update()`/`approveUser()` (đều tự fetch lại kèm relations
   * ngay trước khi build snapshot, không dựa vào entity có sẵn trong tay vì
   * có thể chưa load hoặc đã lệch sau khi đổi FK).
   *
   * Không đưa `password`/`hashedRefreshToken` vào đây (đã tách khỏi audit
   * bằng `omitPassword()` ở nơi gọi cho phần trả API, còn snapshot audit này
   * vốn không hề đọc 2 field đó). Cũng không đưa các field nội bộ ít có ý
   * nghĩa đọc khi diff (avatarUrl là object key lưu trữ, lastLoginAt/số dư
   * phép do hệ thống tự tính - không phải field admin sửa qua form Nhân
   * viên) để giữ audit log gọn, đúng tinh thần `buildCustomerAuditSnapshot()`
   * (chỉ log field thật sự có ý nghĩa nghiệp vụ khi xem lại lịch sử).
   */
  private buildUserAuditSnapshot(user: User): Record<string, unknown> {
    return {
      employeeCode: user.employeeCode,
      email: user.email,
      name: user.name,
      phone: user.phone,
      role: user.role,
      isRootAdmin: user.isRootAdmin,
      department: user.department
        ? { id: user.department.id, name: user.department.name }
        : null,
      position: user.position
        ? { id: user.position.id, name: user.position.name }
        : null,
      leaveApprover: user.leaveApprover
        ? { id: user.leaveApprover.id, name: user.leaveApprover.name }
        : null,
      isActive: user.isActive,
      approvalStatus: user.approvalStatus,
    };
  }

  async create(
    createDto: CreateUserDto,
    creatorId: number,
    creatorRole: string,
    scope?: string | null,
    // ⚠️ MỚI (isRootAdmin) - optional để không phá lời gọi cũ (test/nơi
    // khác chưa truyền) - thiếu thì coi như KHÔNG phải Root Admin (an toàn
    // hơn: chặn nhầm còn hơn cấp nhầm quyền Root Admin).
    creatorIsRootAdmin?: boolean,
  ): Promise<User> {
    // 1. Check email exists
    // withDeleted: UNIQUE email tính CẢ tài khoản trong Thùng rác -> bỏ sót thì DB ném ER_DUP_ENTRY (500).
    const existing = await this.usersRepository.findOne({
      where: { email: createDto.email },
      withDeleted: true,
    });

    if (existing) {
      throw new ConflictException(UsersService.takenMessage('Email', existing));
    }

    // FIX BUG THẬT: role phải THẬT SỰ tồn tại trong bảng `roles` - xem
    // validateRoleExists() để biết vì sao (DTO không còn hardcode enum nữa).
    await this.validateRoleExists(createDto.role);

    // ⚠️ MỚI - "Manager Full trừ Admin": Manager/Assistant có `users.manage`
    // (tạo được nhân viên) nhưng KHÔNG được tự gán role='admin' cho ai - nếu
    // không, 1 tài khoản role='admin' mới (dù isRootAdmin=false) vẫn đi qua
    // PermissionsService.hasPermission() bình thường và mặc định thường được
    // seed gần như mọi quyền -> Manager tự tạo ra 1 "Admin" ngang cấp mình
    // không hề quản lý được nữa. CHỈ role='admin' mới được gán role='admin'
    // cho tài khoản khác.
    if (createDto.role === Role.ADMIN && creatorRole !== Role.ADMIN) {
      throw new ForbiddenException('Chỉ Admin mới có quyền gán role Admin cho nhân viên');
    }

    // ⚠️ MỚI (isRootAdmin) - xem JSDoc đầy đủ ở User.isRootAdmin/migration
    // AddIsRootAdminToUsers1781000000000. CHỈ Root Admin hiện tại
    // (role=admin && isRootAdmin=true) mới được tạo thẳng 1 user khác đã là
    // Root Admin ngay từ đầu - Admin thường/role khác cố tình gửi field này
    // đều bị chặn (không âm thầm bỏ qua - báo lỗi rõ để không tưởng nhầm đã
    // thành công). Root Admin chỉ có thể gắn cho role='admin' - gắn cho role
    // khác vô nghĩa vì bypass ở PermissionGuard/RolesService/... đều check
    // `role === Role.ADMIN` TRƯỚC KHI check isRootAdmin.
    if (createDto.isRootAdmin) {
      if (creatorRole !== Role.ADMIN || !creatorIsRootAdmin) {
        throw new ForbiddenException('Chỉ Root Admin mới có quyền cấp Root Admin cho tài khoản khác');
      }
      if (createDto.role !== Role.ADMIN) {
        throw new BadRequestException('Root Admin chỉ áp dụng cho role Admin');
      }
    }

    // ⚠️ Scope-based: thay check Role.MANAGER bằng scope='department'.
    // scope='department' -> Manager tuỳ chỉnh: chỉ tạo user trong phòng ban mình quản lý.
    if (creatorRole !== Role.ADMIN && scope === 'department') {
      if (createDto.departmentId == null) {
        throw new ForbiddenException(
          'Bạn phải chọn phòng ban khi tạo nhân viên mới (chỉ tạo được trong phòng ban mình quản lý)',
        );
      }
      const managedIds = await UsersAccessHelper.getManagedDepartmentIds(
        this.departmentsRepository,
        creatorId,
      );
      if (!managedIds.includes(createDto.departmentId)) {
        throw new ForbiddenException(
          'Bạn chỉ được tạo nhân viên trong phòng ban mình đang quản lý',
        );
      }
    }

    // 2. Hash password
    const bcrypt = require('bcrypt');
    const hashedPassword = await bcrypt.hash(createDto.password, 10);

    // 2b. Mã nhân viên: dùng mã admin nhập tay nếu có (check trùng trước để
    // báo lỗi rõ ràng, thay vì để rơi xuống lỗi UNIQUE thô ở tầng DB); nếu
    // không nhập thì tự sinh AZ+N tăng dần.
    let employeeCode = createDto.employeeCode?.trim();
    if (employeeCode) {
      const existingCode = await this.usersRepository.findOne({
        where: { employeeCode },
        withDeleted: true, // UNIQUE tính cả Thùng rác
      });
      if (existingCode) {
        throw new ConflictException(UsersService.takenMessage(`Mã nhân viên "${employeeCode}"`, existingCode));
      }
    }

    // 3. Create entity - retry sinh mã tự động vài lần nếu đụng race
    // condition hiếm gặp (2 người tạo nhân viên gần như đồng thời, cả 2 cùng
    // tính ra "mã tiếp theo" giống nhau trước khi 1 trong 2 kịp lưu xong).
    // Chỉ retry khi TỰ SINH mã (employeeCode rỗng lúc vào) - mã admin nhập
    // tay trùng đã bị chặn rõ ràng ở bước 2b, không retry silently đổi mã
    // họ chọn.
    const isAutoGenerated = !employeeCode;
    const MAX_RETRY = 3;
    let savedUser: User | undefined;
    let lastError: any;

    for (let attempt = 0; attempt < MAX_RETRY; attempt++) {
      if (isAutoGenerated) {
        employeeCode = await this.generateNextEmployeeCode();
      }

      // P6: `passwordExpiryDays` không phải cột -> tách khỏi entity; cờ/hạn đặt bằng raw SQL (NOW() của DB) sau khi lưu.
      const { passwordExpiryDays: _expiryDays, ...userFields } = createDto;
      const user = this.usersRepository.create({
        ...userFields,
        employeeCode,
        password: hashedPassword,
      });

      try {
        savedUser = await this.usersRepository.save(user);
        break;
      } catch (error: any) {
        lastError = error;
        if (isDuplicateEntryError(error)) {
          // [A1-DUP] Trùng có thể là EMAIL (2 người cùng tạo 1 email gần như đồng thời - cả 2 qua bước check ở
          // đầu hàm) chứ không chỉ mã tự sinh. Trước đây: mã tự sinh -> retry vô ích 3 lần rồi ném lỗi thô (500);
          // mã nhập tay -> ném thẳng lỗi thô (500). Giờ đọc lại DB để báo đúng 409.
          await this.throwIfEmailTaken(createDto.email);
          if (!isAutoGenerated) {
            throw new ConflictException(`Mã nhân viên "${employeeCode}" đã tồn tại`);
          }
          continue; // thử sinh mã kế tiếp rồi lưu lại
        }
        throw error;
      }
    }

    if (!savedUser) {
      throw lastError;
    }

    // P6: mọi tài khoản do người khác tạo -> buộc đổi mật khẩu ở lần đăng nhập đầu (+ hạn tuỳ chọn; null = vô hạn).
    await this.setPasswordPolicy(savedUser.id, { mustChange: true, expiryDays: createDto.passwordExpiryDays ?? null });

    // 4. Không bao giờ echo password hash ra ngoài, kể cả trong audit log
    const safeUser = omitPassword(savedUser as any);

    if (creatorId) {
      // ⚠️ FIX BUG THẬT (xem JSDoc `buildUserAuditSnapshot()`): `savedUser`
      // trả về từ `.save()` KHÔNG có relation `department`/`position` được
      // load (chỉ có cột FK thô) - fetch lại kèm relations CHỈ để dựng audit
      // snapshot đọc được (không đổi `safeUser`/return value của hàm này).
      const userWithRelations = await this.usersRepository.findOne({
        where: { id: savedUser.id },
        relations: ['department', 'position', 'leaveApprover'],
      });
      this.auditService.logActionAsync(
        creatorId,
        'CREATE_USER',
        'user',
        (savedUser as any).id,
        null,
        this.buildUserAuditSnapshot(userWithRelations ?? savedUser),
      );
    }

    this.logger.log(`[Users] New user created: ${savedUser.id}`);

    return safeUser as User;
  }

  async update(
    id: number,
    updateDto: UpdateUserDto,
    callerId: number,
    callerRole: string,
    scope?: string | null,
    // ⚠️ MỚI (isRootAdmin) - xem JSDoc trong create(). Thiếu -> coi như
    // KHÔNG phải Root Admin.
    callerIsRootAdmin?: boolean,
  ): Promise<User> {
    // 1. Tìm user
    // ⚠️ FIX BUG THẬT (xem JSDoc `buildUserAuditSnapshot()`): PHẢI load kèm
    // relations department/position/leaveApprover ngay từ đây để chụp
    // snapshot "before" đọc được tên, không chỉ ID thô.
    const user = await this.usersRepository.findOne({
      where: { id },
      relations: ['department', 'position', 'leaveApprover'],
    });

    if (!user) {
      throw new NotFoundException('Không tìm thấy nhân viên');
    }

    // ⚠️ FIX BUG THẬT (mirror `CustomersService.update()` - xem chú thích
    // đầy đủ ở đó): chụp `before` NGAY ở đây, TRƯỚC bất kỳ mutation nào bên
    // dưới (`Object.assign(user, updateDto)` sẽ tự sửa thẳng `user` trong bộ
    // nhớ) - chụp sau mutation sẽ khiến "cũ" thực chất đã lẫn "mới".
    const before = this.buildUserAuditSnapshot(user);

    // ⚠️ MỚI - CHẶN TUYỆT ĐỐI (mọi role, kể cả Admin/Root Admin) việc tự đổi
    // role của CHÍNH MÌNH qua endpoint này. Lý do đặt riêng, không gộp với
    // check "Manager không được gán role=admin" phía dưới:
    //  1. `canManageUser()` cho phép `targetId === viewerId` ở MỌI role (kể cả
    //     Manager - "Manager luôn tự sửa được chính mình") -> nếu không chặn
    //     ở đây, 1 Manager có thể tự PATCH /users/:id với id CỦA CHÍNH MÌNH để
    //     đổi role bản thân sang bất kỳ role nào khác (kể cả role có quyền cao
    //     hơn hiện tại) mà không ai duyệt - tự leo thang.
    //  2. Áp dụng cho CẢ Admin thường lẫn Root Admin - tự đổi role bản thân
    //     (kể cả đổi sang 1 role admin khác/tuỳ chỉnh) là hành động nhạy cảm,
    //     phải nhờ 1 người QUẢN LÝ KHÁC thực hiện, cùng tinh thần với rào chắn
    //     tự đổi cờ `isRootAdmin` của chính mình ở dưới.
    //  3. Chỉ chặn khi THẬT SỰ đổi role (updateDto.role khác role hiện có) -
    //     request không đụng field role hoặc giữ nguyên role cũ vẫn đi qua
    //     bình thường (vd Admin tự sửa SĐT của mình qua trang Nhân viên).
    if (
      id === callerId &&
      updateDto.role !== undefined &&
      updateDto.role !== user.role
    ) {
      throw new ForbiddenException('Không được tự thay đổi role của chính mình - phải nhờ người khác có thẩm quyền thực hiện');
    }

    // ⚠️ MỚI - CHẶN TUYỆT ĐỐI (mọi role, kể cả Admin/Root Admin) việc tự TẮT
    // "Trạng thái hoạt động" (`isActive`) của CHÍNH MÌNH qua endpoint này -
    // cùng lỗ hổng và cùng lý do với check role tự đổi ở trên
    // (`canManageUser()` luôn cho `targetId === viewerId`). Chỉ chặn chiều
    // TẮT (isActive === false) - tự BẬT lại chính mình (nếu vì lý do nào đó
    // đang bị false) vô hại nên không chặn chiều đó. Nếu 1 tài khoản thật sự
    // cần bị vô hiệu hoá, phải nhờ người QUẢN LÝ KHÁC thực hiện.
    if (id === callerId && updateDto.isActive === false) {
      throw new ForbiddenException('Không được tự vô hiệu hoá (tắt hoạt động) tài khoản của chính mình - phải nhờ người khác có thẩm quyền thực hiện');
    }

    // ⚠️ MỚI (isRootAdmin) - xem JSDoc đầy đủ ở create(). CHỈ Root Admin
    // hiện tại mới được ĐỔI field này (bật hoặc tắt) cho BẤT KỲ user nào
    // (kể cả chính mình - tự tắt Root Admin của mình vẫn phải là Root Admin
    // mới làm được, tránh 1 Admin thường mạo nhận). `updateDto.isRootAdmin`
    // chỉ coi là "có gửi lên" khi khác `undefined` - tránh chặn nhầm các
    // request update khác hoàn toàn không đụng tới field này.
    if (updateDto.isRootAdmin !== undefined && updateDto.isRootAdmin !== user.isRootAdmin) {
      if (callerRole !== Role.ADMIN || !callerIsRootAdmin) {
        throw new ForbiddenException('Chỉ Root Admin mới có quyền thay đổi trạng thái Root Admin của tài khoản khác');
      }
      // ⚠️ MỚI - KHÔNG được tự đổi trạng thái Root Admin của CHÍNH MÌNH qua
      // đường này (kể cả Root Admin đang thao tác) - tránh tình huống tự bật
      // Root Admin cho vô số tài khoản khác rồi tự gỡ mình mà không ai xác
      // nhận lại được, hoặc tự gỡ Root Admin của chính mình trong lúc thao
      // tác nhầm. Muốn đổi trạng thái Root Admin của bản thân, phải nhờ 1
      // Root Admin KHÁC thực hiện việc này giúp.
      if (id === callerId) {
        throw new ForbiddenException('Không thể tự thay đổi trạng thái Root Admin của chính mình - phải nhờ 1 Root Admin khác thực hiện');
      }
      // ⚠️ MỚI - hành động nhạy cảm (thêm/gỡ "lối thoát hiểm" tuyệt đối cho
      // 1 tài khoản) -> bắt buộc Root Admin đang thao tác nhập lại ĐÚNG mật
      // khẩu CỦA CHÍNH HỌ (không phải mật khẩu target) để xác nhận, cùng
      // tinh thần `changeOwnPassword()`/`updateOwnEmail()` ở trên.
      if (!updateDto.currentPassword) {
        throw new BadRequestException('Phải nhập lại mật khẩu hiện tại để xác nhận thay đổi trạng thái Root Admin');
      }
      const caller = await this.usersRepository
        .createQueryBuilder('user')
        .addSelect('user.password')
        .where('user.id = :callerId', { callerId })
        .getOne();
      if (!caller || !caller.password) {
        throw new UnauthorizedException('Không xác thực được tài khoản đang thao tác');
      }
      const isCallerPasswordMatching = await bcrypt.compare(updateDto.currentPassword, caller.password);
      if (!isCallerPasswordMatching) {
        throw new UnauthorizedException('Mật khẩu hiện tại không đúng');
      }
      const targetRoleAfterUpdate = updateDto.role ?? user.role;
      if (updateDto.isRootAdmin && targetRoleAfterUpdate !== Role.ADMIN) {
        throw new BadRequestException('Root Admin chỉ áp dụng cho role Admin');
      }
      // Tắt Root Admin của MỘT trong số các Root Admin hiện có -> phải đảm
      // bảo còn ÍT NHẤT 1 Root Admin khác sau khi lưu, tránh khoá cứng toàn
      // bộ hệ thống (không còn ai còn lối thoát hiểm để tự cấp lại quyền) -
      // đúng tinh thần JSDoc migration AddIsRootAdminToUsers1781000000000.
      if (updateDto.isRootAdmin === false && user.isRootAdmin === true) {
        const remainingRootAdmins = await this.usersRepository.count({
          where: { isRootAdmin: true } as any,
        });
        if (remainingRootAdmins <= 1) {
          throw new ForbiddenException(
            'Không thể gỡ Root Admin cuối cùng của hệ thống - phải chỉ định ít nhất 1 Root Admin khác trước',
          );
        }
      }
    }

    // Đổi role của 1 Root Admin SANG role khác 'admin' (không đụng field
    // isRootAdmin trực tiếp) - coi như tước Root Admin luôn, vì isRootAdmin
    // chỉ có ý nghĩa khi role='admin' (mọi bypass đều check `role ===
    // Role.ADMIN` TRƯỚC). Áp CÙNG rào chắn với việc tắt isRootAdmin ở trên
    // (nhánh này chỉ chạy khi nhánh trên CHƯA xử lý, tức updateDto không hề
    // gửi kèm isRootAdmin).
    if (
      user.isRootAdmin &&
      updateDto.role !== undefined &&
      updateDto.role !== Role.ADMIN &&
      updateDto.isRootAdmin === undefined
    ) {
      if (callerRole !== Role.ADMIN || !callerIsRootAdmin) {
        throw new ForbiddenException('Chỉ Root Admin mới có quyền đổi role của 1 Root Admin sang role khác');
      }
      const remainingRootAdmins = await this.usersRepository.count({
        where: { isRootAdmin: true } as any,
      });
      if (remainingRootAdmins <= 1) {
        throw new ForbiddenException(
          'Không thể đổi role của Root Admin cuối cùng sang role khác - phải chỉ định ít nhất 1 Root Admin khác trước',
        );
      }
      // Tự động tước cờ - tránh dữ liệu tự mâu thuẫn (role khác 'admin'
      // nhưng isRootAdmin vẫn true).
      (updateDto as any).isRootAdmin = false;
    }

    // ⚠️ FIX PERMISSIONS.md mục 2.2: trước đây endpoint khoá cứng
    // @Roles(ADMIN) ở controller nên không cần check gì thêm ở đây - giờ mở
    // cho Assistant/Manager, phải tự gác bằng canManageUser dựa trên phòng
    // ban HIỆN TẠI của user (trước khi bị sửa).
    const allowed = await UsersAccessHelper.canManageUser(
      this.departmentsRepository,
      user.id,
      user.departmentId,
      callerId,
      callerRole,
      scope,
    );
    if (!allowed) {
      throw new ForbiddenException('Bạn không có quyền sửa thông tin nhân viên này');
    }
    // [A1-PRIV] Assistant/Manager (scope all/department) trước đây sửa được tài khoản Admin: hạ role Admin xuống
    // employee, tắt hoạt động (khoá Admin ra ngoài), chuyển phòng ban... - xem assertNotAdminTargetForNonAdmin().
    this.assertNotAdminTargetForNonAdmin(user, callerId, callerRole, 'Chỉ Admin mới có quyền sửa tài khoản Admin');
    // [A1-PRIV] Admin thường không được VÔ HIỆU HOÁ 1 Root Admin (khoá "lối thoát hiểm" của hệ thống) - cùng tinh
    // thần: Admin thường không đổi được cờ/role của Root Admin, không xoá được Root Admin.
    if (
      user.isRootAdmin &&
      id !== callerId &&
      updateDto.isActive === false &&
      user.isActive !== false &&
      (callerRole !== Role.ADMIN || !callerIsRootAdmin)
    ) {
      throw new ForbiddenException('Chỉ Root Admin mới có quyền vô hiệu hoá tài khoản Root Admin');
    }

    // Nếu Manager đổi departmentId sang phòng ban KHÁC, phòng ban mới đó
    // cũng phải nằm trong phạm vi Manager quản lý - tránh Manager "chuyển"
    // 1 nhân viên đang quản lý được sang phòng ban mình không hề quản lý.
    // [A1-SCOPE] OLD: `callerRole === Role.MANAGER && updateDto.departmentId != null && ...` - (1) hardcode role
    // `manager` nên role TUỲ CHỈNH được cấp scope='department' chuyển được nhân viên sang BẤT KỲ phòng ban nào
    // (lệch create()/approveUser() vốn đã dựa vào scope); (2) gửi `departmentId: null` lọt qua `!= null` -> đẩy
    // nhân viên ra khỏi phòng ban (ra khỏi phạm vi của chính mình). Giờ dựa vào scope (mọi scope hẹp hơn 'all',
    // kể cả 'own' tự sửa chính mình), và null cũng bị chặn.
    if (
      callerRole !== Role.ADMIN &&
      scope !== PermissionScope.ALL &&
      updateDto.departmentId !== undefined &&
      updateDto.departmentId !== user.departmentId
    ) {
      const managedIds = await UsersAccessHelper.getManagedDepartmentIds(
        this.departmentsRepository,
        callerId,
      );
      if (updateDto.departmentId == null || !managedIds.includes(updateDto.departmentId)) {
        throw new ForbiddenException(
          'Bạn chỉ được chuyển nhân viên sang phòng ban mình đang quản lý',
        );
      }
    }

    // Mã nhân viên: nếu admin đổi sang mã khác, check trùng trước (báo lỗi
    // rõ ràng thay vì để rơi xuống lỗi UNIQUE thô ở tầng DB).
    if (updateDto.employeeCode && updateDto.employeeCode.trim() !== user.employeeCode) {
      const existingCode = await this.usersRepository.findOne({
        where: { employeeCode: updateDto.employeeCode.trim() },
        withDeleted: true, // UNIQUE tính cả Thùng rác
      });
      if (existingCode && existingCode.id !== user.id) {
        throw new ConflictException(UsersService.takenMessage(`Mã nhân viên "${updateDto.employeeCode}"`, existingCode));
      }
    }

    // FIX BUG THẬT: role phải THẬT SỰ tồn tại trong bảng `roles` (chỉ check
    // khi CÓ đổi role - undefined nghĩa là giữ nguyên, không cần validate lại).
    if (updateDto.role) {
      await this.validateRoleExists(updateDto.role);
    }

    // ⚠️ MỚI - "Manager Full trừ Admin" (đối xứng check ở create()): Manager/
    // Assistant được canManageUser() cho sửa nhân viên trong phạm vi mình,
    // nhưng KHÔNG được NÂNG role của họ lên 'admin'. Chỉ chặn khi ĐANG đổi
    // sang admin (user.role !== ADMIN từ trước) - user vốn đã là admin thì đổi
    // sang role khác lại là nhánh "hạ quyền", không thuộc phạm vi leo thang.
    if (
      updateDto.role === Role.ADMIN &&
      user.role !== Role.ADMIN &&
      callerRole !== Role.ADMIN
    ) {
      throw new ForbiddenException('Chỉ Admin mới có quyền nâng nhân viên lên role Admin');
    }

    // 2. Nếu có password, hash trước. Nếu không, XÓA khỏi DTO để tránh Object.assign chép đè chuỗi rỗng
    if ((updateDto as any).password && (updateDto as any).password.trim() !== '') {
      const bcrypt = require('bcrypt');
      (updateDto as any).password = await bcrypt.hash((updateDto as any).password, 10);
    } else {
      delete (updateDto as any).password;
    }

    // 3. Merge data
    // (Snapshot "before" đã chụp bằng buildUserAuditSnapshot() ở đầu hàm -
    // xem biến `before` phía trên - KHÔNG chụp `{ ...user }` ở đây nữa vì
    // lúc này user đã sắp bị mutate ngay bên dưới.)
    Object.assign(user, updateDto);

    // ⚠️ FIX BUG THẬT (2026-09-16 - không gỡ/đổi được Position, cũng không
    // gỡ được Department/leaveApprover qua endpoint này): đúng lỗi "TypeORM
    // Relation Precedence in Update" đã cảnh báo ở SKILL_NESTJS_BACKEND.md
    // mục 13 - `user` được load kèm `relations: ['department','position',
    // 'leaveApprover']` ở đầu hàm, nên object quan hệ (`user.position`,
    // `user.department`, `user.leaveApprover`) VẪN còn trỏ tới bản ghi CŨ
    // trong bộ nhớ. `Object.assign()` ở trên chỉ cập nhật cột FK thô
    // (`positionId`/`departmentId`/`leaveApproverId`) chứ không đụng tới các
    // object quan hệ này - khi `.save()` chạy, TypeORM ưu tiên object quan hệ
    // đã load thay vì cột FK vừa sửa, nên FK bị ghi ĐÈ NGƯỢC lại giá trị cũ
    // (kể cả khi FE gửi `positionId: null` để gỡ, hoặc gửi 1 id khác để đổi
    // sang Position khác - cả 2 trường hợp đều bị âm thầm bỏ qua).
    // Cách sửa: mỗi khi field ID tương ứng THẬT SỰ có mặt trong payload
    // (khác `undefined` - `undefined` nghĩa là "không đổi", giữ nguyên quan
    // hệ cũ), tự đồng bộ lại object quan hệ khớp đúng giá trị ID mới (hoặc
    // `null` nếu là gỡ) TRƯỚC khi save, không để TypeORM tự suy luận ngược.
    if (updateDto.departmentId !== undefined) {
      user.department = updateDto.departmentId == null ? (null as any) : ({ id: updateDto.departmentId } as Department);
    }
    if (updateDto.positionId !== undefined) {
      user.position = updateDto.positionId == null ? null : ({ id: updateDto.positionId } as any);
    }
    if (updateDto.leaveApproverId !== undefined) {
      user.leaveApprover = updateDto.leaveApproverId == null ? null : ({ id: updateDto.leaveApproverId } as User);
    }

    // 4. CRITICAL: PHẢI CÓ SAVE()
    const savedUser = await this.usersRepository.save(user);
    invalidateAuthUser(savedUser.id); // JwtStrategy cache 10s - role/phòng ban/isActive đổi có hiệu lực ngay

    // 5. Không bao giờ echo password hash ra ngoài, kể cả trong audit log
    const safeUser = omitPassword(savedUser as any);

    if (callerId) {
      // ⚠️ FIX BUG THẬT (xem JSDoc `buildUserAuditSnapshot()`): sau
      // `Object.assign(user, updateDto)`, `user.department`/`user.position`/
      // `user.leaveApprover` vẫn là relation object CŨ trong bộ nhớ (chỉ
      // đúng cột FK thô `departmentId`/`positionId`/`leaveApproverId` được
      // cập nhật) - fetch lại kèm relations SAU khi save để snapshot "sau
      // khi sửa" đọc đúng tên MỚI (mirror `newDepartment` ở
      // `CustomersService.update()`).
      const userAfterSave = await this.usersRepository.findOne({
        where: { id: savedUser.id },
        relations: ['department', 'position', 'leaveApprover'],
      });
      this.auditService.logActionAsync(
        callerId,
        'UPDATE_USER',
        'user',
        (savedUser as any).id,
        before,
        this.buildUserAuditSnapshot(userAfterSave ?? savedUser),
      );
    }

    this.logger.log(`[Users] User ID ${savedUser.id} updated. isActive: ${savedUser.isActive}`);

    return safeUser as User;
  }

  async resetPassword(
    id: number,
    dto: ResetPasswordDto,
    callerId: number,
    callerRole: string,
    scope?: string | null,
    // [A1-PRIV] optional (giống create()/update()): thiếu -> coi như KHÔNG phải Root Admin (chặn nhầm an toàn hơn cấp nhầm).
    callerIsRootAdmin?: boolean,
  ) {
    // [A1-PRIV] Tự đặt lại mật khẩu CHÍNH MÌNH qua đường quản trị = bỏ qua bước nhập mật khẩu hiện tại của
    // `changeOwnPassword()` (ai cầm được access token của người có `users.manage` là đổi được mật khẩu, chiếm hẳn
    // tài khoản). Tự đổi mật khẩu phải qua hồ sơ cá nhân.
    if (id === callerId) {
      throw new ForbiddenException('Không thể tự đặt lại mật khẩu của chính mình - hãy dùng chức năng Đổi mật khẩu trong hồ sơ cá nhân');
    }
    const user = await this.findById(id);
    if (!user) {
      throw new NotFoundException('Không tìm thấy nhân viên');
    }

    // ⚠️ FIX PERMISSIONS.md mục 2.2: endpoint trước đây @Roles(ADMIN) riêng,
    // giờ mở Assistant/Manager - gác lại đúng phạm vi bằng canManageUser.
    const allowed = await UsersAccessHelper.canManageUser(
      this.departmentsRepository,
      user.id,
      user.departmentId,
      callerId,
      callerRole,
      scope,
    );
    if (!allowed) {
      throw new ForbiddenException('Bạn không có quyền đặt lại mật khẩu của nhân viên này');
    }
    // [A1-PRIV] Đặt lại mật khẩu = chiếm được tài khoản (người đặt biết mật khẩu mới). Assistant/Manager không được
    // làm vậy với Admin; Admin thường không được làm vậy với Root Admin (leo thang lên "lối thoát hiểm").
    this.assertNotAdminTargetForNonAdmin(user, callerId, callerRole, 'Chỉ Admin mới có quyền đặt lại mật khẩu của tài khoản Admin');
    if (user.isRootAdmin && (callerRole !== Role.ADMIN || !callerIsRootAdmin)) {
      throw new ForbiddenException('Chỉ Root Admin mới có quyền đặt lại mật khẩu của tài khoản Root Admin');
    }

    const hashedPassword = await bcrypt.hash(dto.newPassword, 10);
    await this.usersRepository.update(id, { password: hashedPassword });
    // P6: Admin/người khác đặt lại -> buộc đổi ở lần đăng nhập kế tiếp (+ hạn tuỳ chọn; null = vô hạn).
    await this.setPasswordPolicy(id, { mustChange: true, expiryDays: dto.passwordExpiryDays ?? null });
    // P5: đặt lại mật khẩu -> thu hồi MỌI phiên của người bị đặt lại (trước đây chỉ changeOwnPassword làm vậy).
    await this.saveRefreshToken(id, null);

    if (callerId) {
      this.auditService.logActionAsync(
        callerId,
        'RESET_PASSWORD',
        'user',
        id,
        null,
        // ⚠️ FIX BUG THẬT (xem chú thích ở `changeOwnPassword()`).
        { targetUser: { id, name: user.name } },
      );
    }

    return { success: true, message: 'Đã đặt lại mật khẩu thành công' };
  }

  // ⚠️ Method getProfile()/updateProfile() (Fanpage/Group thủ công) ĐÃ BỊ
  // XOÁ - xem user.entity.ts + users.controller.ts. Dùng
  // `LinkGroupManagersService.listManagedByMe()` thay thế.

  // ==========================================================================
  // PROFILE TỰ PHỤC VỤ (`PATCH /users/me/*`) - CHÍNH MÌNH SỬA, KHÔNG PHẢI
  // ADMIN SỬA NGƯỜI KHÁC (khác create/update/resetPassword ở trên). 3 hành
  // động độc lập, mỗi hành động gate 1 permission riêng (xem migration
  // `AddUserSoftDeleteAndProfilePermissions`) - đúng nguyên tắc PERMISSIONS.md
  // §1.7: mỗi permission chỉ nên tương ứng 1 hành động rõ nghĩa.
  // ==========================================================================

  /**
   * Tự sửa tên/SĐT của chính mình. Không nhận email/role/departmentId/
   * isActive/employeeCode - các trường quản trị đó vẫn chỉ sửa được qua
   * `update()` (ADMIN/ASSISTANT/MANAGER + `users.manage`).
   */
  async updateOwnProfile(userId: number, dto: UpdateOwnProfileDto): Promise<User> {
    const user = await this.usersRepository.findOne({ where: { id: userId } });
    if (!user) {
      throw new NotFoundException('Không tìm thấy tài khoản');
    }

    const oldData = omitPassword(user as any);
    if (dto.name !== undefined) user.name = dto.name;
    if (dto.phone !== undefined) user.phone = dto.phone;

    const saved = await this.usersRepository.save(user);
    const safeUser = omitPassword(saved as any);

    this.auditService.logActionAsync(userId, 'UPDATE_OWN_PROFILE', 'user', userId, oldData, safeUser);
    this.logger.log(`[Users] User ID ${userId} tự sửa profile của chính mình`);

    return safeUser as User;
  }

  /**
   * Tự đổi Email đăng nhập của chính mình. Yêu cầu nhập lại mật khẩu hiện
   * tại để xác nhận (hành động nhạy cảm - email dùng để đăng nhập). Permission
   * `profile.edit_email` mặc định CHỈ Admin - guard thật sự nằm ở Controller
   * (`@RequirePermission`), ở đây chỉ lo nghiệp vụ (check mật khẩu + trùng
   * email).
   */
  async updateOwnEmail(userId: number, dto: UpdateOwnEmailDto): Promise<User> {
    // password có select:false -> phải addSelect thủ công để so khớp
    const user = await this.usersRepository
      .createQueryBuilder('user')
      .addSelect('user.password')
      .where('user.id = :userId', { userId })
      .getOne();
    if (!user) {
      throw new NotFoundException('Không tìm thấy tài khoản');
    }

    const isPasswordMatching = await bcrypt.compare(dto.currentPassword, user.password as string);
    if (!isPasswordMatching) {
      throw new UnauthorizedException('Mật khẩu hiện tại không đúng');
    }

    if (dto.email !== user.email) {
      const existing = await this.usersRepository.findOne({ where: { email: dto.email }, withDeleted: true });
      if (existing) {
        throw new ConflictException(
          existing.deletedAt ? UsersService.takenMessage('Email', existing) : 'Email đã được sử dụng bởi tài khoản khác',
        );
      }
    }

    const oldEmail = user.email;
    user.email = dto.email;
    let saved: User;
    try {
      saved = await this.usersRepository.save(user);
    } catch (error: any) {
      // [A1-DUP] Người khác vừa lấy đúng email này giữa bước check ở trên và lúc lưu -> 409 thay vì 500.
      if (isDuplicateEntryError(error)) {
        await this.throwIfEmailTaken(dto.email, userId);
        throw new ConflictException('Email đã được sử dụng bởi tài khoản khác');
      }
      throw error;
    }
    const safeUser = omitPassword(saved as any);

    this.auditService.logActionAsync(userId, 'UPDATE_OWN_EMAIL', 'user', userId, { email: oldEmail }, { email: saved.email });
    this.logger.log(`[Users] User ID ${userId} tự đổi email: ${oldEmail} -> ${saved.email}`);

    return safeUser as User;
  }

  // ==========================================================================
  // P6 - BUỘC ĐỔI MẬT KHẨU / HẠN MẬT KHẨU
  // Thời gian dùng NOW() của DB (DATETIME), không so Date trong JS.
  // ==========================================================================

  /** Đặt cờ buộc đổi + hạn (expiryDays null/undefined = vô hạn). Gọi sau khi tạo user / reset mật khẩu. */
  async setPasswordPolicy(userId: number, opts: { mustChange: boolean; expiryDays?: number | null }): Promise<void> {
    const days = opts.expiryDays ?? null;
    await this.usersRepository.query(
      `UPDATE users
          SET must_change_password = ?,
              password_changed_at = NOW(),
              password_expires_at = CASE WHEN ? IS NULL THEN NULL ELSE NOW() + INTERVAL ? DAY END
        WHERE id = ?`,
      [opts.mustChange ? 1 : 0, days, days, userId],
    );
    invalidatePasswordPolicy(userId);
  }

  /**
   * Sau khi người dùng đặt mật khẩu mới: tắt cờ, hạn mới = giữ ĐỘ DÀI hạn cũ (expires - changed) hoặc vô hạn nếu trước đó vô hạn.
   * ⚠️ MySQL đánh giá SET từ trái sang phải: `password_expires_at` PHẢI đứng TRƯỚC `password_changed_at` (cần giá trị cũ).
   */
  private async markPasswordChanged(userId: number): Promise<void> {
    await this.usersRepository.query(
      `UPDATE users
          SET must_change_password = 0,
              password_expires_at = CASE
                WHEN password_expires_at IS NULL OR password_changed_at IS NULL THEN NULL
                ELSE NOW() + INTERVAL GREATEST(1, DATEDIFF(password_expires_at, password_changed_at)) DAY
              END,
              password_changed_at = NOW()
        WHERE id = ?`,
      [userId],
    );
    invalidatePasswordPolicy(userId);
  }

  /** Trạng thái "phải đổi mật khẩu" (cache 15s/instance). User không tồn tại -> không bắt buộc (JwtStrategy đã chặn từ trước). */
  async getPasswordPolicyState(userId: number): Promise<PasswordPolicyState> {
    const cached = getCachedPasswordPolicy(userId);
    if (cached) return cached;
    const rows: Array<{ must: number | string | null; expired: number | string | null }> = await this.usersRepository.query(
      `SELECT must_change_password AS must,
              (password_expires_at IS NOT NULL AND password_expires_at <= NOW()) AS expired
         FROM users WHERE id = ?`,
      [userId],
    );
    const must = Number(rows?.[0]?.must ?? 0) === 1;
    const expired = Number(rows?.[0]?.expired ?? 0) === 1;
    const state: PasswordPolicyState = { required: must || expired, expired: !must && expired };
    setCachedPasswordPolicy(userId, state);
    return state;
  }

  /**
   * `POST /auth/change-password-required`: đổi mật khẩu BẮT BUỘC (form 3 trường). Chỉ dùng khi đang bị buộc/hết hạn.
   * Sau khi đổi: tắt cờ, đặt hạn mới, thu hồi CÁC PHIÊN KHÁC (giữ phiên hiện tại để người dùng vào hệ thống luôn), audit PASSWORD_CHANGED.
   */
  async changePasswordRequired(
    userId: number,
    dto: ChangePasswordRequiredDto,
    currentSid?: string | null,
  ): Promise<{ success: boolean; message: string }> {
    if (dto.newPassword !== dto.confirmNewPassword) {
      throw new BadRequestException('Mật khẩu mới nhập lại không khớp');
    }
    const state = await this.getPasswordPolicyState(userId);
    if (!state.required) {
      throw new BadRequestException('Tài khoản không bị yêu cầu đổi mật khẩu. Hãy dùng chức năng đổi mật khẩu trong hồ sơ cá nhân');
    }

    const user = await this.usersRepository
      .createQueryBuilder('user')
      .addSelect('user.password')
      .where('user.id = :userId', { userId })
      .getOne();
    if (!user) throw new NotFoundException('Không tìm thấy tài khoản');

    const ok = await bcrypt.compare(dto.currentPassword, user.password as string);
    // [AGENT] OLD CODE (giữ để rollback): if (!ok) throw new UnauthorizedException('Mật khẩu được cấp không đúng');
    // [AGENT] NEW CODE: 401 nghĩa là "phiên/token không hợp lệ" -> interceptor FE sẽ refresh token + gửi lại rồi nuốt toast (người dùng thấy form đứng im).
    // Sai mật khẩu được cấp là lỗi nhập liệu -> 400 để FE toast đúng message.
    if (!ok) throw new BadRequestException('Mật khẩu được cấp không đúng');
    if (dto.newPassword === dto.currentPassword) {
      throw new BadRequestException('Mật khẩu mới phải khác mật khẩu được cấp');
    }

    const hashed = await bcrypt.hash(dto.newPassword, 10);
    await this.usersRepository.update(userId, { password: hashed });
    await this.markPasswordChanged(userId);

    // P5: thu hồi các phiên khác. Token cũ (trước P5) không có sid -> không biết đâu là phiên hiện tại -> thu hồi hết (phải đăng nhập lại).
    if (currentSid) await this.revokeRefreshSessions(userId, { exceptSid: currentSid });
    else await this.saveRefreshToken(userId, null);

    this.auditService.logActionAsync(userId, 'PASSWORD_CHANGED', 'user', userId, null, {
      targetUser: { id: userId, name: user.name },
      reason: state.expired ? 'EXPIRED' : 'MUST_CHANGE',
    });
    this.logger.log(`[Users] User ID ${userId} đổi mật khẩu bắt buộc`);

    return { success: true, message: 'Đã đổi mật khẩu thành công' };
  }

  /**
   * Tự đổi mật khẩu của chính mình. Khác `resetPassword()` (Admin đặt lại
   * CHO NGƯỜI KHÁC, không cần mật khẩu cũ) - ở đây bắt buộc `currentPassword`
   * đúng mới cho đổi, và `newPassword`/`confirmNewPassword` phải khớp nhau
   * (validate lại ở tầng Service dù FE đã tự so khớp - không tin riêng FE
   * cho hành động nhạy cảm). Sau khi đổi, thu hồi refresh token hiện tại
   * (giống `AuthService.logout`) - buộc đăng nhập lại ở các thiết bị khác,
   * tránh phiên cũ vẫn dùng được sau khi mật khẩu đã đổi.
   */
  async changeOwnPassword(userId: number, dto: ChangePasswordDto): Promise<{ success: boolean; message: string }> {
    if (dto.newPassword !== dto.confirmNewPassword) {
      throw new BadRequestException('Mật khẩu mới nhập lại không khớp');
    }
    // P6: endpoint này được `@AllowWhenPasswordChangeRequired` nên PHẢI chặn mật khẩu mới trùng mật khẩu hiện tại - nếu không,
    // người bị buộc đổi chỉ cần "đổi" sang đúng mật khẩu được cấp là gỡ được cờ (giống quy tắc ở `changePasswordRequired`).
    // So 2 chuỗi người dùng vừa gửi -> không cần đụng DB, không lộ thông tin gì về mật khẩu thật.
    if (dto.newPassword === dto.currentPassword) {
      throw new BadRequestException('Mật khẩu mới phải khác mật khẩu hiện tại');
    }

    const user = await this.usersRepository
      .createQueryBuilder('user')
      .addSelect('user.password')
      .where('user.id = :userId', { userId })
      .getOne();
    if (!user) {
      throw new NotFoundException('Không tìm thấy tài khoản');
    }

    const isPasswordMatching = await bcrypt.compare(dto.currentPassword, user.password as string);
    if (!isPasswordMatching) {
      throw new UnauthorizedException('Mật khẩu hiện tại không đúng');
    }

    const hashedPassword = await bcrypt.hash(dto.newPassword, 10);
    await this.usersRepository.update(userId, { password: hashedPassword });
    // P6: tự đổi mật khẩu hợp lệ cũng thoả yêu cầu "buộc đổi" (nếu đang bật) + giữ nguyên độ dài hạn cũ.
    await this.markPasswordChanged(userId);
    // Thu hồi refresh token hiện tại - đồng bộ hành vi với AuthService.logout,
    // ép các phiên (thiết bị) khác đăng nhập lại sau khi đổi mật khẩu.
    await this.saveRefreshToken(userId, null);

    this.auditService.logActionAsync(
      userId,
      'CHANGE_OWN_PASSWORD',
      'user',
      userId,
      null,
      // ⚠️ FIX BUG THẬT (đợt rà soát toàn bộ audit log - báo lỗi "targetUserId:
      // Trống -> 7" hiển thị raw ID không nhãn, không tên): thay `targetUserId`
      // (số thô, không nằm trong FIELD_LABELS của FE) bằng object `{id,name}`
      // - FE đã có sẵn nhánh generic hiển thị object có `.name`.
      { targetUser: { id: userId, name: user.name } },
    );
    this.logger.log(`[Users] User ID ${userId} tự đổi mật khẩu`);

    return { success: true, message: 'Đã đổi mật khẩu thành công. Vui lòng đăng nhập lại ở các thiết bị khác.' };
  }

  // ==========================================================================
  // XOÁ TÀI KHOẢN (mềm -> cứng) - mềm/khôi phục: `users.delete`, cứng: `users.hard_delete`, mặc định CHỈ Admin, có thể
  // mở rộng qua `/phan-quyen` (supports_scope=FALSE -> không giới hạn theo
  // phòng ban, ai có quyền này xoá được BẤT KỲ ai, đúng như thiết kế quyền
  // Xoá tuyệt đối ở PERMISSIONS.md mục 1).
  //
  // Chặn cứng KHÔNG cho tự xoá chính mình (soft lẫn hard) - phòng trường hợp
  // Admin cuối cùng tự khoá/tự xoá tài khoản của chính mình gây "mồ côi" hệ
  // thống (không còn ai đăng nhập được để khôi phục). Đây là quyết định sản
  // phẩm chủ động, KHÔNG có trong yêu cầu gốc - cần xác nhận lại với chủ dự
  // án nếu muốn cho phép tự xoá chính mình.
  // ==========================================================================

  /**
   * Xoá mềm - chỉ set `deletedAt`/`deletedById`, dữ liệu vẫn còn nguyên vẹn
   * trong DB (nằm ở "thùng rác" `GET /users/trash`). Tài khoản này ngay lập
   * tức KHÔNG login được nữa (`findByEmail`/`findById` tự loại bỏ record có
   * `deletedAt` - xem comment trong `user.entity.ts`), refresh token hiện có
   * cũng bị thu hồi luôn để chặn phiên đang đăng nhập tiếp tục dùng token cũ.
   */
  async softDeleteUser(targetId: number, callerId: number): Promise<{ success: boolean; message: string }> {
    if (targetId === callerId) {
      throw new ForbiddenException('Không thể tự xoá chính mình');
    }

    const user = await this.usersRepository.findOne({ where: { id: targetId } });
    if (!user) {
      throw new NotFoundException('Không tìm thấy tài khoản');
    }

    // ⚠️ MỚI (isRootAdmin) - KHÔNG AI xoá được tài khoản Root Admin qua
    // đường này, kể cả 1 Root Admin khác (đúng yêu cầu "RootAdmin không xoá
    // được người cùng là RootAdmin" - áp dụng chặt hơn 1 bước: chặn LUÔN ở
    // tầng service, không chỉ chặn Root Admin xoá Root Admin, vì Admin
    // thường có `users.delete` cũng không được phép xoá Root Admin). Muốn
    // xoá 1 Root Admin, phải tự tay 1 Root Admin khác gỡ cờ `isRootAdmin`
    // qua `update()` trước (có rào chắn "còn ít nhất 1 Root Admin" riêng).
    if (user.isRootAdmin) {
      throw new ForbiddenException(
        'Không thể xoá tài khoản Root Admin - phải gỡ trạng thái Root Admin của tài khoản này trước',
      );
    }

    await this.usersRepository.update(targetId, {
      deletedAt: new Date(),
      deletedById: callerId,
    } as any);
    invalidateAuthUser(targetId);
    await this.saveRefreshToken(targetId, null);

    this.auditService.logActionAsync(
      callerId,
      'SOFT_DELETE_USER',
      'user',
      targetId,
      null,
      // ⚠️ FIX BUG THẬT (xem chú thích ở `changeOwnPassword()`): resolve tên
      // thay vì log raw `targetUserId`.
      { targetUser: { id: targetId, name: user.name } },
    );
    this.logger.log(`[Users] User ID ${targetId} đã bị xoá mềm bởi ${callerId}`);

    return { success: true, message: 'Đã chuyển tài khoản vào thùng rác' };
  }

  /** Danh sách tài khoản đang ở "thùng rác" (đã xoá mềm, chưa xoá cứng). */
  async listTrash(): Promise<User[]> {
    return this.usersRepository
      .createQueryBuilder('user')
      .withDeleted()
      .leftJoinAndSelect('user.department', 'department')
      // ⚠️ MỚI - đồng bộ với findOne()/findAll() ở trên, cùng đợt rà soát.
      .leftJoinAndSelect('user.position', 'position')
      .leftJoinAndSelect('user.deletedBy', 'deletedBy')
      .where('user.deletedAt IS NOT NULL')
      .orderBy('user.deletedAt', 'DESC')
      .getMany();
  }

  /** Khôi phục 1 tài khoản đã xoá mềm - chỉ cần clear `deletedAt`/`deletedById`. */
  async restoreUser(targetId: number, callerId: number): Promise<{ success: boolean; message: string }> {
    const user = await this.usersRepository.findOne({
      where: { id: targetId } as any,
      withDeleted: true,
    });
    if (!user || user.deletedAt == null) {
      throw new NotFoundException('Không tìm thấy tài khoản trong thùng rác');
    }

    // Tài khoản bị TỪ CHỐI đăng ký được khôi phục -> quay về chờ duyệt (xoá lý do cũ), tránh kẹt ở rejected mà lại
    // hiện trong danh sách Nhân viên.
    const wasRejected = user.approvalStatus === ApprovalStatus.REJECTED;
    // Trong lúc nằm Thùng rác, mã máy chấm công của người này có thể đã cấp cho nhân viên khác (ZkDeviceService.mapUser
    // cho phép khi người giữ cũ đã xoá mềm). Khôi phục mà giữ nguyên -> 2 người cùng mã, chấm công lẫn -> nhả mã.
    const zkTakenBy = user.zkDeviceUserId
      ? await this.usersRepository.findOne({
          where: { zkDeviceUserId: user.zkDeviceUserId, id: Not(targetId) },
          select: ['id', 'name'],
        })
      : null;
    await this.usersRepository.update(targetId, {
      deletedAt: null,
      deletedById: null,
      ...(wasRejected ? { approvalStatus: ApprovalStatus.PENDING, rejectionReason: null } : {}),
      ...(zkTakenBy ? { zkDeviceUserId: null } : {}),
    } as any);

    this.auditService.logActionAsync(
      callerId,
      'RESTORE_USER',
      'user',
      targetId,
      null,
      // ⚠️ FIX BUG THẬT (xem chú thích ở `changeOwnPassword()`).
      {
        targetUser: { id: targetId, name: user.name },
        ...(zkTakenBy ? { releasedZkDeviceUserId: user.zkDeviceUserId, zkDeviceUserNowBelongsTo: { id: zkTakenBy.id, name: zkTakenBy.name } } : {}),
      },
    );
    this.logger.log(`[Users] User ID ${targetId} đã được khôi phục bởi ${callerId}`);

    return {
      success: true,
      message: zkTakenBy
        ? `Đã khôi phục tài khoản. Mã máy chấm công "${user.zkDeviceUserId}" đã cấp cho "${zkTakenBy.name}" nên đã gỡ khỏi tài khoản này - map lại mã khác nếu cần.`
        : 'Đã khôi phục tài khoản',
    };
  }

  /**
   * XOÁ CỨNG - vĩnh viễn, không hoàn tác. BẮT BUỘC tài khoản đã ở trạng thái
   * xoá mềm trước đó (2 bước tách biệt theo đúng yêu cầu chủ dự án: xoá mềm
   * trước, xoá cứng là bước "confirm" riêng sau).
   *
   * Chạy trong 1 transaction (`DataSource.transaction`), 2 giai đoạn:
   *
   * 1. "Assign"/quan hệ hiện hành (còn ý nghĩa nghiệp vụ "ai đang phụ trách
   *    cái gì") -> AUTO FALLBACK gán lại cho CHÍNH NGƯỜI BẤM XOÁ (`callerId`)
   *    thay vì để mất/vỡ FK - đúng yêu cầu "nếu xoá user bị hỏng thì auto
   *    fallback gán cho user nào xoá user đó": `customers.sales_user_id`,
   *    `customers.marketing_user_id`, `departments.manager_user_id`.
   * 2. Bản ghi "assignment"/quan hệ mang tính LỊCH SỬ giao-nhận data (không
   *    phải trạng thái hiện hành) -> XOÁ HẲN theo (đúng yêu cầu "assign hay
   *    các phần liên quan bị xoá theo"): toàn bộ dòng trong
   *    `customer_assignments` có nhắc tới user này (dù là người gán, người
   *    nhận, người gán trước đó, hay người thu hồi).
   * 3. Cột audit trail thuần tuý (không phải "đang sở hữu" cái gì, chỉ là
   *    "ai từng tạo/sửa bản ghi X") -> reassign sang `callerId` khi cột đó
   *    NOT NULL (bắt buộc phải có giá trị hợp lệ, không thể để trống), hoặc
   *    SET NULL khi cột cho phép NULL và việc gán nhầm cho người xoá sẽ làm
   *    sai lệch lịch sử (vd audit_logs.user_id không NULL được -> đành
   *    reassign; users.approved_by_id NULL được -> set NULL cho đúng nghĩa
   *    "không rõ ai duyệt nữa" thay vì bịa ra chủ mới).
   * 4. Các FK đã tự khai `onDelete: 'SET NULL'`/`'CASCADE'` sẵn ở tầng DB
   *    (`customer.created_by_id`/`updated_by_id`, `deposit.created_by_id`,
   *    `customer_note.updated_by`, `customer_group_membership.updated_by`,
   *    `leave_requests.approver_id`/`requester_id` (SET NULL, có snapshot tên ở trên), `link_group.primary_
   *    manager_id`, `link_group_secondary_manager.*`, `link_group_content_
   *    staff.*`, `users.deleted_by_id` (migration khai SET NULL nhưng DB có thể lệch -> giờ set NULL tường minh ở bước 3b), `utms.primary_manager_id`/`created_by_id` = SET NULL, `utm_secondary_managers.user_id` = CASCADE / `added_by_id` = SET NULL) - KHÔNG cần xử lý tay, DB tự lo khi
   *    chạy lệnh DELETE cuối cùng.
   *
   * ⚠️ Khi thêm cột FK trỏ tới `users.id` mới ở bảng khác trong tương lai,
   * NÊN cập nhật danh sách trong hàm này (xử lý đúng nghĩa nghiệp vụ). Quên
   * thì bước 5 (lưới an toàn `releaseRemainingUserReferences`, đọc
   * information_schema của DB đang chạy) tự gỡ theo quy tắc chung (NULL được:
   * set NULL; NOT NULL: gán người xoá) + ghi cảnh báo trong log; vẫn còn kẹt
   * thì trả 409 rõ ràng (transaction rollback, không xoá dở) thay vì 500.
   */
  async hardDeleteUser(targetId: number, callerId: number): Promise<{ success: boolean; message: string }> {
    if (targetId === callerId) {
      throw new ForbiddenException('Không thể tự xoá chính mình');
    }

    const user = await this.usersRepository.findOne({
      where: { id: targetId } as any,
      withDeleted: true,
      // ⚠️ FIX BUG THẬT (đợt rà soát toàn bộ audit log - cùng lớp bug
      // `positionId`/`departmentId` raw ở `create()`/`update()`): load kèm
      // relations để audit "backup" của tài khoản bị xoá cứng hiển thị được
      // tên phòng ban/vị trí/người duyệt nghỉ phép, không chỉ ID thô.
      relations: ['department', 'position', 'leaveApprover'],
    });
    if (!user) {
      throw new NotFoundException('Không tìm thấy tài khoản');
    }
    if (user.deletedAt == null) {
      throw new BadRequestException('Phải xoá mềm (chuyển vào thùng rác) trước khi xoá cứng');
    }

    // ⚠️ MỚI (isRootAdmin) - xem giải thích đầy đủ ở softDeleteUser(). Về lý
    // thuyết không thể xảy ra (softDeleteUser đã chặn từ trước nên Root
    // Admin không thể lọt vào thùng rác qua luồng bình thường), nhưng vẫn
    // chặn tường minh ở đây - phòng thủ 2 lớp, không tin tưởng ngầm định
    // rằng dữ liệu trong thùng rác luôn "sạch".
    if (user.isRootAdmin) {
      throw new ForbiddenException('Không thể xoá vĩnh viễn tài khoản Root Admin');
    }

    const safeUserSnapshot = omitPassword(user as any);
    // ⚠️ FIX BUG THẬT: xoá cột FK thô TRÙNG LẶP với relation object đã load
    // ở trên (mirror lý do `buildUserAuditSnapshot()`/`buildCustomerAuditSnapshot()`
    // không đưa cả 2 dạng vào cùng lúc) - nếu để nguyên, FE sẽ hiển thị 2
    // dòng trùng nhau cho cùng 1 field (1 dòng đọc được tên, 1 dòng chỉ có
    // ID số thô vô nghĩa).
    delete (safeUserSnapshot as any).departmentId;
    delete (safeUserSnapshot as any).positionId;
    delete (safeUserSnapshot as any).leaveApproverId;

    await this.dataSource.transaction(async (manager) => {
      // 1. "Assign" hiện hành -> fallback gán cho người xoá
      await manager.query('UPDATE customers SET sales_user_id = ? WHERE sales_user_id = ?', [callerId, targetId]);
      await manager.query('UPDATE customers SET marketing_user_id = ? WHERE marketing_user_id = ?', [callerId, targetId]);
      // Cột `departments.manager_user_id` đã DEPRECATED (không còn được đọc
      // bởi bất kỳ logic phân quyền nào, xem department-manager.entity.ts) -
      // vẫn fallback cho dữ liệu lịch sử nhất quán, nhưng nguồn sự thật thật
      // sự giờ là bảng `department_managers` xử lý ngay bên dưới.
      await manager.query('UPDATE departments SET manager_user_id = ? WHERE manager_user_id = ?', [callerId, targetId]);

      // 1b. `department_managers` (nhiều-nhiều) -> fallback gán cho người xoá,
      // NHƯNG PHẢI tránh vi phạm UNIQUE(department_id, user_id): nếu callerId
      // ĐÃ SẴN là manager của đúng phòng ban đó rồi thì chỉ cần xoá dòng cũ
      // của targetId (giữ dòng của callerId), không được UPDATE đè vì sẽ tạo
      // ra 2 dòng trùng (department_id, callerId).
      const targetManagedDeptRows: Array<{ department_id: number }> = await manager.query(
        'SELECT department_id FROM department_managers WHERE user_id = ?',
        [targetId],
      );
      if (targetManagedDeptRows.length > 0) {
        const callerManagedDeptRows: Array<{ department_id: number }> = await manager.query(
          'SELECT department_id FROM department_managers WHERE user_id = ?',
          [callerId],
        );
        const callerManagedDeptIds = new Set(callerManagedDeptRows.map((r) => r.department_id));
        const duplicateDeptIds = targetManagedDeptRows
          .map((r) => r.department_id)
          .filter((id) => callerManagedDeptIds.has(id));

        if (duplicateDeptIds.length > 0) {
          await manager.query(
            `DELETE FROM department_managers WHERE user_id = ? AND department_id IN (${duplicateDeptIds.map(() => '?').join(',')})`,
            [targetId, ...duplicateDeptIds],
          );
        }
        // Phần còn lại (không trùng với callerId) -> update bình thường
        await manager.query('UPDATE department_managers SET user_id = ? WHERE user_id = ?', [callerId, targetId]);
      }

      // 2. Lịch sử giao-nhận data -> xoá hẳn theo
      await manager.query(
        'DELETE FROM customer_assignments WHERE assigned_to_id = ? OR assigned_by_id = ? OR previous_assignee_id = ? OR reclaimed_by_id = ?',
        [targetId, targetId, targetId, targetId],
      );

      // 3a. Audit trail NOT NULL -> reassign cho người xoá (không thể để trống)
      await manager.query('UPDATE customers SET created_by = ? WHERE created_by = ?', [callerId, targetId]);
      await manager.query('UPDATE customers SET created_by_id = ? WHERE created_by_id = ?', [callerId, targetId]);
      await manager.query('UPDATE customers SET updated_by_id = ? WHERE updated_by_id = ?', [callerId, targetId]);
      await manager.query('UPDATE deposits SET created_by = ? WHERE created_by = ?', [callerId, targetId]);
      await manager.query('UPDATE deposits SET created_by_id = ? WHERE created_by_id = ?', [callerId, targetId]);
      await manager.query('UPDATE customer_notes SET created_by = ? WHERE created_by = ?', [callerId, targetId]);
      await manager.query('UPDATE customer_notes SET updated_by = ? WHERE updated_by = ?', [callerId, targetId]);
      await manager.query('UPDATE audit_logs SET user_id = ? WHERE user_id = ?', [callerId, targetId]);

      // 3a'. Công việc định kỳ: GIỮ Task của người bị xoá (hiện tên + Tag "Đã xoá") thay vì chặn xoá bởi FK.
      //  - Chụp TÊN người phụ trách chính vào `primary_assignee_name_snapshot` (FK primary_assignee_id đã bỏ ở migration
      //    DropPrimaryAssigneeFkAddSnapshot, cột giữ id cũ). Gồm cả Task đã xoá mềm (thùng rác).
      //  - `created_by_id` (NOT NULL, FK RESTRICT) và nhật ký `periodic_task_audit_logs.user_id` (NOT NULL) -> reassign cho
      //    người xoá, cùng cách `audit_logs`/`customers.created_by` ở trên.
      await manager.query(
        `UPDATE periodic_tasks t JOIN users u ON u.id = t.primary_assignee_id
            SET t.primary_assignee_name_snapshot = u.name
          WHERE t.primary_assignee_id = ?`,
        [targetId],
      );
      await manager.query('UPDATE periodic_tasks SET created_by_id = ? WHERE created_by_id = ?', [callerId, targetId]);
      await manager.query('UPDATE periodic_task_audit_logs SET user_id = ? WHERE user_id = ?', [callerId, targetId]);

      // 3b. Audit trail NULL được -> set NULL (tránh gán nhầm lịch sử cho người xoá)
      await manager.query('UPDATE users SET approved_by_id = NULL WHERE approved_by_id = ?', [targetId]);
      // ⚠️ FIX BUG THẬT (14/12, tái hiện trên MySQL thật): "ai đã xoá mềm" tài khoản / khách hàng khác. Migration khai FK
      // users.deleted_by_id ON DELETE SET NULL nhưng DB tạo bằng đồng bộ entity là NO ACTION -> User từng xoá mềm người khác
      // KHÔNG xoá cứng được (500, kẹt trong thùng rác). Set NULL tường minh, không phụ thuộc DB tự lo.
      await manager.query('UPDATE users SET deleted_by_id = NULL WHERE deleted_by_id = ?', [targetId]);
      await manager.query('UPDATE customers SET deleted_by_id = NULL WHERE deleted_by_id = ?', [targetId]);
      // Đánh dấu log chấm công của người bị xoá cứng: KHÔNG để "khớp lại" gán sang nhân viên mới được cấp lại cùng mã máy.
      // SAVEPOINT: chưa chạy migration (thiếu cột) thì lùi về như cũ mà không làm hỏng transaction xoá cứng.
      await manager.query('SAVEPOINT attendance_owner');
      try {
        await manager.query(
          'UPDATE attendance_logs SET matched_user_id = NULL, owner_deleted_at = NOW() WHERE matched_user_id = ?',
          [targetId],
        );
      } catch (e: any) {
        if (e?.code !== 'ER_BAD_FIELD_ERROR' && e?.errno !== 1054) throw e;
        await manager.query('ROLLBACK TO SAVEPOINT attendance_owner');
        this.logger.warn('[HardDelete] Chưa có cột attendance_logs.owner_deleted_at - hãy chạy migration.');
        await manager.query('UPDATE attendance_logs SET matched_user_id = NULL WHERE matched_user_id = ?', [targetId]);
      }

      // 4. Xoá hẳn dòng user - các FK còn lại đã có onDelete SET NULL/CASCADE
      // sẵn ở tầng DB (xem JSDoc phía trên), tự động xử lý khi DELETE chạy.
      // Giữ LỊCH SỬ nghỉ phép: chụp lại tên/email/phòng ban người gửi + tên người duyệt
      // vào snapshot TRƯỚC khi xoá - FK requester_id/approver_id = SET NULL nên đơn còn
      // nguyên (migration PreserveLeaveRequestsOfDeletedUsers1786515000000).
      await manager.query(
        `UPDATE leave_requests l
           JOIN users u ON u.id = l.requester_id
           LEFT JOIN departments d ON d.id = u.department_id
            SET l.requester_snapshot_id = u.id,
                l.requester_snapshot_name = u.name,
                l.requester_snapshot_email = u.email,
                l.requester_snapshot_department_id = u.department_id,
                l.requester_snapshot_department_name = d.name
          WHERE l.requester_id = ?`,
        [targetId],
      );
      await manager.query(
        `UPDATE leave_requests l JOIN users u ON u.id = l.approver_id
            SET l.approver_snapshot_name = u.name
          WHERE l.approver_id = ?`,
        [targetId],
      );
      // 5. LƯỚI AN TOÀN: FK tới users còn chặn xoá mà các bước trên chưa xử lý (bảng mới quên cập nhật danh sách, schema lệch
      // migration) -> tự gỡ theo quy tắc chung (NULL được: set NULL; NOT NULL: gán người xoá). Xem user-references.helper.ts.
      const swept = await releaseRemainingUserReferences(manager, targetId, callerId);
      if (swept.length)
        this.logger.warn(`[Users] Xoá cứng user ${targetId}: tự gỡ tham chiếu chưa có xử lý riêng ở ${swept.join(', ')} - nên bổ sung vào hardDeleteUser()`);
      await manager.query('DELETE FROM users WHERE id = ?', [targetId]);
    }).catch((e) => {
      // Vẫn còn bảng giữ tham chiếu (hiếm) -> báo rõ thay vì 500 "Internal server error"; transaction đã rollback, không xoá dở.
      const table = referencedTableOf(e);
      if (table) throw new ConflictException(`Không xoá vĩnh viễn được: dữ liệu ở bảng "${table}" vẫn tham chiếu tới tài khoản này. Tài khoản vẫn nằm trong thùng rác.`);
      throw e;
    });

    // [9D] Các lệnh `manager.query()` ở trên ghi `department_managers` bằng SQL THÔ nên `RefDataChangeSubscriber` KHÔNG thấy
    // -> bump tay SAU KHI commit (nếu không, `managers` của phòng ban cũ trên máy khác tới 2 giờ). Không bao giờ throw.
    this.permissionsVersionService.bumpRef(['departments']);

    this.auditService.logActionAsync(callerId, 'HARD_DELETE_USER', 'user', targetId, safeUserSnapshot, null);
    this.logger.log(`[Users] User ID ${targetId} đã bị xoá CỨNG (vĩnh viễn) bởi ${callerId}`);

    return { success: true, message: 'Đã xoá vĩnh viễn tài khoản' };
  }

  /**
   * Tạo user từ luồng TỰ ĐĂNG KÝ (AuthService.register) - KHÁC với create()
   * ở trên (dùng cho Admin tự thêm nhân viên, mặc định approved luôn).
   * Ở đây role LUÔN là EMPLOYEE, approvalStatus LUÔN là PENDING - hardcode
   * cứng, không nhận role/approvalStatus từ tham số, để không có đường nào
   * (kể cả lỗi lập trình sau này gọi nhầm) vô tình tạo tài khoản đã duyệt
   * sẵn hoặc có quyền cao hơn EMPLOYEE qua đường tự đăng ký công khai.
   */
  async createPendingRegistration(data: {
    name: string;
    email: string;
    password: string; // đã hash sẵn từ AuthService
    phone?: string;
    departmentId?: number;
    positionId?: number;
  }): Promise<User> {
    // ⚠️ KIỂM TRA TÍNH THỐNG NHẤT DỮ LIỆU: đây là endpoint CÔNG KHAI, ai
    // cũng gọi được (không cần token) - nếu không validate, 1 người bất kỳ
    // có thể gửi `departmentId` bịa (vd 999999) và:
    //  1) Nếu cột department_id có ràng buộc FK (đúng như user.entity.ts đang
    //     khai báo @ManyToOne + @JoinColumn) -> insert sẽ ném lỗi FK thô ở
    //     tầng DB (QueryFailedError), trả về 500 khó hiểu thay vì 400 rõ ràng.
    //  2) Nếu lỡ gửi ID của 1 phòng ban đã bị vô hiệu hoá (isActive=false,
    //     không hiện trong danh sách công khai GET /departments/public) thì
    //     vẫn có thể "lách" gán vào phòng ban đó dù nó không được phép chọn.
    // Nên phải xác nhận phòng ban vừa TỒN TẠI vừa ĐANG ACTIVE trước khi lưu,
    // khớp đúng với danh sách mà form đăng ký công khai đang hiển thị.
    if (data.departmentId != null) {
      const department = await this.departmentsService.findOne(data.departmentId);
      if (!department.isActive) {
        throw new BadRequestException('Phòng ban này hiện không khả dụng để đăng ký');
      }
    }

    // Cùng lý do như departmentId ở trên - Position không có cột isActive
    // (xem position.entity.ts) nên chỉ cần xác nhận TỒN TẠI; findOne() đã tự
    // ném NotFoundException (404) nếu ID bịa, không cần check thêm.
    if (data.positionId != null) {
      await this.positionsService.findOne(data.positionId);
    }

    // Mã nhân viên: đăng ký công khai luôn TỰ SINH (không cho tự đặt tay -
    // tránh spam trùng/đặt mã tuỳ tiện qua form công khai). Retry vài lần
    // nếu đụng race condition hiếm gặp (2 người đăng ký gần như đồng thời).
    const MAX_RETRY = 3;
    let savedUser: User | undefined;
    let lastError: any;

    for (let attempt = 0; attempt < MAX_RETRY; attempt++) {
      const employeeCode = await this.generateNextEmployeeCode();

      const user = this.usersRepository.create({
        name: data.name,
        email: data.email,
        password: data.password,
        phone: data.phone ?? null,
        departmentId: data.departmentId ?? undefined,
        positionId: data.positionId ?? undefined,
        employeeCode,
        role: Role.EMPLOYEE,
        approvalStatus: ApprovalStatus.PENDING,
        isActive: true,
      });

      try {
        savedUser = await this.usersRepository.save(user);
        break;
      } catch (error: any) {
        lastError = error;
        if (isDuplicateEntryError(error)) {
          // [AGENT] Trùng EMAIL (race 2 request cùng lúc) -> 409 rõ ràng, KHÔNG retry
          // [A1-DUP] OLD: `String(error.message).includes('email')` - chỉ đúng khi tên khoá UNIQUE chứa chữ "email".
          // DB tạo bằng đồng bộ entity đặt tên khoá dạng `UQ_<hash>`/`IDX_<hash>` -> nhận nhầm là trùng mã NV,
          // retry 3 lần rồi ném lỗi thô (500). Giờ hỏi lại DB email đã có người giữ chưa.
          const emailOwner = await this.usersRepository.findOne({ where: { email: data.email }, withDeleted: true });
          if (emailOwner) {
            throw new ConflictException('Email đã được đăng ký');
          }
          continue; // trùng mã nhân viên -> sinh lại mã rồi thử tiếp
        }
        throw error;
      }
    }

    if (!savedUser) {
      throw lastError;
    }
    return savedUser;
  }

  /**
   * Danh sách tài khoản đang chờ duyệt - dùng cho màn "Nhân viên" (badge số
   * lượng chờ duyệt + tab riêng). Không phân trang vì số lượng chờ duyệt tại
   * 1 thời điểm thường nhỏ, nếu sau này lớn dần có thể thêm phân trang.
   *
   * FIX PERMISSIONS.md mục 2.8: Admin/Assistant thấy TẤT CẢ (không đổi).
   * Manager CHỈ thấy tài khoản đăng ký vào ĐÚNG phòng ban mình đang quản lý
   * (`department.manager_user_id = viewerId`) - loại khỏi danh sách nếu
   * không khớp, không phải báo lỗi (đây là danh sách, không phải hành động
   * trên 1 bản ghi cụ thể).
   */
  /**
   * [PERF - badge sidebar] Đếm số tài khoản chờ duyệt - CÙNG phạm vi với
   * `findPendingApprovals()` nhưng chỉ `COUNT`, không tải entity User + join
   * department/position rồi `.length` ở client như trước (chạy mỗi lần poll).
   */
  async countPendingApprovals(viewerId: number, viewerRole: string, scope?: string | null): Promise<number> {
    const where: any = { approvalStatus: ApprovalStatus.PENDING };

    if (viewerRole !== Role.ADMIN && scope === 'department') {
      const managedIds = await UsersAccessHelper.getManagedDepartmentIds(
        this.departmentsRepository,
        viewerId,
      );
      if (managedIds.length === 0) return 0;
      where.departmentId = In(managedIds);
    }

    return this.usersRepository.count({ where });
  }

  async findPendingApprovals(viewerId: number, viewerRole: string, scope?: string | null): Promise<User[]> {
    const where: any = { approvalStatus: ApprovalStatus.PENDING };

    if (viewerRole !== Role.ADMIN && scope === 'department') {
      const managedIds = await UsersAccessHelper.getManagedDepartmentIds(
        this.departmentsRepository,
        viewerId,
      );
      if (managedIds.length === 0) {
        return []; // Manager chưa quản lý phòng ban nào -> không có gì để duyệt
      }
      where.departmentId = In(managedIds);
    }

    return this.usersRepository.find({
      where,
      // ⚠️ MỚI - đồng bộ với các query khác ở trên: người duyệt (Admin/
      // Assistant/Manager) cần thấy Vị trí mà người tự đăng ký đã chọn
      // (xem RegisterDto.positionId) để duyệt đúng, không chỉ thấy phòng ban.
      relations: ['department', 'position'],
      order: { createdAt: 'ASC' },
    });
  }

  /**
   * Duyệt 1 tài khoản tự đăng ký. Admin/Assistant duyệt được mọi phòng ban
   * (không đổi). FIX PERMISSIONS.md mục 2.8: Manager CHỈ duyệt được nếu
   * phòng ban NGƯỜI ĐĂNG KÝ đã chọn (departmentId hiện tại của user, TRƯỚC
   * khi áp overrides) trùng đúng phòng ban mình đang quản lý - nếu không
   * khớp, trả 403 (khác findPendingApprovals chỉ ẩn khỏi danh sách, ở đây
   * là hành động trực tiếp trên 1 bản ghi cụ thể nên phải chặn cứng).
   * Nếu Manager có đổi departmentId lúc duyệt (overrides.departmentId),
   * phòng ban MỚI đó cũng phải nằm trong phạm vi Manager quản lý.
   */
  /**
   * [A1-RACE] Ghi kết quả duyệt/từ chối CHỈ KHI tài khoản vẫn đang chờ duyệt (điều kiện nằm trong chính câu UPDATE
   * nên 2 request song song không thể cùng thắng). `affected = 0` -> đã có người xử lý trước -> 409.
   */
  private async claimPendingRegistration(id: number, patch: Partial<User>): Promise<void> {
    const result = await this.usersRepository.update({ id, approvalStatus: ApprovalStatus.PENDING }, patch);
    if (!result?.affected) {
      throw new ConflictException('Tài khoản này vừa được người khác duyệt/từ chối - vui lòng tải lại danh sách chờ duyệt');
    }
  }

  async approveUser(
    id: number,
    approverId: number,
    approverRole: string,
    scope?: string | null,
    overrides?: { role?: string; departmentId?: number; positionId?: number | null },
  ): Promise<User> {
    const user = await this.usersRepository.findOne({ where: { id } });
    if (!user) {
      throw new NotFoundException('Không tìm thấy tài khoản');
    }
    if (user.approvalStatus !== ApprovalStatus.PENDING) {
      throw new BadRequestException('Tài khoản này không ở trạng thái chờ duyệt');
    }

    // Scope-based: thay check Role.MANAGER bằng scope='department'
    if (approverRole !== Role.ADMIN && scope === 'department') {
      const managedIds = await UsersAccessHelper.getManagedDepartmentIds(
        this.departmentsRepository,
        approverId,
      );
      if (user.departmentId == null || !managedIds.includes(user.departmentId)) {
        throw new ForbiddenException(
          'Bạn chỉ được duyệt tài khoản đăng ký vào phòng ban mình đang quản lý',
        );
      }
      if (overrides?.departmentId != null && !managedIds.includes(overrides.departmentId)) {
        throw new ForbiddenException(
          'Bạn chỉ được chuyển tài khoản này sang phòng ban mình đang quản lý',
        );
      }
    }

    // FIX BUG THẬT: role phải THẬT SỰ tồn tại trong bảng `roles` (chỉ check
    // khi Admin/Assistant/Manager có ĐỔI role lúc duyệt).
    if (overrides?.role) {
      await this.validateRoleExists(overrides.role);
    }

    // ⚠️ MỚI - "Manager Full trừ Admin" (đối xứng create()/update()): duyệt
    // đăng ký cũng là 1 đường tạo/gán role gián tiếp - Manager/Assistant
    // không được duyệt kèm gán role='admin'.
    if (overrides?.role === Role.ADMIN && approverRole !== Role.ADMIN) {
      throw new ForbiddenException('Chỉ Admin mới có quyền duyệt tài khoản với role Admin');
    }

    // ⚠️ MỚI - đối xứng validate role ở trên. Người duyệt có thể gán/đổi Vị
    // trí ngay lúc duyệt (thay vì phải vào "/users" sửa lại lần 2) - xác
    // nhận Vị trí THẬT SỰ tồn tại, đúng pattern `UsersService.create()`.
    if (overrides?.positionId != null) {
      await this.positionsService.findOne(overrides.positionId);
    }

    // [A1-RACE] OLD: gán vào entity rồi `save(user)` - 2 request cùng lúc (bấm "Duyệt" 2 lần, hoặc 1 người Duyệt +
    // 1 người Từ chối) đều đã qua check PENDING ở trên nên CẢ HAI cùng ghi thành công + cùng ghi audit; kết quả cuối
    // tuỳ request nào ghi sau (vd vừa bị Từ chối + xoá mềm lại bị Duyệt đè, hoặc ngược lại). Giờ "giành" bản ghi
    // bằng 1 UPDATE có điều kiện `approval_status = 'pending'` (nguyên tử ở DB) - chỉ 1 request thắng, request
    // còn lại nhận 409.
    const patch: Partial<User> = {
      approvalStatus: ApprovalStatus.APPROVED,
      approvedById: approverId,
      approvedAt: new Date(),
      rejectionReason: null,
    };
    if (overrides?.role) patch.role = overrides.role;
    if (overrides?.departmentId !== undefined) patch.departmentId = overrides.departmentId;
    if (overrides?.positionId !== undefined) patch.positionId = overrides.positionId;

    await this.claimPendingRegistration(id, patch);
    const saved = Object.assign(user, patch);
    invalidateAuthUser(saved.id);

    // ⚠️ FIX BUG THẬT (xem JSDoc `buildUserAuditSnapshot()` - đúng bug người
    // dùng báo cáo: "positionId: Trống -> 3"): trước đây log thẳng
    // `{ role, departmentId, positionId }` raw - `departmentId`/`positionId`
    // là ID số thô, không có tên. Fetch lại kèm relations để dựng snapshot
    // đọc được, đồng nhất với `create()`/`update()`.
    const userWithRelations = await this.usersRepository.findOne({
      where: { id: saved.id },
      relations: ['department', 'position', 'leaveApprover'],
    });
    this.auditService.logActionAsync(
      approverId,
      'APPROVE_USER',
      'user',
      id,
      null,
      this.buildUserAuditSnapshot(userWithRelations ?? saved),
    );
    this.logger.log(`[Users] User ID ${id} approved by ${approverId}`);

    return omitPassword(saved as any) as User;
  }

  /**
   * Từ chối 1 tài khoản tự đăng ký: chuyển approvalStatus sang REJECTED (kèm lý do) VÀ xoá mềm luôn
   * (`deletedAt`/`deletedById`) -> hiện ở Thùng rác, không còn trong danh sách Nhân viên, không đăng nhập được.
   * Khôi phục từ Thùng rác một tài khoản rejected sẽ đưa về PENDING để duyệt lại (xem `restoreUser()`).
   *
   * FIX PERMISSIONS.md mục 2.8: cùng rule với approveUser() - Manager chỉ
   * từ chối được tài khoản đăng ký vào đúng phòng ban mình quản lý.
   */
  async rejectUser(
    id: number,
    approverId: number,
    approverRole: string,
    scope?: string | null,
    reason?: string,
  ): Promise<User> {
    const user = await this.usersRepository.findOne({ where: { id } });
    if (!user) {
      throw new NotFoundException('Không tìm thấy tài khoản');
    }
    if (user.approvalStatus !== ApprovalStatus.PENDING) {
      throw new BadRequestException('Tài khoản này không ở trạng thái chờ duyệt');
    }

    // Scope-based: thay check Role.MANAGER bằng scope='department'
    if (approverRole !== Role.ADMIN && scope === 'department') {
      const managedIds = await UsersAccessHelper.getManagedDepartmentIds(
        this.departmentsRepository,
        approverId,
      );
      if (user.departmentId == null || !managedIds.includes(user.departmentId)) {
        throw new ForbiddenException(
          'Bạn chỉ được từ chối tài khoản đăng ký vào phòng ban mình đang quản lý',
        );
      }
    }

    // Từ chối = XOÁ MỀM luôn: tài khoản biến khỏi danh sách Nhân viên, nằm ở Thùng rác (GET /users/trash) với
    // approvalStatus=rejected + lý do. `login()` đọc 2 trường này để báo "đã bị từ chối" kèm lý do.
    // [A1-RACE] Cùng cơ chế approveUser(): UPDATE có điều kiện `approval_status = 'pending'`, request thua -> 409.
    const now = new Date();
    const patch: Partial<User> = {
      approvalStatus: ApprovalStatus.REJECTED,
      approvedById: approverId,
      approvedAt: now,
      rejectionReason: reason?.trim() || null,
      deletedAt: now,
      deletedById: approverId,
    };

    await this.claimPendingRegistration(id, patch);
    const saved = Object.assign(user, patch);
    invalidateAuthUser(saved.id);
    // Chặn phiên/refresh token đang có (tài khoản chưa duyệt thường chưa có, thu hồi cho chắc - mirror softDeleteUser).
    await this.saveRefreshToken(id, null);

    this.auditService.logActionAsync(
      approverId,
      'REJECT_USER',
      'user',
      id,
      null,
      { reason: saved.rejectionReason },
    );
    this.logger.log(`[Users] User ID ${id} rejected by ${approverId}`);

    return omitPassword(saved as any) as User;
  }
}

/** Số dòng bị ảnh hưởng của 1 câu UPDATE chạy qua `repository.query()` (mysql2 trả ResultSetHeader; TypeORM đôi khi bọc [rows, affected]). */
function affectedRowsOf(result: unknown): number {
  if (result && typeof result === 'object') {
    const r = result as { affectedRows?: unknown };
    if (typeof r.affectedRows === 'number') return r.affectedRows;
    if (Array.isArray(result)) {
      if (typeof result[1] === 'number') return result[1];
      const first = result[0] as { affectedRows?: unknown } | undefined;
      if (first && typeof first.affectedRows === 'number') return first.affectedRows;
    }
  }
  return 0;
}
