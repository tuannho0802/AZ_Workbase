import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { FanpageActivityLog, FanpageActivitySource } from '../../database/entities/fanpage-activity-log.entity';
import { FanpageAccessService, FanpageCaller } from './fanpage-access.service';

export const FANPAGE_ACTIVITY_PAGE_SIZE = 30;

export interface FanpageActivityEntry {
  fanpageId: number;
  source: FanpageActivitySource;
  action: string;
  userId: number | null;
  summary: string;
  data?: Record<string, unknown> | null;
}

/** 'YYYY-MM-DD' -> 'DD/MM/YYYY' (không qua Date -> không dính múi giờ). */
export const vnDate = (d: string | null | undefined): string => (d ? d.split('-').reverse().join('/') : 'chưa có ngày');

const short = (v: string | null | undefined, n = 60): string => {
  const s = (v ?? '').trim();
  return s.length > n ? `${s.slice(0, n - 1)}…` : s;
};

/** Mô tả ngắn 1 bài đăng cho câu nhật ký: tiêu đề (nếu có) hoặc link. */
export const postLabel = (p: { title?: string | null; url?: string | null }): string => `"${short(p.title || p.url || 'bài đăng')}"`;

/** Ghép câu "Đổi a, b" từ danh sách trường đã đổi (tên tiếng Việt). */
export function changedFields(before: Record<string, unknown>, after: Record<string, unknown>, labels: Record<string, string>): string[] {
  return Object.keys(labels).filter(
    (k) => Object.prototype.hasOwnProperty.call(after, k) && JSON.stringify(before[k] ?? null) !== JSON.stringify(after[k] ?? null),
  ).map((k) => labels[k]);
}

/**
 * Nhật ký cập nhật theo từng Page (thủ công + bot). Ghi KHÔNG chặn request (lỗi ghi log chỉ cảnh báo, không làm hỏng thao tác chính).
 * Đọc: quyền `fanpages.view` trên đúng Page đó (như tab Lịch sử).
 */
@Injectable()
export class FanpageActivityService {
  private readonly logger = new Logger(FanpageActivityService.name);

  constructor(
    @InjectRepository(FanpageActivityLog)
    private readonly repo: Repository<FanpageActivityLog>,
    private readonly access: FanpageAccessService,
  ) {}

  log(entry: FanpageActivityEntry): void {
    this.repo
      .insert({
        fanpageId: entry.fanpageId,
        source: entry.source,
        action: entry.action.slice(0, 50),
        userId: entry.userId,
        summary: entry.summary.slice(0, 500),
        data: entry.data ?? null,
      })
      .catch((e) => this.logger.warn(`Không ghi được nhật ký Page ${entry.fanpageId}: ${String(e?.message ?? e)}`));
  }

  async list(fanpageId: number, user: FanpageCaller, q: { source?: string; before?: number } = {}) {
    await this.access.assertPageAccess(user, 'fanpages.view', fanpageId, 'Bạn không có quyền xem Page này');
    const qb = this.repo
      .createQueryBuilder('a')
      .leftJoin('a.user', 'u')
      .addSelect(['u.id', 'u.name'])
      .where('a.fanpageId = :fanpageId', { fanpageId })
      .orderBy('a.id', 'DESC')
      .take(FANPAGE_ACTIVITY_PAGE_SIZE + 1);
    if (q.source === 'manual' || q.source === 'bot') qb.andWhere('a.source = :source', { source: q.source });
    if (q.before && Number.isInteger(q.before) && q.before > 0) qb.andWhere('a.id < :before', { before: q.before });
    const rows = await qb.getMany();
    const hasMore = rows.length > FANPAGE_ACTIVITY_PAGE_SIZE;
    const items = rows.slice(0, FANPAGE_ACTIVITY_PAGE_SIZE).map((r) => ({
      id: r.id,
      source: r.source,
      action: r.action,
      summary: r.summary,
      data: r.data,
      actor: r.user ? { id: r.user.id, name: r.user.name } : null,
      createdAt: r.createdAt,
    }));
    return { items, nextBefore: hasMore ? items[items.length - 1].id : null };
  }
}
