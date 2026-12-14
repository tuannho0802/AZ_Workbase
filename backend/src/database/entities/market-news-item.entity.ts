import { Column, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

/**
 * Tin tức thị trường lấy từ RSS vn.investing.com (module Tin tức). CHỈ lưu tiêu đề + link bài gốc + ảnh đại diện (URL)
 * + thời gian đăng - không chép nội dung bài. 1 bài có thể nằm ở nhiều feed -> 1 dòng duy nhất (khoá `link_hash`),
 * `categories` = danh sách mã feed, phân tách bằng dấu phẩy (lọc bằng FIND_IN_SET).
 */
@Entity('market_news_items')
@Index('IDX_market_news_published', ['publishedAt'])
export class MarketNewsItem {
  @PrimaryGeneratedColumn()
  id: number;

  /** SHA-1 của `link` - khoá chống trùng (link dài, không đặt UNIQUE thẳng trên cột 1000 ký tự). */
  @Column({ name: 'link_hash', type: 'char', length: 40, unique: true })
  linkHash: string;

  @Column({ type: 'varchar', length: 500 })
  title: string;

  @Column({ type: 'varchar', length: 1000 })
  link: string;

  @Column({ name: 'image_url', type: 'varchar', length: 1000, nullable: true })
  imageUrl: string | null;

  @Column({ type: 'varchar', length: 120, nullable: true })
  author: string | null;

  @Column({ type: 'varchar', length: 200 })
  categories: string;

  /** Nguồn: hiện chỉ `investing_vn`. */
  @Column({ type: 'varchar', length: 30, default: 'investing_vn' })
  source: string;

  /** Giờ đăng (UTC). */
  @Column({ name: 'published_at', type: 'datetime' })
  publishedAt: Date;

  @Column({ name: 'fetched_at', type: 'datetime', precision: 6, default: () => 'CURRENT_TIMESTAMP(6)' })
  fetchedAt: Date;
}
