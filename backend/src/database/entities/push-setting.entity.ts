import {
  Column,
  Entity,
  JoinColumn,
  OneToOne,
  PrimaryColumn,
  UpdateDateColumn,
} from 'typeorm';
import { User } from './user.entity';

/**
 * Cài đặt thông báo đẩy của 1 người (PLAN_PUSH_NOTIFICATIONS mục 4.2). Chưa có dòng = mặc định.
 * GĐ 1-2 dùng `enabled`; `disabled_keys` (GĐ 3), giờ yên lặng + gửi bù (GĐ 4), `content_mode` (GĐ 5) đã có cột sẵn.
 */
@Entity('push_settings')
export class PushSetting {
  @PrimaryColumn({ name: 'user_id', type: 'int' })
  userId: number;

  @OneToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'user_id' })
  user?: User;

  /** Công tắc tổng "Nhận thông báo đẩy" (mọi thiết bị). */
  @Column({ type: 'boolean', default: true })
  enabled: boolean;

  /** 'detailed' | 'compact' */
  @Column({
    name: 'content_mode',
    type: 'varchar',
    length: 10,
    default: 'detailed',
  })
  contentMode: string;

  /** Khoá đẩy ĐANG TẮT (lưu "cái tắt" -> sự kiện mới thêm sau tự bật). */
  @Column({ name: 'disabled_keys', type: 'json', nullable: true })
  disabledKeys: string[] | null;

  @Column({ name: 'quiet_enabled', type: 'boolean', default: false })
  quietEnabled: boolean;

  @Column({ name: 'quiet_start', type: 'char', length: 5, default: '22:00' })
  quietStart: string;

  @Column({ name: 'quiet_end', type: 'char', length: 5, default: '07:00' })
  quietEnd: string;

  @Column({ name: 'quiet_days', type: 'json', nullable: true })
  quietDays: number[] | null;

  /** Vẫn đẩy "Thông báo từ quản lý" trong giờ yên lặng (GĐ 4, mặc định tắt). */
  @Column({ name: 'quiet_allow_manual', type: 'boolean', default: false })
  quietAllowManual: boolean;

  @Column({ type: 'varchar', length: 40, default: 'Asia/Ho_Chi_Minh' })
  timezone: string;

  /** 'summary' | 'each' | 'off' */
  @Column({
    name: 'catchup_mode',
    type: 'varchar',
    length: 10,
    default: 'summary',
  })
  catchupMode: string;

  @Column({ name: 'last_catchup_at', type: 'datetime', nullable: true })
  lastCatchupAt: Date | null;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;
}
