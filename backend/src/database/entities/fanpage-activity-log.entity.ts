import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn } from 'typeorm';
import { Fanpage } from './fanpage.entity';
import { User } from './user.entity';

/** Nguồn của 1 lần cập nhật Page: người dùng thao tác tay, hay bot quét Facebook (Báo cáo KPI Fanpage) đồng bộ sang. */
export type FanpageActivitySource = 'manual' | 'bot';

/**
 * Nhật ký cập nhật của 1 Page (giống `periodic_task_audit_logs` của Công việc định kỳ): bảng RIÊNG có FK thật `fanpage_id`
 * -> tab "Nhật ký cập nhật" trong chi tiết Page đọc thẳng, lọc theo nguồn (thủ công / bot).
 *  - Thủ công: sửa thông tin Page, lưu trữ, thêm/sửa/xoá bài đăng, nhập/xoá số liệu.
 *  - Bot: mỗi lần bot gửi số liệu 1 ngày KPI -> bài đăng mới / cập nhật lượt xem bài do bot tạo / follower.
 * `user_id` NULL = bot (không có người). Xoá Page thì nhật ký xoá theo (CASCADE).
 * `audit_logs` chung vẫn ghi như cũ (trang Nhật ký hệ thống) - bảng này là góc nhìn theo từng Page.
 */
@Entity('fanpage_activity_logs')
@Index('IDX_fanpage_activity_page_time', ['fanpageId', 'createdAt'])
export class FanpageActivityLog {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ name: 'fanpage_id', type: 'int' })
  fanpageId: number;

  @ManyToOne(() => Fanpage, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'fanpage_id', foreignKeyConstraintName: 'FK_fanpage_activity_fanpage' })
  fanpage: Fanpage;

  @Column({ type: 'varchar', length: 10, default: 'manual' })
  source: FanpageActivitySource;

  /** Mã hành động, vd UPDATE_FANPAGE, CREATE_POST, BOT_SYNC (FE dịch sang câu tiếng Việt). */
  @Column({ type: 'varchar', length: 50 })
  action: string;

  @Column({ name: 'user_id', type: 'int', nullable: true, default: null })
  userId: number | null;

  @ManyToOne(() => User, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'user_id', foreignKeyConstraintName: 'FK_fanpage_activity_user' })
  user: User | null;

  /** Câu tóm tắt dựng sẵn ở server (tiếng Việt) - FE hiện thẳng, không phải tự ghép. */
  @Column({ type: 'varchar', length: 500 })
  summary: string;

  /** Chi tiết (trước/sau, danh sách bài...) để xem thêm. */
  @Column({ type: 'json', nullable: true })
  data: Record<string, unknown> | null;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;
}
