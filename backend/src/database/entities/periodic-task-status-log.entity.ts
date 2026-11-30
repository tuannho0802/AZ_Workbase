import { Entity, Column, PrimaryGeneratedColumn, ManyToOne, JoinColumn, Index } from 'typeorm';
import { PeriodicTask } from './periodic-task.entity';
import { PeriodicTaskStatus } from './periodic-task-status.entity';
import { User } from './user.entity';

/**
 * Nhật ký chuyển trạng thái của Task - CHỈ ghi khi trạng thái ĐÍCH có `is_time_tracked = 1`
 * (vd To-do -> "Đang làm" = thời điểm User nhận và bắt đầu làm Task).
 * `changed_at` là DATETIME ghi bằng `new Date()` - cùng cách với `overdue_marked_at`/`completed_at`.
 */
@Entity('periodic_task_status_logs')
@Index('idx_ptsl_task_changed', ['taskId', 'changedAt'])
export class PeriodicTaskStatusLog {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ name: 'task_id' })
  taskId: number;

  @ManyToOne(() => PeriodicTask, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'task_id' })
  task: PeriodicTask;

  @Column({ name: 'from_status_id', type: 'int', nullable: true })
  fromStatusId: number | null;

  @ManyToOne(() => PeriodicTaskStatus, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'from_status_id' })
  fromStatus: PeriodicTaskStatus | null;

  @Column({ name: 'to_status_id' })
  toStatusId: number;

  @ManyToOne(() => PeriodicTaskStatus, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'to_status_id' })
  toStatus: PeriodicTaskStatus;

  @Column({ name: 'changed_by_id', type: 'int', nullable: true })
  changedById: number | null;

  @ManyToOne(() => User, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'changed_by_id' })
  changedBy: User | null;

  @Column({ name: 'changed_at', type: 'datetime' })
  changedAt: Date;
}
