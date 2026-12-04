import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn } from 'typeorm';
import { User } from './user.entity';

/**
 * Font chữ tuỳ chỉnh do user TỰ upload (Cài đặt > Font chữ). File lưu thẳng trong DB (MEDIUMBLOB, tối đa 2MB/file,
 * 5 file/user - xem UserPreferencesService) để không phụ thuộc bucket lưu trữ ngoài; chỉ chủ sở hữu tải được.
 */
@Entity('user_custom_fonts')
@Index('IDX_user_custom_fonts_user', ['userId'])
export class UserCustomFont {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ name: 'user_id', type: 'int' })
  userId: number;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'user_id' })
  user?: User;

  /** Tên hiển thị (mặc định lấy theo tên file, bỏ đuôi). */
  @Column({ type: 'varchar', length: 100 })
  name: string;

  @Column({ name: 'file_name', type: 'varchar', length: 255 })
  fileName: string;

  /** woff2 | woff | ttf | otf - xác định từ "magic bytes" của file, không tin đuôi file. */
  @Column({ type: 'varchar', length: 10 })
  format: string;

  @Column({ name: 'size_bytes', type: 'int' })
  sizeBytes: number;

  /** GĐ E (#12): % ký tự tiếng Việt có dấu có trong font (0-100); NULL = font upload trước GĐ E, chưa kiểm tra. */
  @Column({ name: 'vi_coverage', type: 'tinyint', unsigned: true, nullable: true })
  viCoverage: number | null;

  /** Các ký tự tiếng Việt thiếu (≤ 255 ký tự). */
  @Column({ name: 'vi_missing', type: 'varchar', length: 255, nullable: true })
  viMissing: string | null;

  @Column({ type: 'mediumblob', select: false })
  data: Buffer;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;
}
