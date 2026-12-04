import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { User } from './user.entity';

/**
 * 1 thiết bị / trình duyệt đã BẬT thông báo đẩy (Web Push) - PLAN_PUSH_NOTIFICATIONS mục 4.1.
 * `endpoint` là URL máy chủ push (Google FCM / Mozilla / Microsoft WNS / Apple) do trình duyệt cấp; `p256dh` + `auth`
 * là khoá mã hoá nội dung. Chỉ chủ thiết bị đọc/sửa được (userId từ JWT). Thiết bị trả 404/410 -> tự xoá.
 */
@Entity('push_subscriptions')
@Index('IDX_push_subscriptions_user', ['userId'])
export class PushSubscription {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ name: 'user_id', type: 'int' })
  userId: number;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'user_id' })
  user?: User;

  @Column({ type: 'text' })
  endpoint: string;

  /** SHA-256 của endpoint (TEXT không đặt UNIQUE được) - đăng ký lại cùng máy = cập nhật, không nhân đôi. */
  @Column({ name: 'endpoint_hash', type: 'char', length: 64, unique: true })
  endpointHash: string;

  @Column({ type: 'varchar', length: 255 })
  p256dh: string;

  @Column({ type: 'varchar', length: 255 })
  auth: string;

  @Column({ name: 'device_label', type: 'varchar', length: 100 })
  deviceLabel: string;

  /** ios | android | windows | mac | linux | other */
  @Column({ type: 'varchar', length: 20 })
  platform: string;

  @Column({ name: 'user_agent', type: 'varchar', length: 255, nullable: true })
  userAgent: string | null;

  /** Tắt riêng thiết bị này (không gỡ đăng ký). */
  @Column({ name: 'is_active', type: 'boolean', default: true })
  isActive: boolean;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @Column({ name: 'last_seen_at', type: 'datetime', nullable: true })
  lastSeenAt: Date | null;

  @Column({ name: 'last_success_at', type: 'datetime', nullable: true })
  lastSuccessAt: Date | null;

  /** Số lần gửi lỗi LIÊN TIẾP (không tính 404/410 - xoá ngay). */
  @Column({ name: 'fail_count', type: 'smallint', default: 0 })
  failCount: number;
}
