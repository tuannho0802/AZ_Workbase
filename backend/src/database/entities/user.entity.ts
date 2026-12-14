import {
  Entity,
  Column,
  PrimaryGeneratedColumn,
  CreateDateColumn,
  UpdateDateColumn,
  DeleteDateColumn,
  ManyToOne,
  JoinColumn,
} from 'typeorm';
import { BooleanTransformer } from '../transformers/boolean.transformer';
import { DecimalTransformer } from '../transformers/decimal.transformer';

import { Role } from '../../common/enums/role.enum';
import { ApprovalStatus } from '../../common/enums/approval-status.enum';
import { Department } from './department.entity';
import { Position } from './position.entity';

@Entity('users')
export class User {
  @PrimaryGeneratedColumn()
  id: number;

  // "Mã nhân viên" hiển thị (vd AZ001, AZ002...) - tự sinh tăng dần nếu
  // không đặt tay (xem UsersService.generateNextEmployeeCode()), nhưng vẫn
  // cho phép admin sửa tay thành mã tuỳ ý khác (không ép đúng format AZ+số).
  @Column({ name: 'employee_code', type: 'varchar', length: 20, unique: true })
  employeeCode: string;

  @Column({ unique: true })
  email: string;

  // ⚠️ select: false: không bao giờ trả password (kể cả hash) trong các query
  // mặc định / relations join (vd: customer.createdBy, customer.salesUser...).
  // Trước đây thiếu dòng này khiến password hash bị lộ ra API mỗi lần load
  // danh sách khách hàng. Nơi nào cần đọc password (chỉ có login) phải chủ
  // động .addSelect('user.password') qua query builder - xem UsersService.findByEmail().
  @Column({ select: false })
  password?: string;

  @Column()
  name: string;

  @Column({
    type: 'varchar',
    length: 20,
    nullable: true,
  })
  phone: string | null;

  // ⚠️ Cột `profile` (JSON thủ công lưu URL Fanpage/Group) ĐÃ BỊ XOÁ - xem
  // migration 1778100000000-DropUserProfileColumn.ts. Thay thế bằng dữ liệu
  // TÍNH TOÁN ĐỘNG từ `LinkGroup.primaryManagerId` (Quản lý chính) +
  // `LinkGroupSecondaryManager` (Quản lý phụ) - không cần cột riêng trên
  // User nữa, tránh trùng lặp dữ liệu. Xem
  // `LinkGroupManagersService.listManagedByMe()` để lấy danh sách nhóm 1
  // user đang quản lý (chính hoặc phụ).

  @Column({
    name: 'zk_device_user_id',
    type: 'varchar',
    length: 50,
    nullable: true,
    comment:
      'Mã "User ID" trên máy chấm công (khác uid nội bộ của máy) - dùng để map log chấm công về đúng nhân viên',
  })
  zkDeviceUserId: string | null;

  // ⚠️ FIX: đổi từ `type: 'enum', enum: Role` sang varchar sau khi migration
  // AddCustomRbacSystem đổi cột DB thật từ ENUM cứng -> VARCHAR(50) + FK tới
  // bảng `roles.code` (cho phép Admin tự tạo role mới ngoài 4 giá trị cũ mà
  // không cần ALTER TABLE). Giữ khai báo entity khớp đúng schema DB thật -
  // khai báo `enum: Role` cũ giờ sai lệch với DB (schema drift), dù chạy
  // được (mysql2 không strict-validate enum ở tầng client) nhưng dễ gây
  // hiểu nhầm/lỗi khi có công cụ đối chiếu entity-vs-DB sau này.
  @Column({
    type: 'varchar',
    length: 50,
    default: Role.EMPLOYEE,
  })
  role: string;

  // ⚠️ Migration AddIsRootAdminToUsers1781000000000 - lối thoát hiểm tuyệt
  // đối (bypass PermissionGuard/RolesService.getMyPermissions()/
  // LinkGroupManagersService/UiVisibilityService) TRƯỚC ĐÂY áp dụng cho MỌI
  // user `role='admin'`. Giờ CHỈ áp dụng khi cột này = true (có thể có
  // NHIỀU root admin). User `role='admin'` nhưng `isRootAdmin=false` đi qua
  // ĐÚNG luồng kiểm tra `role_permissions`/`ui_visibility_rules` như role
  // khác - có thể bị Root Admin khác thu hồi quyền/ẩn field bình thường.
  // Chỉ Root Admin hiện tại mới được sửa cột này cho user khác (xem
  // UsersService.create()/update()) - và Root Admin KHÔNG được xoá 1 Root
  // Admin khác (xem UsersService.remove()).
  @Column({
    name: 'is_root_admin',
    default: false,
    transformer: new BooleanTransformer(),
  })
  isRootAdmin: boolean;

  // P6 - buộc đổi mật khẩu / hạn mật khẩu (migration 1786340000000). Logic hạn dùng NOW() của DB (raw SQL ở UsersService),
  // KHÔNG so sánh Date trong JS nên 2 cột DATETIME để select:false.
  @Column({
    name: 'must_change_password',
    type: 'tinyint',
    default: 0,
    transformer: new BooleanTransformer(),
  })
  mustChangePassword: boolean;

  @Column({ name: 'password_changed_at', type: 'datetime', nullable: true, select: false })
  passwordChangedAt: Date | null;

  @Column({ name: 'password_expires_at', type: 'datetime', nullable: true, select: false })
  passwordExpiresAt: Date | null;

  // ⚠️ Lưu OBJECT KEY trên Backblaze B2 (bucket az-imgs-avatars-workbase,
  // Private), KHÔNG PHẢI URL trực tiếp - bucket Private nên không có URL
  // tĩnh dùng được. Phải qua UsersService.signAvatarUrl() để đổi thành
  // Presigned GET URL (TTL 1h) trước khi trả cho FE - xem checklist đầy đủ
  // các endpoint cần gọi hàm này trong users.controller.ts.
  @Column({ name: 'avatar_url', type: 'varchar', length: 255, nullable: true })
  avatarUrl: string | null;

  @Column({ name: 'department_id', nullable: true })
  departmentId: number;

  @ManyToOne(() => Department)
  @JoinColumn({ name: 'department_id' })
  department: Department;

  // ⚠️ MỚI (migration AddLeaveApproverOverrideToUsers1781700000000) - ngoại
  // lệ duyệt nghỉ phép, TÁCH BIỆT HOÀN TOÀN khỏi department_id/department ở
  // trên. NULL (mặc định) = không có ngoại lệ, `LeaveRequestsService` chỉ
  // xét department như trước giờ. Khi có giá trị, user (thường có role
  // Manager) trỏ tới bởi id này LUÔN được duyệt/xem đơn nghỉ phép của CHÍNH
  // user đang khai báo field này - BẤT KỂ department_id có khớp hay không.
  // Dùng cho case 1 Assistant/Employee về tổ chức phải báo cáo 1 Manager cụ
  // thể không phải manager_user_id của phòng ban họ đang đứng tên. KHÔNG
  // dùng field này cho bất kỳ mục đích nào khác ngoài module Nghỉ phép (xem
  // JSDoc đầy đủ ở migration).
  @Column({ name: 'leave_approver_id', nullable: true })
  leaveApproverId: number | null;

  @ManyToOne(() => User, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'leave_approver_id' })
  leaveApprover: User | null;

  // ⚠️ MỚI (Position/Vị trí) - tuỳ chọn (nullable), KHÔNG bắt buộc. Dùng làm
  // tầng override phân quyền chi tiết hơn Role - xem giải thích đầy đủ ở
  // `position.entity.ts` và PLAN_POSITION_FIELD_VISIBILITY_ASSIGNMENT_GROUPS.md
  // mục 2.6/3.2. Rất nhiều user hiện tại sẽ có giá trị NULL ngay sau migration
  // - toàn bộ hệ thống PHẢI hoạt động bình thường với NULL (coi như không có
  // override Position nào, fallback về Department/Global).
  @Column({ name: 'position_id', nullable: true })
  positionId: number | null;

  @ManyToOne(() => Position, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'position_id' })
  position: Position | null;

  @Column({
    name: 'is_active',
    default: true,
    transformer: new BooleanTransformer(),
  })
  isActive: boolean;

  /**
   * Trạng thái duyệt tài khoản - chỉ có ý nghĩa với tài khoản tạo qua
   * POST /auth/register (tự đăng ký công khai). Tài khoản Admin tạo qua
   * "Thêm nhân viên" mặc định 'approved' luôn (xem UsersService.create),
   * không cần qua bước chờ.
   */
  @Column({
    name: 'approval_status',
    type: 'enum',
    enum: ApprovalStatus,
    default: ApprovalStatus.APPROVED,
  })
  approvalStatus: ApprovalStatus;

  @Column({ name: 'approved_by_id', nullable: true })
  approvedById: number | null;

  @ManyToOne(() => User, { nullable: true })
  @JoinColumn({ name: 'approved_by_id' })
  approvedBy: User | null;

  @Column({ name: 'approved_at', type: 'timestamp', nullable: true })
  approvedAt: Date | null;

  @Column({ name: 'rejection_reason', type: 'varchar', length: 255, nullable: true })
  rejectionReason: string | null;

  @Column({ name: 'last_login_at', type: 'timestamp', nullable: true })
  lastLoginAt: Date;

  // Khoá đăng nhập tạm thời (migration AddLoginLockoutToUsers1786200000000). `select: false` để không lọt ra
  // response API; chỉ đọc/ghi qua UsersService.getLoginLockRemainingSeconds()/recordFailedLogin()/clearLoginFailures()
  // (SQL thô, dùng đồng hồ DB).
  @Column({ name: 'failed_login_attempts', type: 'int', default: 0, select: false })
  failedLoginAttempts: number;

  @Column({ name: 'locked_until', type: 'datetime', nullable: true, select: false })
  lockedUntil: Date | null;

  // IP của lần đăng nhập thành công gần nhất (migration AddLoginIpSecurity1786320000000). `select: false` như cột
  // khoá ở trên; ghi/đọc qua SQL thô trong UsersService (updateLastLogin / getLastLoginIpMap).
  @Column({ name: 'last_login_ip', type: 'varchar', length: 45, nullable: true, select: false })
  lastLoginIp: string | null;

  @Column({
    name: 'hashed_refresh_token',
    type: 'text',
    nullable: true,
    select: false,
  })
  hashedRefreshToken: string | null;

  @Column({
    name: 'annual_leave_balance',
    type: 'decimal',
    precision: 4,
    scale: 1,
    default: 12.0,
    comment: 'Số ngày phép năm còn lại',
    // ⚠️ BẮT BUỘC có transformer này - xem giải thích chi tiết ở
    // decimal-column.transformer.ts. Thiếu nó, giá trị đọc từ DB là STRING
    // ("12.0") dù type khai TS là number - đã từng gây lỗi 400 khi export
    // Excel ("annualLeaveBalance must be a number").
    transformer: new DecimalTransformer(),
  })
  annualLeaveBalance: number;

  @Column({
    name: 'annual_leave_total',
    type: 'decimal',
    precision: 4,
    scale: 1,
    default: 12.0,
    comment: 'Tổng ngày phép năm ban đầu',
  })
  annualLeaveTotal: number;

  @Column({
    name: 'compensatory_leave_balance',
    type: 'decimal',
    precision: 4,
    scale: 1,
    default: 0,
    comment: 'Số ngày nghỉ bù tích lũy',
  })
  compensatoryLeaveBalance: number;

  @Column({
    name: 'leave_year',
    type: 'int',
    default: 2026,
    comment: 'Năm áp dụng quỹ phép hiện tại',
  })
  leaveYear: number;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;

  /**
   * Soft-delete (mục "Xoá tài khoản" - xem migration
   * `AddUserSoftDeleteAndProfilePermissions`). Có giá trị này = tài khoản
   * đang nằm trong "thùng rác" (`GET /users/trash`) - KHÔNG login được
   * (findByEmail/findById dùng query builder mặc định của TypeORM tự loại
   * bỏ record có `deletedAt` khi entity có `@DeleteDateColumn`, không cần tự
   * viết điều kiện `deletedAt IS NULL` ở từng nơi, giống hệt cách
   * `Customer.deletedAt` đang vận hành). Restore (`PATCH
   * /users/trash/:id/restore`) set lại về NULL. Hard delete
   * (`DELETE /users/trash/:id/hard-delete`) xoá HẲN dòng này khỏi DB sau
   * khi đã cascade dữ liệu liên quan - xem `UsersService.hardDelete()`.
   */
  @DeleteDateColumn({ name: 'deleted_at', nullable: true })
  deletedAt: Date | null;

  @Column({ name: 'deleted_by_id', nullable: true })
  deletedById: number | null;

  // Người xoá bị xoá cứng -> NULL (không chặn xoá). Migration FixUsersDeletedByFkSetNull1786542000000.
  @ManyToOne(() => User, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'deleted_by_id' })
  deletedBy: User | null;
}