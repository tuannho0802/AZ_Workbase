import { Column, CreateDateColumn, Entity, PrimaryColumn, UpdateDateColumn } from 'typeorm';

/**
 * Đánh dấu từng Page của Báo cáo KPI Fanpage (xem migration CreateFanpageKpiPageStates): Page mới chưa có reel nào
 * (`noReelsAt`) và ngày KPI của reel đầu tiên (`firstReelDate`) - để bot không kéo bù những ngày không thể có số liệu.
 */
@Entity('fanpage_kpi_page_states')
export class FanpageKpiPageState {
  @PrimaryColumn({ name: 'fanpage_id', type: 'int' })
  fanpageId: number;

  /** Lần đầu bot thấy Page chưa có reel / video nào (null = đã có reel / chưa kiểm tra). */
  @Column({ name: 'no_reels_at', type: 'datetime', precision: 6, nullable: true })
  noReelsAt: Date | null;

  /** Ngày KPI (YYYY-MM-DD) của reel đầu tiên Page đăng; các ngày trước đó không có số liệu. */
  @Column({ name: 'first_reel_date', type: 'date', nullable: true })
  firstReelDate: string | null;

  /** Lỗi quét gần nhất bot báo cho Page (null = lần quét gần nhất OK). */
  @Column({ name: 'last_error', type: 'varchar', length: 300, nullable: true })
  lastError: string | null;

  @Column({ name: 'last_error_at', type: 'datetime', precision: 6, nullable: true })
  lastErrorAt: Date | null;

  /** Số lượt quét LIÊN TIẾP bot không thấy video nào dù Page có clip gần đây. */
  @Column({ name: 'empty_streak', type: 'int', default: 0 })
  emptyStreak: number;

  /** Lúc gắn "Nghi bị ẩn / đổi link" (null = không nghi). */
  @Column({ name: 'suspect_hidden_at', type: 'datetime', precision: 6, nullable: true })
  suspectHiddenAt: Date | null;

  @Column({ name: 'checked_at', type: 'datetime', precision: 6 })
  checkedAt: Date;

  @CreateDateColumn({ name: 'created_at', type: 'datetime', precision: 6 })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'datetime', precision: 6 })
  updatedAt: Date;
}
