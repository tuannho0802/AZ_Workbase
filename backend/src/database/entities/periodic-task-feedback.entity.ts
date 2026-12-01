import {
  Entity,
  Column,
  PrimaryGeneratedColumn,
  ManyToOne,
  JoinColumn,
  Index,
  CreateDateColumn,
  UpdateDateColumn,
} from 'typeorm';
import { PeriodicTask } from './periodic-task.entity';
import { User } from './user.entity';

/**
 * Feedback của Task (vd Manager/Mentor nhận xét khi Task ở "Xem xét") - bảng `periodic_task_feedbacks`.
 * Bảng Task hiện N feedback GẦN NHẤT; toàn bộ + timeline xem ở Modal Feedback.
 * `user_name` = tên người gửi chụp lại lúc gửi (vẫn hiện đúng khi tài khoản bị xoá cứng -> user_id SET NULL).
 */
@Entity('periodic_task_feedbacks')
@Index('idx_ptf_task_created', ['taskId', 'createdAt'])
export class PeriodicTaskFeedback {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ name: 'task_id' })
  taskId: number;

  @ManyToOne(() => PeriodicTask, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'task_id' })
  task: PeriodicTask;

  @Column({ name: 'user_id', type: 'int', nullable: true })
  userId: number | null;

  @ManyToOne(() => User, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'user_id' })
  user: User | null;

  @Column({ name: 'user_name', type: 'varchar', length: 255 })
  userName: string;

  @Column({ type: 'text' })
  content: string;

  // Lần SỬA gần nhất (NULL = chưa sửa) + số lần sửa. Lịch sử từng lần sửa: `periodic_task_feedback_edits`.
  @Column({ name: 'edited_at', type: 'datetime', nullable: true })
  editedAt: Date | null;

  @Column({ name: 'edit_count', type: 'int', default: 0 })
  editCount: number;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;
}
