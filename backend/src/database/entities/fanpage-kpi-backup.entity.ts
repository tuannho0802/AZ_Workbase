import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

/**
 * SAO LƯU số liệu KPI Fanpage của 1 (Page, ngày) NGAY TRƯỚC KHI bị ghi đè (bot quét lại / quét bù / khôi phục).
 * Mục đích: quét lại 1 ngày cũ mà bot đọc sai (vd Facebook bị đăng xuất -> 0 clip) thì vẫn khôi phục được số liệu trước đó.
 *  - `daily`: JSON tổng của ngày (clipCount, totalViews..., followers, newFollowers, isFinal, scannedAt).
 *  - `clips`: JSON danh sách clip lúc đó.
 * Giữ `FANPAGE_KPI_BACKUP_DAYS` ngày (mặc định 7, tối thiểu 1 = 24 giờ), cron dọn bảng chạy hằng ngày.
 */
@Entity('fanpage_kpi_backups')
@Index('IDX_fanpage_kpi_backups_date_page', ['reportDate', 'fanpageId'])
@Index('IDX_fanpage_kpi_backups_created', ['createdAt'])
export class FanpageKpiBackup {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ name: 'fanpage_id', type: 'int' })
  fanpageId: number;

  @Column({ name: 'report_date', type: 'date' })
  reportDate: string;

  /** replace = bot quét lại / gửi đè; merge = quét bù; restore = trước khi khôi phục từ bản sao lưu khác. */
  @Column({ type: 'varchar', length: 20 })
  reason: string;

  @Column({ name: 'run_id', type: 'varchar', length: 32, nullable: true, default: null })
  runId: string | null;

  @Column({ type: 'text' })
  daily: string;

  @Column({ type: 'longtext' })
  clips: string;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;
}
