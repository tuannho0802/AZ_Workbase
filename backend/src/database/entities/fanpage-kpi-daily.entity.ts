import {
  Entity,
  Column,
  PrimaryGeneratedColumn,
  CreateDateColumn,
  UpdateDateColumn,
  Index,
  ManyToOne,
  OneToMany,
  JoinColumn,
} from 'typeorm';
import { BooleanTransformer } from '../transformers/boolean.transformer';
import { Fanpage } from './fanpage.entity';
import { FanpageKpiClip } from './fanpage-kpi-clip.entity';

/**
 * Báo cáo KPI Fanpage: số liệu 1 Page trong 1 "ngày KPI" (khung 9:00 ngày `reportDate` -> 9:00 ngày hôm sau, giờ VN).
 * Do bot quét Facebook gửi lên qua `POST /fanpage-kpi-bot/ingest` (xác thực bằng `FANPAGE_KPI_BOT_SECRET`).
 * Gửi lại cùng (Page, ngày) -> GHI ĐÈ (không nhân đôi). Tổng view/like/cmt/share tính lại từ bảng clip (clip + bài viết; view chỉ của clip) ở mỗi lần gửi.
 */
@Entity('fanpage_kpi_daily')
@Index('UQ_fanpage_kpi_daily_page_date', ['fanpageId', 'reportDate'], {
  unique: true,
})
@Index('IDX_fanpage_kpi_daily_date', ['reportDate'])
export class FanpageKpiDaily {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ name: 'fanpage_id', type: 'int' })
  fanpageId: number;

  @ManyToOne(() => Fanpage, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'fanpage_id',
    foreignKeyConstraintName: 'FK_fanpage_kpi_daily_fanpage',
  })
  fanpage: Fanpage;

  /** Ngày bắt đầu khung KPI (YYYY-MM-DD, giờ VN). */
  @Column({ name: 'report_date', type: 'date' })
  reportDate: string;

  @Column({ name: 'clip_count', type: 'int', unsigned: true, default: 0 })
  clipCount: number;

  /** Số BÀI VIẾT (ảnh/chữ/link) của ngày - tách khỏi `clipCount` để không tính vào KPI clip. */
  @Column({ name: 'post_count', type: 'int', unsigned: true, default: 0 })
  postCount: number;

  @Column({ name: 'total_views', type: 'int', unsigned: true, default: 0 })
  totalViews: number;

  @Column({ name: 'total_likes', type: 'int', unsigned: true, default: 0 })
  totalLikes: number;

  @Column({ name: 'total_comments', type: 'int', unsigned: true, default: 0 })
  totalComments: number;

  /** Tổng lượt chia sẻ (clip chưa đọc được số chia sẻ tính 0). */
  @Column({ name: 'total_shares', type: 'int', unsigned: true, default: 0 })
  totalShares: number;

  /** Tổng follower lúc quét. null = bot không đọc được. */
  @Column({ type: 'int', unsigned: true, nullable: true, default: null })
  followers: number | null;

  /** Follower mới = followers - followers của ngày KPI liền trước (nếu có). null = chưa đủ dữ liệu để so. */
  @Column({ name: 'new_followers', type: 'int', nullable: true, default: null })
  newFollowers: number | null;

  /** true = đã qua 9:00 ngày hôm sau (số chốt); false = tạm tính. */
  @Column({
    name: 'is_final',
    type: 'tinyint',
    default: 0,
    transformer: new BooleanTransformer(),
  })
  isFinal: boolean;

  @Column({ name: 'scanned_at', type: 'datetime' })
  scannedAt: Date;

  @OneToMany(() => FanpageKpiClip, (c) => c.daily)
  clips: FanpageKpiClip[];

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;
}
