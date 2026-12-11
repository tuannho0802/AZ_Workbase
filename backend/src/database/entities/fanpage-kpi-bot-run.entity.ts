import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryColumn,
  UpdateDateColumn,
} from 'typeorm';

/**
 * Lịch sử các lượt bot quét Facebook (Báo cáo KPI Fanpage) - bảng riêng để PHÂN TRANG và giữ được lâu (mặc định
 * giữ 30 ngày, cron dọn tuỳ chọn). Trạng thái "nóng" (heartbeat, yêu cầu Quét, vài lượt gần nhất để biết đang chạy)
 * vẫn ở `settings.fanpage_kpi.bot_state`; mỗi lần lượt chạy bắt đầu / kết thúc thì ghi thêm vào đây.
 * `id` = id lượt chạy (trùng `fanpage_kpi_run_details.run_id`).
 */
@Entity('fanpage_kpi_bot_runs')
@Index('IDX_fanpage_kpi_bot_runs_started', ['startedAt'])
export class FanpageKpiBotRun {
  @PrimaryColumn({ type: 'varchar', length: 32 })
  id: string;

  /** web | schedule | manual */
  @Column({ type: 'varchar', length: 10 })
  source: string;

  /** catchup | today | date */
  @Column({ type: 'varchar', length: 10 })
  mode: string;

  /** Ngày KPI được yêu cầu quét lại (mode = date). */
  @Column({
    name: 'report_date',
    type: 'varchar',
    length: 10,
    nullable: true,
    default: null,
  })
  reportDate: string | null;

  /** running | success | failed */
  @Column({ type: 'varchar', length: 10 })
  status: string;

  @Column({
    name: 'requested_by_id',
    type: 'int',
    nullable: true,
    default: null,
  })
  requestedById: number | null;

  @Column({
    name: 'requested_by_name',
    type: 'varchar',
    length: 100,
    nullable: true,
    default: null,
  })
  requestedByName: string | null;

  /** v1.1.9: máy (VPS) chạy lượt này - null = bot cũ / 1 máy. */
  @Column({ name: 'agent_id', type: 'varchar', length: 40, nullable: true, default: null })
  agentId: string | null;

  @Column({ name: 'started_at', type: 'datetime', precision: 3 })
  startedAt: Date;

  @Column({
    name: 'finished_at',
    type: 'datetime',
    precision: 3,
    nullable: true,
    default: null,
  })
  finishedAt: Date | null;

  /** Các ngày KPI đã quét (JSON mảng YYYY-MM-DD). */
  @Column({ type: 'text', nullable: true, default: null })
  dates: string | null;

  @Column({ name: 'pages_ok', type: 'int', nullable: true, default: null })
  pagesOk: number | null;

  /** Tên Page lỗi (JSON mảng). */
  @Column({ name: 'pages_failed', type: 'text', nullable: true, default: null })
  pagesFailed: string | null;

  @Column({ type: 'text', nullable: true, default: null })
  message: string | null;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;
}
