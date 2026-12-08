import { Column, Entity, PrimaryColumn } from 'typeorm';

/**
 * Theo dõi follower bất thường từng Page: ngày tạo Page (bot đọc ở "Minh bạch Trang") + cờ NGHI NGỜ.
 * Xem quy tắc ở modules/fanpage-kpi/fanpage-kpi-follower-watch.ts.
 */
@Entity('fanpage_follower_watch')
export class FanpageFollowerWatch {
  @PrimaryColumn({ name: 'fanpage_id', type: 'int' })
  fanpageId: number;

  @Column({ name: 'page_created_date', type: 'date', nullable: true })
  pageCreatedDate: string | null;

  /** Lần bot kiểm tra riêng gần nhất (lúc rảnh). */
  @Column({ name: 'checked_at', type: 'datetime', precision: 6, nullable: true })
  checkedAt: Date | null;

  /** null = không nghi ngờ; spike = follower đột biến; young = Page quá mới mà follower cao. */
  @Column({ type: 'varchar', length: 10, nullable: true })
  flag: 'spike' | 'young' | null;

  @Column({ name: 'flag_from', type: 'int', unsigned: true, nullable: true })
  flagFrom: number | null;

  @Column({ name: 'flag_to', type: 'int', unsigned: true, nullable: true })
  flagTo: number | null;

  @Column({ name: 'flagged_at', type: 'datetime', precision: 6, nullable: true })
  flaggedAt: Date | null;

  /** Bot kiểm tra lại vẫn ra số đó (số thật trên Facebook) - cờ vẫn treo cho người xem xét. */
  @Column({ name: 'confirmed_at', type: 'datetime', precision: 6, nullable: true })
  confirmedAt: Date | null;

  /** Số follower người quản lý đã xem và bỏ cờ -> không treo lại cờ cho số tương tự. */
  @Column({ name: 'dismissed_followers', type: 'int', unsigned: true, nullable: true })
  dismissedFollowers: number | null;

  @Column({ name: 'dismissed_by_id', type: 'int', nullable: true })
  dismissedById: number | null;
}
