import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryColumn,
  UpdateDateColumn,
} from 'typeorm';

/**
 * Chi tiết 1 lượt bot quét Facebook (Báo cáo KPI Fanpage) - để Admin bấm "Chi tiết" xem lượt đó đã làm gì:
 *  - từng Page: quét OK/lỗi, bao nhiêu clip, follower đọc được, chia theo từng ngày KPI (do bot gửi lúc kết thúc);
 *  - từng lần gửi số liệu (ingest): số liệu TRƯỚC / SAU lượt quét, clip mới / clip mất, đồng bộ sang Fanpage;
 *  - nhật ký từng bước của bot.
 * `run_id` = id lượt chạy trong `settings.fanpage_kpi.bot_state` (lịch sử chạy). `details` là JSON (xem
 * `fanpage-kpi-run-details.ts`). Dọn cùng lịch sử lượt chạy (cron / API xoá log, xem `fanpage-kpi-run-log.ts`).
 */
@Entity('fanpage_kpi_run_details')
export class FanpageKpiRunDetail {
  @PrimaryColumn({ name: 'run_id', type: 'varchar', length: 32 })
  runId: string;

  @Column({ type: 'longtext' })
  details: string;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;
}
