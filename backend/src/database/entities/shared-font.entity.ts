import { Column, CreateDateColumn, Entity, JoinColumn, ManyToOne, PrimaryGeneratedColumn } from 'typeorm';
import { User } from './user.entity';

/**
 * Font dùng chung của công ty (Cài đặt > Font chữ > "Font của công ty" - PLAN_USER_SETTINGS_V2 GĐ E, #10).
 * Người có quyền `shared_fonts.manage` (mặc định Admin) upload; MỌI người đăng nhập thấy và chọn được
 * (`user_preferences.font_family = 'shared:<id>'`). File lưu trong DB như font cá nhân (≤ 2MB, tối đa 10 font).
 */
@Entity('shared_fonts')
export class SharedFont {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ type: 'varchar', length: 100, unique: true })
  name: string;

  @Column({ name: 'file_name', type: 'varchar', length: 255 })
  fileName: string;

  /** woff2 | woff | ttf | otf (theo magic bytes). */
  @Column({ type: 'varchar', length: 10 })
  format: string;

  @Column({ name: 'size_bytes', type: 'int' })
  sizeBytes: number;

  @Column({ type: 'mediumblob', select: false })
  data: Buffer;

  @Column({ name: 'vi_coverage', type: 'tinyint', unsigned: true, nullable: true })
  viCoverage: number | null;

  @Column({ name: 'vi_missing', type: 'varchar', length: 255, nullable: true })
  viMissing: string | null;

  @Column({ name: 'created_by', type: 'int', nullable: true })
  createdBy: number | null;

  @ManyToOne(() => User, { onDelete: 'SET NULL' })
  @JoinColumn({ name: 'created_by' })
  creator?: User;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;
}
