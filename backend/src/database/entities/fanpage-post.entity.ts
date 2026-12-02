import {
    Entity,
    Column,
    PrimaryGeneratedColumn,
    CreateDateColumn,
    UpdateDateColumn,
    Index,
    ManyToOne,
    JoinColumn,
} from 'typeorm';
import { User } from './user.entity';
import { Fanpage } from './fanpage.entity';
import { FanpagePostType } from './fanpage-post-type.entity';

/** Bài đăng của 1 Page - nhân viên tự ghi tay (title tuỳ chọn, URL bài đăng bắt buộc, note tuỳ chọn). */
@Entity('fanpage_posts')
@Index('IDX_fanpage_posts_page_date', ['fanpageId', 'postedDate'])
@Index('IDX_fanpage_posts_page_external', ['fanpageId', 'externalId'])
export class FanpagePost {
    @PrimaryGeneratedColumn()
    id: number;

    @Column({ name: 'fanpage_id', type: 'int' })
    fanpageId: number;

    @ManyToOne(() => Fanpage, (f) => f.posts, { onDelete: 'CASCADE' })
    @JoinColumn({ name: 'fanpage_id' })
    fanpage: Fanpage;

    @Column({ type: 'varchar', length: 200, nullable: true, default: null })
    title: string | null;

    @Column({ type: 'varchar', length: 500 })
    url: string;

    // DATE thuần (YYYY-MM-DD) - không dính timezone; mysql2 trả string cho type 'date'.
    @Column({ name: 'posted_date', type: 'date', nullable: true, default: null })
    postedDate: string | null;

    @Column({ type: 'text', nullable: true })
    note: string | null;

    // Số liệu bài (C4) - lượt xem (nhập tay hoặc bot, NULL = chưa có, khác 0). `metricsUpdatedAt` = lần cuối số liệu đổi.
    @Column({ type: 'int', unsigned: true, nullable: true, default: null })
    views: number | null;

    // Tương tác do BOT quét reel (Báo cáo KPI Fanpage): cảm xúc / bình luận / chia sẻ. Chỉ đọc trên web (không nhập tay).
    // NULL = bot chưa quét được. Bot ghi cả cho bài nhập tay (các số này người dùng không nhập).
    @Column({ type: 'int', unsigned: true, nullable: true, default: null })
    likes: number | null;

    @Column({ type: 'int', unsigned: true, nullable: true, default: null })
    comments: number | null;

    @Column({ type: 'int', unsigned: true, nullable: true, default: null })
    shares: number | null;

    @Column({ name: 'metrics_updated_at', type: 'datetime', precision: 6, nullable: true, default: null })
    metricsUpdatedAt: Date | null;

    // Loại bài (E5a) - NULL = chưa phân loại. Loại không bị xoá (chỉ khoá); FK SET NULL phòng hờ (đã có ở migration M2).
    @Column({ name: 'post_type_id', type: 'int', nullable: true, default: null })
    postTypeId: number | null;

    @ManyToOne(() => FanpagePostType, (t) => t.posts, { nullable: true, onDelete: 'SET NULL' })
    @JoinColumn({ name: 'post_type_id' })
    postType: FanpagePostType | null;

    /**
     * 'bot' = do bot quét Facebook (Báo cáo KPI Fanpage) tạo; bot cập nhật mọi số liệu bài CỦA BOT. Bài nhập tay: bot chỉ
     * ghi cảm xúc / bình luận / chia sẻ, và lượt xem khi bài chưa có số (không ghi đè số người dùng nhập).
     */
    @Column({ type: 'varchar', length: 10, default: 'manual' })
    source: 'manual' | 'bot';

    /** ID bài trên nền tảng (vd reel id Facebook) - bot dùng để nhận ra bài đã có. NULL với bài nhập tay. */
    @Column({ name: 'external_id', type: 'varchar', length: 64, nullable: true, default: null })
    externalId: string | null;

    @Column({ name: 'created_by_id', type: 'int', nullable: true, default: null })
    createdById: number | null;

    @ManyToOne(() => User, { nullable: true, onDelete: 'SET NULL' })
    @JoinColumn({ name: 'created_by_id' })
    createdBy: User | null;

    @Column({ name: 'updated_by_id', type: 'int', nullable: true, default: null })
    updatedById: number | null;

    @ManyToOne(() => User, { nullable: true, onDelete: 'SET NULL' })
    @JoinColumn({ name: 'updated_by_id' })
    updatedBy: User | null;

    @CreateDateColumn({ name: 'created_at' })
    createdAt: Date;

    @UpdateDateColumn({ name: 'updated_at' })
    updatedAt: Date;
}