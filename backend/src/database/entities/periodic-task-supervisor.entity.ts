import { Column, CreateDateColumn, Entity, JoinColumn, ManyToOne, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import { User } from './user.entity';

/** Phạm vi giám sát: toàn bộ Task / Task thuộc N phòng ban / Task mà N người là phụ trách chính hoặc phụ. */
export type SupervisorScope = 'all' | 'departments' | 'users';

/**
 * NGƯỜI GIÁM SÁT Công việc định kỳ: nhận thông báo thay đổi của các Task KHÔNG phải của mình (như người phụ trách
 * chính/phụ nhận) theo phạm vi cấu hình. Mỗi người tối đa 1 cấu hình (`user_id` UNIQUE).
 *
 * Người giám sát là "người nhận ẩn": KHÔNG BAO GIỜ hiện trên giao diện của Task (thẻ, chi tiết, danh sách người phụ
 * trách...) - không API Task nào trả bảng này. Chỉ người có quyền `periodic_task_supervisors.manage` (mặc định Admin)
 * xem/sửa được danh sách ở màn "Người giám sát".
 */
@Entity('periodic_task_supervisors')
export class PeriodicTaskSupervisor {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ name: 'user_id', type: 'int', unique: true })
  userId: number;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'user_id' })
  user?: User;

  @Column({ type: 'varchar', length: 12, default: 'all' })
  scope: SupervisorScope;

  /** Phạm vi 'departments': id các phòng ban. */
  @Column({ name: 'department_ids', type: 'json', nullable: true })
  departmentIds: number[] | null;

  /** Phạm vi 'users': id những người được giám sát (Task họ là phụ trách chính HOẶC phụ). */
  @Column({ name: 'watched_user_ids', type: 'json', nullable: true })
  watchedUserIds: number[] | null;

  /** Tạm dừng nhận thông báo mà không xoá cấu hình. */
  @Column({ name: 'is_active', type: 'boolean', default: true })
  isActive: boolean;

  @Column({ type: 'varchar', length: 255, nullable: true })
  note: string | null;

  @Column({ name: 'created_by', type: 'int', nullable: true })
  createdBy: number | null;

  @Column({ name: 'updated_by', type: 'int', nullable: true })
  updatedBy: number | null;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;
}
