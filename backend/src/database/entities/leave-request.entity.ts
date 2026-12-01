import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  ManyToOne,
  OneToMany,
  JoinColumn,
  CreateDateColumn,
  UpdateDateColumn
} from 'typeorm';
import { User } from './user.entity';
import { DecimalTransformer } from '../transformers/decimal.transformer';
import { BooleanTransformer } from '../transformers/boolean.transformer';
import { LeaveRequestAttachment } from './leave-request-attachment.entity';

// ⚠️ [DEPRECATED] Enum này KHÔNG còn là nguồn sự thật cho loại phép kể từ
// migration `CreateLeaveTypes1781500000000` - cột `leave_requests.leave_type`
// giờ là VARCHAR tự do, tham chiếu `leave_types.code` (bảng do Admin/Assistant
// tự CRUD qua module `leave-types`, mirror `customer_statuses`). Giữ lại enum
// này CHỈ để không vỡ code cũ còn tham chiếu (vd giá trị mặc định trong test),
// KHÔNG dùng để validate/so sánh nghiệp vụ nữa (xem `LeaveTypesService`,
// `LeaveRequestsService.create()`/`approve()` đọc động từ DB thay vì so sánh
// enum). 5 giá trị dưới đây trùng đúng 5 `code` đã seed sẵn (is_system=true)
// trong `leave_types`, cộng thêm 2 code mới `meet_client`/`late_arrival`
// KHÔNG có trong enum (loại phép mới, không cần enum TS vì không còn nơi nào
// so sánh cứng theo enum).
export enum LeaveType {
  ANNUAL = 'annual',         // Phép năm
  SICK = 'sick',            // Nghỉ ốm
  MATERNITY = 'maternity',  // Thai sản
  UNPAID = 'unpaid',        // Không lương
  COMPENSATORY = 'compensatory' // Nghỉ bù
}

export enum LeaveStatus {
  PENDING = 'pending',
  APPROVED = 'approved',
  REJECTED = 'rejected',
  CANCELLED = 'cancelled'
}

export enum LeaveDuration {
  FULL_DAY = 'full_day',
  HALF_DAY_AM = 'half_day_am',  // Sáng
  HALF_DAY_PM = 'half_day_pm'   // Chiều
}

@Entity('leave_requests')
export class LeaveRequest {
  @PrimaryGeneratedColumn()
  id: number;
  
  // WHO
  // NULL = tài khoản người gửi đã bị XOÁ CỨNG (FK ON DELETE SET NULL, xem
  // migration PreserveLeaveRequestsOfDeletedUsers1786515000000) - đơn vẫn giữ
  // làm lịch sử, thông tin người gửi đọc từ các cột `requester_snapshot_*`.
  @Column({ name: 'requester_id', type: 'int', nullable: true, comment: 'Người xin nghỉ (NULL = tài khoản đã bị xoá cứng)' })
  requesterId: number | null;

  // ── SNAPSHOT người gửi / người duyệt ──────────────────────────────────────
  // Chụp lại lúc migration (backfill) và NGAY TRƯỚC khi xoá cứng tài khoản
  // (`UsersService.hardDeleteUser()`), để Lịch sử duyệt / Thống kê vẫn hiện
  // đúng tên, phòng ban và phạm vi duyệt sau khi user không còn trong DB.
  @Column({ name: 'requester_snapshot_id', type: 'int', nullable: true, comment: 'ID gốc người gửi (giữ khi xoá cứng)' })
  requesterSnapshotId: number | null;

  @Column({ name: 'requester_snapshot_name', type: 'varchar', length: 255, nullable: true })
  requesterSnapshotName: string | null;

  @Column({ name: 'requester_snapshot_email', type: 'varchar', length: 255, nullable: true })
  requesterSnapshotEmail: string | null;

  @Column({ name: 'requester_snapshot_department_id', type: 'int', nullable: true })
  requesterSnapshotDepartmentId: number | null;

  @Column({ name: 'requester_snapshot_department_name', type: 'varchar', length: 255, nullable: true })
  requesterSnapshotDepartmentName: string | null;

  @Column({ name: 'approver_snapshot_name', type: 'varchar', length: 255, nullable: true })
  approverSnapshotName: string | null;
  
  @Column({ 
    name: 'approver_id',
    type: 'int', 
    nullable: true,
    comment: 'Người duyệt (Manager/Admin)' 
  })
  approverId: number | null;
  
  // WHAT
  // ⚠️ VARCHAR tự do (không còn ENUM cứng kể từ `CreateLeaveTypes1781500000000`)
  // - giá trị THẬT tham chiếu `leave_types.code`, validate ở
  // `LeaveTypesService`/`LeaveRequestsService.create()`, KHÔNG phải ở tầng DB.
  @Column({
    name: 'leave_type',
    type: 'varchar',
    length: 50,
    comment: 'Mã loại nghỉ phép - tham chiếu leave_types.code',
  })
  leaveType: string;
  
  @Column({ 
    type: 'enum', 
    enum: LeaveDuration,
    default: LeaveDuration.FULL_DAY,
    comment: 'Thời lượng nghỉ trong ngày' 
  })
  duration: LeaveDuration;

  // Period Hours (Optional) - khung giờ Từ - Đến trong ngày, dùng khi người
  // xin nghỉ muốn khai báo rõ mốc giờ cụ thể (vd nghỉ 14:00 - 17:00) thay vì
  // chỉ chọn `duration` (full/half day). KHÔNG bắt buộc - nếu không truyền,
  // 2 cột này NULL và không ảnh hưởng gì tới `calculateDays()`/`totalDays`
  // (totalDays vẫn tính hoàn toàn dựa trên duration như cũ). Validate cặp
  // (phải có đủ cả 2 hoặc không cái nào, start < end) ở
  // `LeaveRequestsService.validatePeriodHours()`, KHÔNG validate ở tầng DB.
  @Column({
    name: 'period_start_time',
    type: 'time',
    nullable: true,
    comment: 'Giờ bắt đầu (optional, HH:mm:ss) - khung giờ cụ thể trong ngày, đi kèm periodEndTime',
  })
  periodStartTime: string | null;

  @Column({
    name: 'period_end_time',
    type: 'time',
    nullable: true,
    comment: 'Giờ kết thúc (optional, HH:mm:ss) - đi kèm periodStartTime',
  })
  periodEndTime: string | null;

  // WHEN
  @Column({ 
    name: 'start_date',
    type: 'date',
    comment: 'Ngày bắt đầu nghỉ' 
  })
  startDate: Date;
  
  @Column({ 
    name: 'end_date',
    type: 'date',
    comment: 'Ngày kết thúc nghỉ' 
  })
  endDate: Date;
  
  @Column({ 
    name: 'total_days',
    type: 'decimal', 
    precision: 4, 
    scale: 1,
    comment: 'Tổng số ngày nghỉ (tính cả 0.5 cho half day)',
    // ⚠️ BẮT BUỘC - xem decimal.transformer.ts. Thiếu nó, giá trị đọc từ DB
    // là STRING dù type khai TS là number.
    transformer: new DecimalTransformer(),
  })
  totalDays: number;
  
  // Nghỉ phép Bổ sung - đánh dấu TỰ ĐỘNG lúc create() khi `startDate` (ngày
  // xin nghỉ) SỚM HƠN ngày tạo đơn (createdAt, tức đơn tạo trễ hơn ngày
  // nghỉ thực tế) - dùng cho case User quên tạo đơn TRƯỚC ngày nghỉ, giờ tạo
  // bù lại. Chỉ tính 1 LẦN ở create() (xem
  // `LeaveRequestsService.computeIsSupplementary()`), KHÔNG tính lại khi
  // update() - đây là dấu vết lịch sử tại thời điểm tạo đơn, sửa ngày sau đó
  // không đổi lại cờ này.
  @Column({
    name: 'is_supplementary',
    type: 'tinyint',
    default: 0,
    comment: 'Đơn bổ sung - startDate sớm hơn ngày tạo đơn (tạo bù, quên tạo trước)',
    transformer: new BooleanTransformer(),
  })
  isSupplementary: boolean;

  // WHY
  @Column({ 
    type: 'text',
    comment: 'Lý do xin nghỉ' 
  })
  reason: string;
  
  @Column({ 
    name: 'rejection_reason',
    type: 'text', 
    nullable: true,
    comment: 'Lý do từ chối (nếu rejected)' 
  })
  rejectionReason: string | null;
  
  // STATUS
  @Column({ 
    type: 'enum', 
    enum: LeaveStatus,
    default: LeaveStatus.PENDING,
    comment: 'Trạng thái đơn' 
  })
  status: LeaveStatus;
  
  // ATTACHMENT (Optional) - ⚠️ CỘT CŨ, giữ lại để không vỡ dữ liệu cũ nếu
  // đã có bản ghi dùng field này, nhưng luồng upload MỚI (nhiều ảnh, xem
  // migration CreateLeaveRequestAttachments) dùng bảng con `attachments`
  // bên dưới - KHÔNG ghi tiếp vào cột này nữa.
  @Column({ 
    name: 'attachment_url',
    type: 'varchar', 
    length: 500, 
    nullable: true,
    comment: '[DEPRECATED] Dùng bảng leave_request_attachments thay thế - giữ cột này chỉ để tương thích ngược' 
  })
  attachmentUrl: string | null;

  // Danh sách ảnh đính kèm (tối đa upload_leave_attachment_max_count, xem
  // settings) - mỗi phần tử lưu OBJECT KEY trên B2, phải ký lại Presigned
  // GET on-demand, KHÔNG trả trực tiếp trong response mặc định.
  @OneToMany(() => LeaveRequestAttachment, (a) => a.leaveRequest)
  attachments: LeaveRequestAttachment[];

  // Đếm số ảnh đính kèm - KHÔNG phải cột DB thật (không @Column), chỉ map
  // qua `loadRelationCountAndMap()` ở findAll()/findPending()/findHistory()
  // (LeaveRequestsService) để FE hiện số lượng ngay ở nút "Đính kèm" mà
  // KHÔNG cần bấm vào từng đơn mới biết có ảnh hay không (trước đây phải
  // click mới gọi GET /:id/attachment-urls). `?` vì field này CHỈ có giá
  // trị khi query đi qua đúng 3 hàm trên - findOne() thường (approve/
  // reject/update...) không set field này.
  attachmentCount?: number;

  // TIMESTAMPS
  @CreateDateColumn({ name: 'created_at', comment: 'Ngày tạo đơn' })
  createdAt: Date;
  
  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;
  
  @Column({ 
    name: 'approved_at',
    type: 'datetime', 
    nullable: true,
    comment: 'Thời điểm duyệt' 
  })
  approvedAt: Date | null;
  
  @Column({ 
    name: 'rejected_at',
    type: 'datetime', 
    nullable: true,
    comment: 'Thời điểm từ chối' 
  })
  rejectedAt: Date | null;
  
  @Column({ 
    name: 'cancelled_at',
    type: 'datetime', 
    nullable: true,
    comment: 'Thời điểm hủy (bởi user)' 
  })
  cancelledAt: Date | null;
  
  // RELATIONS
  // SET NULL (trước đây CASCADE - xoá cứng user là mất luôn toàn bộ đơn nghỉ phép).
  @ManyToOne(() => User, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'requester_id' })
  requester: User | null;
  
  @ManyToOne(() => User, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'approver_id' })
  approver: User | null;
}