import {
  Entity,
  Column,
  PrimaryGeneratedColumn,
  Index,
  ManyToOne,
  JoinColumn,
} from 'typeorm';
import { FanpageKpiDaily } from './fanpage-kpi-daily.entity';

/** 1 clip (reel/video) hoặc 1 BÀI VIẾT (kind = 'post', bot v1.1.1+) đăng trong khung KPI của 1 `FanpageKpiDaily`. Xoá theo dòng cha (CASCADE). */
@Entity('fanpage_kpi_clips')
@Index('UQ_fanpage_kpi_clips_daily_ext', ['dailyId', 'externalId'], {
  unique: true,
})
export class FanpageKpiClip {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ name: 'daily_id', type: 'int' })
  dailyId: number;

  @ManyToOne(() => FanpageKpiDaily, (d) => d.clips, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'daily_id',
    foreignKeyConstraintName: 'FK_fanpage_kpi_clips_daily',
  })
  daily: FanpageKpiDaily;

  /** 'clip' (reel/video, có lượt xem, tính KPI) | 'post' (bài viết ảnh/chữ/link: không có lượt xem, KHÔNG tính KPI clip). */
  @Column({ type: 'varchar', length: 10, default: 'clip' })
  kind: 'clip' | 'post';

  /** ID clip trên nền tảng (vd reel id của Facebook). */
  @Column({ name: 'external_id', type: 'varchar', length: 64 })
  externalId: string;

  @Column({ type: 'varchar', length: 500, nullable: true, default: null })
  url: string | null;

  @Column({ type: 'varchar', length: 500, nullable: true, default: null })
  title: string | null;

  @Column({ name: 'published_at', type: 'datetime' })
  publishedAt: Date;

  @Column({ type: 'int', unsigned: true, default: 0 })
  views: number;

  /** Số view đúng như Facebook hiển thị (vd "1,8K") - vì FB làm tròn nên `views` là số gần đúng. */
  @Column({
    name: 'views_text',
    type: 'varchar',
    length: 20,
    nullable: true,
    default: null,
  })
  viewsText: string | null;

  /** Cảm xúc (reaction: Thích, Yêu thích, Haha...). */
  @Column({ type: 'int', unsigned: true, default: 0 })
  likes: number;

  @Column({ type: 'int', unsigned: true, default: 0 })
  comments: number;

  /** Lượt chia sẻ. NULL = bot CHƯA đọc được (dữ liệu bot cũ / reel lỗi) -> web báo thiếu số liệu, có nút "Quét bù". */
  @Column({ type: 'int', unsigned: true, nullable: true, default: null })
  shares: number | null;
}
