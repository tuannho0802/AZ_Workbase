import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { FanpageKpiClip } from '../../database/entities/fanpage-kpi-clip.entity';
import { toVnDateStr } from '../../common/utils/date-vn.util';
import { addDaysStr } from '../../common/utils/date-ranges.util';
import { FANPAGE_BATCH_SIZE } from './fanpage-insights.service';

/** 1 BÀI VIẾT (kind = 'post') bot quét được - nằm ở `fanpage_kpi_clips`, KHÔNG nằm ở `fanpage_posts` (reel). */
export interface KpiPostRow {
    id: number;
    fanpageId: number;
    externalId: string;
    title: string | null;
    url: string | null;
    publishedAt: Date;
    /** Ngày đăng theo giờ VN (YYYY-MM-DD). */
    date: string;
}

export interface LoadKpiPostsOpts {
    /** Lấy tối đa N bài MỚI NHẤT (cho danh sách / export). Bỏ trống = không giới hạn (dùng cho đếm trong kỳ). */
    limit?: number;
}

const chunk = <T>(arr: T[], size: number): T[][] => {
    const out: T[][] = [];
    for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
    return out;
};

/** Đếm bài theo (Page -> ngày) từ danh sách bài viết KPI. Hàm thuần, có test. */
export function countKpiPostsByPageDate(rows: ReadonlyArray<Pick<KpiPostRow, 'fanpageId' | 'date'>>): Map<number, Map<string, number>> {
    const out = new Map<number, Map<string, number>>();
    for (const r of rows) {
        const byDate = out.get(r.fanpageId) ?? new Map<string, number>();
        byDate.set(r.date, (byDate.get(r.date) ?? 0) + 1);
        out.set(r.fanpageId, byDate);
    }
    return out;
}

/**
 * Nguồn DUY NHẤT đọc bài viết KPI (bot quét) cho các màn Fanpage ngoài "nhịp đăng": heatmap, tab Bài đăng, Thống kê,
 * outcomes, export, xếp hạng. Reel -> `fanpage_posts`, bài viết -> `fanpage_kpi_clips` (cố ý KHÔNG sync sang nhau) nên hai
 * nguồn không trùng, cộng thẳng. Ngày đăng = `published_at` quy về giờ VN (cùng cách `FanpageInsightsService` đã dùng).
 */
@Injectable()
export class FanpageKpiPostsService {
    constructor(
        @InjectRepository(FanpageKpiClip)
        private readonly clipRepo: Repository<FanpageKpiClip>,
    ) {}

    /**
     * Bài viết KPI của `ids` có NGÀY ĐĂNG (giờ VN) trong [from, to] (bỏ trống = mọi ngày). SQL chỉ khoanh theo `report_date`
     * (ngày KPI bắt đầu 9:00 nên bài đăng sáng sớm thuộc ngày KPI hôm trước -> nới 1 ngày mỗi đầu), rồi lọc đúng ngày VN ở đây
     * để không phụ thuộc múi giờ của cột DATETIME.
     */
    async load(ids: number[], from?: string, to?: string, opts: LoadKpiPostsOpts = {}): Promise<KpiPostRow[]> {
        const out: KpiPostRow[] = [];
        if (ids.length === 0) return out;
        for (const batch of chunk(ids, FANPAGE_BATCH_SIZE)) {
            const qb = this.clipRepo
                .createQueryBuilder('c')
                .innerJoin('c.daily', 'd')
                .select('c.id', 'id')
                .addSelect('d.fanpageId', 'fanpageId')
                .addSelect('c.externalId', 'externalId')
                .addSelect('c.title', 'title')
                .addSelect('c.url', 'url')
                .addSelect('c.publishedAt', 'publishedAt')
                .where("c.kind = 'post'")
                .andWhere('d.fanpage_id IN (:...ids)', { ids: batch });
            if (from) qb.andWhere('d.report_date >= :kFrom', { kFrom: addDaysStr(from, -1) });
            if (to) qb.andWhere('d.report_date <= :kTo', { kTo: addDaysStr(to, 1) });
            qb.orderBy('c.publishedAt', 'DESC');
            if (opts.limit) qb.limit(opts.limit);
            const rows = await qb.getRawMany<{
                id: number | string;
                fanpageId: number | string;
                externalId: string;
                title: string | null;
                url: string | null;
                publishedAt: Date | string;
            }>();
            for (const r of rows) {
                const publishedAt = new Date(r.publishedAt);
                const date = toVnDateStr(publishedAt);
                if ((from && date < from) || (to && date > to)) continue;
                out.push({ id: Number(r.id), fanpageId: Number(r.fanpageId), externalId: r.externalId, title: r.title ?? null, url: r.url ?? null, publishedAt, date });
            }
        }
        out.sort((a, b) => b.publishedAt.getTime() - a.publishedAt.getTime());
        return opts.limit ? out.slice(0, opts.limit) : out;
    }

    /** Số bài viết theo (Page -> ngày VN) trong [from, to]. */
    async countByPageDate(ids: number[], from: string, to: string): Promise<Map<number, Map<string, number>>> {
        return countKpiPostsByPageDate(await this.load(ids, from, to));
    }
}
