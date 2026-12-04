import { Column, CreateDateColumn, Entity, Index, JoinColumn, OneToOne, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import { User } from './user.entity';

/** Chế độ giao diện: Sáng / Tối / Theo hệ thống (Windows/macOS/điện thoại - PLAN_USER_SETTINGS_V2 GĐ A). */
export type ThemeMode = 'light' | 'dark' | 'system';

/**
 * Cấu hình Sidebar riêng của từng người (xem `sanitizeSidebarConfig` ở UserPreferencesService).
 * - `order`: thứ tự các mục menu (nav key) khi KHÔNG bật nhóm.
 * - `groupsEnabled`: bật hiển thị theo nhóm/vùng (mặc định TẮT).
 * - `groups`: các nhóm (id, tên, danh sách nav key theo thứ tự) - null = dùng nhóm mặc định của hệ thống.
 * - v2 (GĐ D): `hidden` = mục ẩn khỏi Sidebar (vẫn có ở Trang chủ + Ctrl+K), `favorites` = mục ghim (≤ 8, theo thứ tự).
 */
/** Mật độ hiển thị (GĐ C): thoải mái (mặc định) | gọn (antd compactAlgorithm). */
export type Density = 'comfortable' | 'compact';
/** Kiểu Sidebar (GĐ D): tối (mặc định) | sáng | theo màu chủ đạo. */
export type SidebarTheme = 'dark' | 'light' | 'primary';

export interface SidebarConfig {
  order: string[];
  groupsEnabled: boolean;
  groups: { id: string; name: string; keys: string[] }[] | null;
  /** v2 - bản lưu từ trước GĐ D không có 3 trường dưới (đọc như rỗng). */
  v?: 2;
  hidden?: string[];
  favorites?: string[];
}

/**
 * Thiết lập HIỂN THỊ riêng của từng user (Cài đặt cá nhân): màu chủ đạo, font chữ, sáng/tối, sidebar.
 * 1 dòng / user (UNIQUE user_id) - chưa có dòng = dùng mặc định hệ thống. Chỉ ảnh hưởng giao diện của chính người đó.
 */
@Entity('user_preferences')
@Index('UQ_user_preferences_user', ['userId'], { unique: true })
export class UserPreference {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ name: 'user_id', type: 'int' })
  userId: number;

  @OneToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'user_id' })
  user?: User;

  @Column({ name: 'theme_mode', type: 'varchar', length: 10, default: 'light' })
  themeMode: ThemeMode;

  /** Màu chủ đạo dạng #RRGGBB - null = mặc định hệ thống. */
  @Column({ name: 'primary_color', type: 'varchar', length: 9, nullable: true })
  primaryColor: string | null;

  /** Khoá font: 'default' | khoá font có sẵn (vd 'be-vietnam-pro') | 'custom:<id>' (font tự upload). */
  @Column({ name: 'font_family', type: 'varchar', length: 60, default: 'default' })
  fontFamily: string;

  /** Cỡ chữ cơ sở (px): 13 | 14 | 15 | 16 | 18 - null = 14 (mặc định antd). */
  @Column({ name: 'font_size', type: 'tinyint', unsigned: true, nullable: true })
  fontSize: number | null;

  @Column({ type: 'varchar', length: 12, default: 'comfortable' })
  density: Density;

  @Column({ name: 'sidebar_theme', type: 'varchar', length: 10, default: 'dark' })
  sidebarTheme: SidebarTheme;

  @Column({ name: 'sidebar_config', type: 'json', nullable: true })
  sidebarConfig: SidebarConfig | null;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;
}
