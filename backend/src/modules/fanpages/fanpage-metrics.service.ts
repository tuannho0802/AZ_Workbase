import { BadRequestException, ConflictException, Injectable, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { FanpageMetricSnapshot } from '../../database/entities/fanpage-metric-snapshot.entity';
import { FanpageTarget } from '../../database/entities/fanpage-target.entity';
import { Fanpage } from '../../database/entities/fanpage.entity';
import { isValidDateStr } from '../utms/helpers/utm-stats.helper';
import { todayVnStr } from '../../common/utils/date-vn.util';
import { AuditService } from '../audit/audit.service';
import { FanpageActivityService } from './fanpage-activity.service';
import { SetTargetDto, SnapshotListQueryDto } from './dto/fanpage-metrics.dto';
import { FanpageAccessService, FanpageCaller } from './fanpage-access.service';
import { FANPAGE_BATCH_SIZE } from './fanpage-insights.service';
import { FanpageScopedQuery } from './fanpage-scoped-query';
import {
    DatedValue,
    LatestMetric,
    isValidMonth,
    latestFollowerMetric,
    monthEnd,
    monthStart,
    windowGain,
} from './helpers/fanpage-metrics.helper';

const isDuplicateKey = (err: unknown): boolean =>
    typeof err === 'object' && err !== null && ((err as { code?: string }).code === 'ER_DUP_ENTRY' || (err as { errno?: number }).errno === 1062);

const chunk = <T>(arr: T[], size: number): T[][] => {
    const out: T[][] = [];
    for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
    return out;
};

export interface SnapshotView {
    id: number;
    fanpageId: number;
    snapshotDate: string;
    followers: number | null;
    views: number | null;
    /** Ngày đầu kỳ `views`; null = kỳ 1 ngày (= snapshotDate). `snapshotDate` luôn là ngày CUỐI kỳ. */
    periodStart: string | null;
    note: string | null;
    createdBy: { id: number; name: string } | null;
    updatedBy: { id: number; name: string } | null;
    createdAt: Date;
    updatedAt: Date;
}

export interface TargetView {
    month: string;
    targetFollowerGain: number | null;
    /** Follower đã tăng trong tháng (theo số liệu nhập tay); null = chưa đủ số liệu để so. */
    actualGain: number | null;
}

type RawFollowerRow = { fanpageId: number | string; d: string; v: number | string };

/**
 * Số liệu định kỳ (follower, lượt xem kênh) - CHỈ ĐỌC: không ai (kể cả Admin) nhập / sửa / xoá tay. Dòng follower do bot quét
 * Facebook ghi (Báo cáo KPI Fanpage, `source = 'bot'`); dòng nhập tay cũ vẫn giữ để xem lịch sử. Mục tiêu tháng vẫn đặt được.
 * Mọi ngày là chuỗi YYYY-MM-DD giờ VN (không qua `Date` -> không dính múi giờ).
 */
@Injectable()
export class FanpageMetricsService {
    constructor(
        @InjectRepository(FanpageMetricSnapshot)
        private readonly repo: Repository<FanpageMetricSnapshot>,
        @InjectRepository(FanpageTarget)
        private readonly targetRepo: Repository<FanpageTarget>,
        private readonly access: FanpageAccessService,
        private readonly scoped: FanpageScopedQuery,
        private readonly auditService: AuditService,
        // Nhật ký cập nhật theo Page. @Optional để test cũ không phải sửa.
        @Optional() private readonly activity?: FanpageActivityService,
    ) { }

    // ───────────── Đọc (dùng chung cho list / overview / stats) ─────────────

    /**
     * Follower nhập tay của nhiều Page cho kỳ [from, to]: mỗi Page = dòng TĂNG dần theo ngày, GỒM mốc nền gần nhất TRƯỚC `from`
     * (để carry-forward / tính tăng trưởng). 2 truy vấn gộp mỗi lô 500 Page, không JOIN theo từng Page.
     */
    async followerSeries(ids: number[], from: string, to: string): Promise<Map<number, DatedValue[]>> {
        const out = new Map<number, DatedValue[]>();
        for (const batch of chunk(ids, FANPAGE_BATCH_SIZE)) {
            const marks = batch.map(() => '?').join(',');
            const [inRange, baseline] = await Promise.all([
                this.repo.query(
                    `SELECT fanpage_id AS fanpageId, DATE_FORMAT(snapshot_date, '%Y-%m-%d') AS d, followers AS v
                     FROM fanpage_metric_snapshots
                     WHERE fanpage_id IN (${marks}) AND followers IS NOT NULL AND snapshot_date BETWEEN ? AND ?`,
                    [...batch, from, to],
                ) as Promise<RawFollowerRow[]>,
                this.repo.query(
                    `SELECT s.fanpage_id AS fanpageId, DATE_FORMAT(s.snapshot_date, '%Y-%m-%d') AS d, s.followers AS v
                     FROM fanpage_metric_snapshots s
                     INNER JOIN (
                       SELECT fanpage_id, MAX(snapshot_date) AS md FROM fanpage_metric_snapshots
                       WHERE fanpage_id IN (${marks}) AND followers IS NOT NULL AND snapshot_date < ?
                       GROUP BY fanpage_id
                     ) m ON m.fanpage_id = s.fanpage_id AND m.md = s.snapshot_date`,
                    [...batch, from],
                ) as Promise<RawFollowerRow[]>,
            ]);
            for (const r of [...baseline, ...inRange]) {
                const id = Number(r.fanpageId);
                const list = out.get(id) ?? [];
                list.push({ date: r.d, value: Number(r.v) });
                out.set(id, list);
            }
        }
        for (const list of out.values()) list.sort((a, b) => a.date.localeCompare(b.date));
        return out;
    }

    /** Follower mới nhất + chênh lệch so với lần nhập trước (kèm số ngày cách nhau) cho cột "Followers" của danh sách. */
    async latestFollowers(ids: number[]): Promise<Map<number, LatestMetric>> {
        const out = new Map<number, LatestMetric>();
        for (const batch of chunk(ids, FANPAGE_BATCH_SIZE)) {
            if (batch.length === 0) continue;
            const marks = batch.map(() => '?').join(',');
            const rows = (await this.repo.query(
                `SELECT t.fanpage_id AS fanpageId, DATE_FORMAT(t.snapshot_date, '%Y-%m-%d') AS d, t.followers AS v, t.rn AS rn
                 FROM (
                   SELECT s.fanpage_id, s.snapshot_date, s.followers,
                          ROW_NUMBER() OVER (PARTITION BY s.fanpage_id ORDER BY s.snapshot_date DESC) AS rn
                   FROM fanpage_metric_snapshots s
                   WHERE s.fanpage_id IN (${marks}) AND s.followers IS NOT NULL
                 ) t WHERE t.rn <= 2`,
                batch,
            )) as Array<RawFollowerRow & { rn: number | string }>;
            const latest = new Map<number, DatedValue>();
            const previous = new Map<number, DatedValue>();
            for (const r of rows) {
                const target = Number(r.rn) === 1 ? latest : previous;
                target.set(Number(r.fanpageId), { date: r.d, value: Number(r.v) });
            }
            for (const [id, l] of latest) {
                const m = latestFollowerMetric(l, previous.get(id) ?? null);
                if (m) out.set(id, m);
            }
        }
        return out;
    }

    // ───────────── Danh sách (chỉ xem) ─────────────

    async list(fanpageId: number, user: FanpageCaller, q: SnapshotListQueryDto = {}): Promise<SnapshotView[]> {
        await this.access.assertPageAccess(user, 'fanpages.view', fanpageId, 'Bạn không có quyền xem Page này');
        if ((q.from && !isValidDateStr(q.from)) || (q.to && !isValidDateStr(q.to))) throw new BadRequestException('Ngày không hợp lệ');
        const qb = this.repo
            .createQueryBuilder('s')
            .leftJoin('s.createdBy', 'createdBy')
            .addSelect(['createdBy.id', 'createdBy.name'])
            .leftJoin('s.updatedBy', 'updatedBy')
            .addSelect(['updatedBy.id', 'updatedBy.name'])
            .where('s.fanpageId = :fanpageId', { fanpageId });
        if (q.from) qb.andWhere('s.snapshotDate >= :from', { from: q.from });
        if (q.to) qb.andWhere('s.snapshotDate <= :to', { to: q.to });
        // Trần 400 dòng (~13 tháng nhập hằng ngày); muốn xa hơn thì lọc theo from/to.
        return (await qb.orderBy('s.snapshotDate', 'DESC').take(400).getMany()) as SnapshotView[];
    }

    // ───────────── Mục tiêu tháng (C5) ─────────────

    /** Mục tiêu follower/tháng (24 tháng gần nhất) kèm số đã tăng thực tế. CHỈ để báo cáo - không kích hoạt nhắc (X8). */
    async listTargets(fanpageId: number, user: FanpageCaller): Promise<TargetView[]> {
        await this.access.assertPageAccess(user, 'fanpages.view', fanpageId, 'Bạn không có quyền xem Page này');
        const targets = await this.targetRepo.find({ where: { fanpageId }, order: { month: 'DESC' }, take: 24 });
        if (targets.length === 0) return [];
        const today = todayVnStr();
        const oldest = targets[targets.length - 1].month;
        const series = (await this.followerSeries([fanpageId], monthStart(oldest), today)).get(fanpageId) ?? [];
        return targets.map((t) => {
            const end = monthEnd(t.month);
            const gain = windowGain(series, monthStart(t.month), end > today ? today : end);
            return { month: t.month, targetFollowerGain: t.targetFollowerGain, actualGain: gain?.gain ?? null };
        });
    }

    /** `PUT /fanpages/:id/targets/:month` - đặt/đổi/bỏ (null) mục tiêu. */
    async setTarget(fanpageId: number, month: string, dto: SetTargetDto, user: FanpageCaller): Promise<{ month: string; targetFollowerGain: number | null }> {
        const page = await this.access.assertPageAccess(user, 'fanpage_metrics.manage', fanpageId, 'Bạn không có quyền đặt mục tiêu cho Page này');
        this.assertNotArchived(page);
        if (!isValidMonth(month)) throw new BadRequestException('Tháng phải có dạng YYYY-MM');
        const existing = await this.targetRepo.findOne({ where: { fanpageId, month } });

        if (dto.targetFollowerGain == null) {
            if (existing) {
                await this.targetRepo.delete(existing.id);
                this.auditService.logActionAsync(
                    user.id,
                    'SET_FANPAGE_TARGET',
                    'fanpage_target',
                    existing.id,
                    { fanpageId, month, targetFollowerGain: existing.targetFollowerGain },
                    { fanpageId, month, targetFollowerGain: null },
                );
            }
            return { month, targetFollowerGain: null };
        }
        const before = existing ? { fanpageId, month, targetFollowerGain: existing.targetFollowerGain } : null;
        try {
            const saved = await this.targetRepo.save(
                existing
                    ? Object.assign(existing, { targetFollowerGain: dto.targetFollowerGain, updatedById: user.id })
                    : this.targetRepo.create({ fanpageId, month, targetFollowerGain: dto.targetFollowerGain, createdById: user.id, updatedById: user.id }),
            );
            this.auditService.logActionAsync(user.id, 'SET_FANPAGE_TARGET', 'fanpage_target', saved.id, before, { fanpageId, month, targetFollowerGain: dto.targetFollowerGain });
        } catch (err) {
            if (!isDuplicateKey(err)) throw err;
            // 2 người đặt cùng lúc: UNIQUE chặn người sau -> cập nhật đè (cùng ý nghĩa "đặt mục tiêu").
            await this.targetRepo.update({ fanpageId, month }, { targetFollowerGain: dto.targetFollowerGain, updatedById: user.id });
        }
        return { month, targetFollowerGain: dto.targetFollowerGain };
    }

    // ───────────── Nội bộ ─────────────

    private assertNotArchived(page: Fanpage): void {
        if (page.archivedAt) throw new ConflictException('Page đã lưu trữ — bỏ lưu trữ trước khi đặt mục tiêu');
    }
}
