import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { FanpagePost } from '../../database/entities/fanpage-post.entity';
import { FanpageAccessService, FanpageCaller } from './fanpage-access.service';

/**
 * Bài đăng của Page - CHỈ ĐỌC trên web: không ai (kể cả Admin) thêm / sửa / xoá bài hay số liệu bài. Bài và số liệu
 * (lượt xem, cảm xúc, bình luận, chia sẻ) do bot quét Facebook tạo / cập nhật (Báo cáo KPI Fanpage -> fanpage-kpi-sync).
 */
@Injectable()
export class FanpagePostsService {
    constructor(
        @InjectRepository(FanpagePost)
        private readonly repo: Repository<FanpagePost>,
        private readonly access: FanpageAccessService,
    ) { }

    private withUsers() {
        const qb = this.repo
            .createQueryBuilder('p')
            .leftJoin('p.createdBy', 'createdBy')
            .addSelect(['createdBy.id', 'createdBy.name'])
            .leftJoin('p.updatedBy', 'updatedBy')
            .addSelect(['updatedBy.id', 'updatedBy.name'])
            .leftJoin('p.postType', 'postType')
            .addSelect(['postType.id', 'postType.name', 'postType.color', 'postType.isLocked']);
        return qb;
    }

    async list(fanpageId: number, user: FanpageCaller): Promise<FanpagePost[]> {
        await this.access.assertPageAccess(user, 'fanpages.view', fanpageId, 'Bạn không có quyền xem Page này');
        return this.withUsers()
            .where('p.fanpageId = :fanpageId', { fanpageId })
            .orderBy('p.postedDate', 'DESC')
            .addOrderBy('p.id', 'DESC')
            .getMany();
    }
}
