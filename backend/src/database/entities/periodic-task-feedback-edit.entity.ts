import {
  Entity,
  Column,
  PrimaryGeneratedColumn,
  ManyToOne,
  JoinColumn,
  Index,
} from 'typeorm';
import { PeriodicTaskFeedback } from './periodic-task-feedback.entity';
import { User } from './user.entity';

/**
 * LỊCH SỬ SỬA feedback (`periodic_task_feedback_edits`) - mỗi lần người gửi sửa nội dung lưu 1 dòng
 * (nội dung cũ -> mới, ai sửa, lúc nào) để tránh "feedback sai rồi sửa lại mất dấu".
 * Xem cần quyền `periodic_tasks.feedback_history_view`.
 */
@Entity('periodic_task_feedback_edits')
@Index('idx_ptfe_feedback_edited', ['feedbackId', 'editedAt'])
export class PeriodicTaskFeedbackEdit {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ name: 'feedback_id' })
  feedbackId: number;

  @ManyToOne(() => PeriodicTaskFeedback, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'feedback_id' })
  feedback: PeriodicTaskFeedback;

  @Column({ name: 'task_id' })
  taskId: number;

  @Column({ name: 'old_content', type: 'text' })
  oldContent: string;

  @Column({ name: 'new_content', type: 'text' })
  newContent: string;

  @Column({ name: 'edited_by_id', type: 'int', nullable: true })
  editedById: number | null;

  @ManyToOne(() => User, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'edited_by_id' })
  editedBy: User | null;

  @Column({ name: 'edited_by_name', type: 'varchar', length: 255 })
  editedByName: string;

  @Column({ name: 'edited_at', type: 'datetime' })
  editedAt: Date;
}
