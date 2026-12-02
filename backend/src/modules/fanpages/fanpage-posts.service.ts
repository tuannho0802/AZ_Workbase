import { Injectable, NotFoundException, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { FanpagePost } from '../../database/entities/fanpage-post.entity';
import { FanpageAccessService, FanpageCaller } from './fanpage-access.service';
import { FanpageActivityService, postLabel } from './fanpage-activity.service';

/**
 * Bài đăng của Page - CHỈ ĐỌC trên web: không ai (kể cả Admin) thêm / sửa / xoá bài hay số liệu bài. Bài và số liệu
 * (lượt xem, cảm xúc, bình luận, chia sẻ) do bot quét Facebook tạo / cập nhật (Báo cáo KPI Fanpage -> fanpage-kpi-sync).
 * Ngoại lệ duy nhất: GHI CHÚ của bài (quyền ghi chú `fanpage_notes.manage`) - không đụng số liệu, link, ngày, nguồn.
 */
@Injectable()
export class FanpagePostsService {
    constructor(
        @InjectRepository(FanpagePost)
        private readonly repo: Repository<FanpagePost>,
        private readonly access: FanpageAccessService,
        // Nhật ký cập nhật theo Page. @Optional để test không phải dựng.
        @Optional() private readonly activity?: FanpageActivityService,
    ) { }

    private withUsers() {
        return this.repo
            .createQueryBuilder('p')
            .leftJoin('p.createdBy', 'createdBy')
            .addSelect(['createdBy.id', 'createdBy.name'])
            .leftJoin('p.updatedBy', 'updatedBy')
            .addSelect(['updatedBy.id', 'updatedBy.name']);
    }

    async list(fanpageId: number, user: FanpageCaller): Promise<FanpagePost[]> {
        await this.access.assertPageAccess(user, 'fanpages.view', fanpageId, 'Bạn không có quyền xem Page này');
        return this.withUsers()
            .where('p.fanpageId = :fanpageId', { fanpageId })
            .orderBy('p.postedDate', 'DESC')
            .addOrderBy('p.id', 'DESC')
            .getMany();
    }

    /** `PATCH /fanpages/:id/posts/:postId/note` - sửa nhanh GHI CHÚ của bài (rỗng = xoá). Chỉ cột `note` (+ người sửa). */
    async updateNote(fanpageId: number, postId: number, note: string | null, user: FanpageCaller): Promise<FanpagePost> {
        await this.access.assertPageAccess(user, 'fanpage_notes.manage', fanpageId, 'Bạn không có quyền sửa ghi chú của Page này');
        const post = await this.repo.findOne({ where: { id: postId, fanpageId }, select: ['id', 'fanpageId', 'title', 'url', 'note'] });
        if (!post) throw new NotFoundException('Không tìm thấy bài đăng');
        const next = note?.trim() ? note.trim() : null;
        if (next !== (post.note ?? null)) {
            // update() chỉ chạm `note`, `updated_by_id`: KHÔNG đổi `source` -> bot vẫn cập nhật số liệu bài như cũ.
            await this.repo.update(post.id, { note: next, updatedById: user.id });
            this.activity?.log({
                fanpageId,
                source: 'manual',
                action: 'UPDATE_POST_NOTE',
                userId: user.id,
                summary: `${next ? 'Sửa' : 'Xoá'} ghi chú bài ${postLabel(post)}`,
                data: { postId: post.id, before: post.note ?? null, after: next },
            });
        }
        const saved = await this.withUsers().where('p.id = :id', { id: post.id }).getOne();
        return saved ?? Object.assign(post, { note: next });
    }
}
