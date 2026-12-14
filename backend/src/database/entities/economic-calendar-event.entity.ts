import { Column, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

/**
 * Lịch kinh tế (Forex Factory, feed tuần này). Mỗi lượt đồng bộ THAY THẾ toàn bộ sự kiện trong khoảng thời gian feed
 * bao phủ (FF hay dời giờ / đổi tên sự kiện -> không khoá theo tên + giờ). `title_vi` = bản dịch các sự kiện phổ biến
 * (FF không có bản tiếng Việt), null = chưa có bản dịch.
 */
@Entity('economic_calendar_events')
@Index('IDX_economic_calendar_event_at', ['eventAt'])
export class EconomicCalendarEvent {
  @PrimaryGeneratedColumn()
  id: number;

  /** Thời điểm sự kiện (UTC). */
  @Column({ name: 'event_at', type: 'datetime' })
  eventAt: Date;

  @Column({ name: 'all_day', type: 'boolean', default: false })
  allDay: boolean;

  /** Mã tiền tệ FF (USD, EUR...) hoặc ALL. */
  @Column({ type: 'varchar', length: 10 })
  currency: string;

  /** high | medium | low | holiday | other */
  @Column({ type: 'varchar', length: 10 })
  impact: string;

  @Column({ type: 'varchar', length: 255 })
  title: string;

  @Column({ name: 'title_vi', type: 'varchar', length: 255, nullable: true })
  titleVi: string | null;

  @Column({ type: 'varchar', length: 50, nullable: true })
  forecast: string | null;

  @Column({ type: 'varchar', length: 50, nullable: true })
  previous: string | null;

  @Column({ type: 'varchar', length: 50, nullable: true })
  actual: string | null;

  @Column({ type: 'varchar', length: 30, default: 'forexfactory' })
  source: string;

  @Column({ name: 'fetched_at', type: 'datetime', precision: 6, default: () => 'CURRENT_TIMESTAMP(6)' })
  fetchedAt: Date;
}
