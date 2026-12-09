import {
  Entity,
  Column,
  PrimaryGeneratedColumn,
  CreateDateColumn,
  UpdateDateColumn,
  DeleteDateColumn,
  ManyToOne,
  JoinColumn,
  Index,
} from 'typeorm';
import { User } from './user.entity';
import { Department } from './department.entity';
import { PeriodicTaskStatus } from './periodic-task-status.entity';
import { PeriodType } from '../../common/enums/period-type.enum';

/**
 * PeriodicTask - "Công việc định kỳ" (Daily/Weekly/Monthly/Yearly), xem
 * `PLAN_PERIODIC_TASKS_MODULE.md` mục 1 + 3.
 *
 * ⚠️ KHÔNG có khái niệm Template/recurrence engine (đã chốt ở PLAN mục 1.1)
 * - mỗi dòng ở đây là 1 công việc CỤ THỂ do User tự tay tạo, độc lập hoàn
 * toàn, không tham chiếu ngược về bất kỳ "khuôn mẫu" nào.
 *
 * `periodic_task_links` (Phase 2 - liên kết cha-con DAG),
 * `periodic_task_customers` (Phase 3 - gắn Customer, xem
 * `periodic-task-customer.entity.ts`) và `periodic_task_secondary_assignees`
 * (Phase 4 - phụ trách phụ, xem `periodic-task-secondary-assignee.entity.ts`)
 * đều đã có, nhưng CỐ TÌNH không khai `@OneToMany` ngược lại ở đây - quan hệ
 * được truy vấn qua `PeriodicTaskLinksService`/`PeriodicTaskCustomersService`/
 * `PeriodicTaskSecondaryAssigneesService` (join tường minh qua query
 * builder), không cần eager/lazy relation 2 chiều làm phức tạp thêm entity
 * chính vốn đã được nhiều module khác tham chiếu.
 */
@Entity('periodic_tasks')
@Index(['periodType'])
@Index(['statusId'])
@Index(['primaryAssigneeId'])
@Index(['departmentId'])
@Index(['periodStartDate'])
@Index('idx_periodic_tasks_period_range', ['periodStartDate', 'periodEndDate'])
@Index(['deletedAt'])
export class PeriodicTask {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ length: 255 })
  title: string;

  @Column({ type: 'text', nullable: true })
  description: string | null;

  @Column({ name: 'period_type', type: 'enum', enum: PeriodType })
  periodType: PeriodType;

  // ⚠️ Cả periodStartDate/periodEndDate BẮT BUỘC truyền tường minh từ Client
  // (xem CreatePeriodicTaskDto) - CỐ Ý không tự suy ra biên tuần/tháng/năm
  // trong code (vd "tuần luôn bắt đầu Thứ 2") vì đây là quy ước có thể khác
  // nhau giữa các team, không được hardcode (đúng nguyên tắc chủ dự án yêu
  // cầu: "không được hardcode mà phải tuân thủ data được setup").
  @Column({ name: 'period_start_date', type: 'date' })
  periodStartDate: string;

  @Column({ name: 'period_end_date', type: 'date' })
  periodEndDate: string;

  // Giờ Deadline trong ngày `periodEndDate` ('HH:mm:ss'). Mặc định 23:59 khi tạo mà không nhập.
  @Column({ name: 'period_end_time', type: 'time', nullable: true })
  periodEndTime: string | null;

  @Column({ name: 'status_id' })
  statusId: number;

  // Màu Task (hex, ví dụ '#FF5733') - CHỈ dùng để hiển thị UI (Card, Kanban,
  // Calendar...) sau này, KHÔNG mang ý nghĩa nghiệp vụ/không ảnh hưởng RBAC.
  // Sửa tự do như mọi field khác, không bắt buộc lúc tạo.
  @Column({ type: 'varchar', length: 7, nullable: true })
  color: string | null;

  @ManyToOne(() => PeriodicTaskStatus, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'status_id' })
  status: PeriodicTaskStatus;

  // "Chính" - bắt buộc, mirror customers.salesUserId về Ý NGHĨA nhưng KHÔNG
  // nullable ở đây (1 Task luôn phải có đúng 1 người phụ trách chính ngay
  // từ lúc tạo, khác Customer có thể chưa gán sales lúc mới nhập).
  @Column({ name: 'primary_assignee_id' })
  primaryAssigneeId: number;

  // [AGENT] OLD CODE (giữ để rollback): @ManyToOne(() => User, { onDelete: 'RESTRICT' })
  // NEW: KHÔNG còn FK ở DB (migration DropPrimaryAssigneeFkAddSnapshot) để xoá CỨNG User vẫn giữ lại Task của họ
  // (cột `primary_assignee_id` giữ nguyên id cũ, tên người đó lưu ở `primaryAssigneeNameSnapshot`). Xoá MỀM thì
  // User còn nguyên dòng -> JOIN `.withDeleted()` lấy được tên. Quan hệ vẫn join được bình thường.
  @ManyToOne(() => User, { createForeignKeyConstraints: false })
  @JoinColumn({ name: 'primary_assignee_id' })
  primaryAssignee: User;

  /** Tên người phụ trách chính chụp lại LÚC User bị xoá cứng (null = User còn tồn tại / xoá mềm). */
  @Column({ name: 'primary_assignee_name_snapshot', type: 'varchar', length: 100, nullable: true })
  primaryAssigneeNameSnapshot: string | null;

  /** KHÔNG lưu DB - do `markDeletedAssignees()` gắn khi trả API: người phụ trách chính đã bị xoá (mềm hoặc cứng). */
  primaryAssigneeDeleted?: boolean;

  // Auto-fill từ phòng ban của primaryAssignee lúc tạo, SỬA TỰ DO sau đó
  // (đã chốt PLAN mục 2.10 - không khoá cứng theo người phụ trách chính).
  @Column({ name: 'department_id', nullable: true })
  departmentId: number | null;

  @ManyToOne(() => Department, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'department_id' })
  department: Department | null;

  @Column({ name: 'created_by_id' })
  createdById: number;

  @ManyToOne(() => User, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'created_by_id' })
  createdBy: User;

  @Column({ name: 'updated_by_id', nullable: true })
  updatedById: number | null;

  @ManyToOne(() => User, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'updated_by_id' })
  updatedBy: User | null;

  @Column({ name: 'completed_at', type: 'datetime', nullable: true })
  completedAt: Date | null;

  @Column({ type: 'text', nullable: true })
  note: string | null;

  /** Link sản phẩm (http/https) - không bắt buộc, hiện ở cột "Link sản phẩm" của bảng Xem theo Ngày. */
  @Column({ name: 'product_link', type: 'varchar', length: 1000, nullable: true })
  productLink: string | null;

  // Phase 5 (PLAN mục 2.9) - khoá/mở khoá 2 chiều tự do, KHÔNG cascade
  // xuống Task con qua `periodic_task_links` (mỗi Task tự quản lý độc lập).
  @Column({ name: 'is_locked', type: 'boolean', default: false })
  isLocked: boolean;

  @Column({ name: 'locked_by_id', nullable: true })
  lockedById: number | null;

  @ManyToOne(() => User, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'locked_by_id' })
  lockedBy: User | null;

  @Column({ name: 'locked_at', type: 'datetime', nullable: true })
  lockedAt: Date | null;

  @Column({ name: 'lock_note', type: 'varchar', length: 500, nullable: true })
  lockNote: string | null;

  // Đánh dấu "Quá hạn" THỦ CÔNG (Manager+ đánh giá sớm khi Task đã qua `period_end_date`
  // nhưng chưa hết ân hạn `LATE_GRACE_DAYS`). `overdue_marked_at` khác NULL = đang được
  // đánh dấu; gỡ dấu = set lại NULL. Không cascade sang Task con/cha.
  @Column({ name: 'overdue_marked_at', type: 'datetime', nullable: true })
  overdueMarkedAt: Date | null;

  @Column({ name: 'overdue_marked_by_id', type: 'int', nullable: true })
  overdueMarkedById: number | null;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;

  @DeleteDateColumn({ name: 'deleted_at' })
  deletedAt: Date | null;
}