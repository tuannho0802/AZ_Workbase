import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Between, In, LessThan, Repository } from 'typeorm';
import { createHash } from 'crypto';
import { waitUntil } from '@vercel/functions';
import { MarketNewsItem } from '../../database/entities/market-news-item.entity';
import { EconomicCalendarEvent } from '../../database/entities/economic-calendar-event.entity';
import { CronRun } from '../../database/entities/cron-run.entity';
import { MarketFetcher } from './market-fetcher.service';
import { parseRss, RssItem } from './helpers/rss.parser';
import { parseFfCalendar } from './helpers/ff-calendar.parser';
import { CURRENCY_VI } from './helpers/event-title-vi';
import {
  CALENDAR_RETENTION_DAYS,
  CRON_JOB,
  FF_CALENDAR_URL,
  NEWS_FEEDS,
  NEWS_RETENTION_DAYS,
  RETRY_AFTER_MS,
  STALE_AFTER_MS,
} from './market-news.constants';

export type SyncTrigger = 'cron' | 'cron_daily' | 'manual' | 'auto';
export type SyncTarget = 'news' | 'calendar';

export interface TargetResult {
  status: 'success' | 'partial' | 'failed';
  /** Tin: số bài MỚI; lịch: số sự kiện ghi lại. */
  affected: number;
  errors: string[];
}

export interface SyncResult {
  skipped?: 'RUNNING';
  news?: TargetResult;
  calendar?: TargetResult;
  cleanup?: { news: number; calendar: number };
}

export interface LastRunInfo {
  status: string;
  startedAt: Date;
  finishedAt: Date | null;
  affected: number;
  message: string | null;
}

/** Lượt "running" cũ hơn mức này coi như đã chết (function bị dừng giữa chừng) - không chặn lượt mới. */
const RUNNING_STALE_MS = 10 * 60_000;
const FEED_CONCURRENCY = 3;
const DAY_MS = 86_400_000;
/** Giờ VN = UTC+7 (không có giờ mùa hè). */
const VN_OFFSET_MS = 7 * 3600_000;

export const linkHash = (link: string) => createHash('sha1').update(link).digest('hex');

/** Đầu tuần (Thứ 2 00:00 giờ VN) chứa thời điểm `now`, trả về dạng UTC. */
export function startOfWeekVn(now: Date): Date {
  const vn = new Date(now.getTime() + VN_OFFSET_MS);
  const dow = (vn.getUTCDay() + 6) % 7; // T2 = 0
  const startVn = Date.UTC(vn.getUTCFullYear(), vn.getUTCMonth(), vn.getUTCDate() - dow);
  return new Date(startVn - VN_OFFSET_MS);
}

@Injectable()
export class MarketNewsService {
  private readonly logger = new Logger(MarketNewsService.name);
  /** Lượt đồng bộ đang chạy trên instance này (single-flight). */
  private inflight: Promise<SyncResult> | null = null;

  constructor(
    @InjectRepository(MarketNewsItem) private readonly newsRepo: Repository<MarketNewsItem>,
    @InjectRepository(EconomicCalendarEvent) private readonly eventRepo: Repository<EconomicCalendarEvent>,
    @InjectRepository(CronRun) private readonly runRepo: Repository<CronRun>,
    private readonly fetcher: MarketFetcher,
  ) {}

  // ───────────── Đồng bộ ─────────────

  /**
   * Lấy tin (mọi feed) + lịch kinh tế, ghi DB. Không ném lỗi nguồn ra ngoài: lỗi từng feed được ghi vào kết quả và
   * `cron_runs` (job `market_news`, target `news` / `calendar`). Lượt khác đang chạy (< 10 phút) -> `skipped: RUNNING`.
   * `cleanup` (lượt hằng ngày): xoá tin > 60 ngày, sự kiện > 180 ngày.
   */
  async syncAll(trigger: SyncTrigger, opts: { cleanup?: boolean } = {}): Promise<SyncResult> {
    // Cùng instance: nhiều người mở trang cùng lúc khi tin đã cũ (mỗi request gọi refreshInBackgroundIfStale) hoặc bấm
    // "Đồng bộ ngay" lúc lượt nền đang chạy -> trước đây CẢ HAI cùng qua `isRunning()` (dòng 'running' chưa kịp ghi) và
    // cùng tải 9 feed + ghi DB. Giữ 1 lượt / instance; khác instance vẫn dựa vào dòng 'running' trong cron_runs.
    if (this.inflight) return { skipped: 'RUNNING' };
    const job = this.runSync(trigger, opts);
    this.inflight = job;
    try {
      return await job;
    } finally {
      this.inflight = null;
    }
  }

  private async runSync(trigger: SyncTrigger, opts: { cleanup?: boolean }): Promise<SyncResult> {
    if (await this.isRunning()) return { skipped: 'RUNNING' };
    const result: SyncResult = {};
    result.news = await this.recordRun('news', trigger, () => this.syncNews());
    result.calendar = await this.recordRun('calendar', trigger, () => this.syncCalendar());
    if (opts.cleanup) result.cleanup = await this.cleanup();
    return result;
  }

  async syncNews(now = new Date()): Promise<TargetResult> {
    const errors: string[] = [];
    const byHash = new Map<string, RssItem & { categories: Set<string> }>();
    // Tải song song tối đa FEED_CONCURRENCY feed (giới hạn thời gian chạy của Vercel), gộp theo THỨ TỰ feed để kết quả ổn định.
    const fetched: Array<RssItem[] | Error> = new Array(NEWS_FEEDS.length);
    let next = 0;
    const worker = async () => {
      while (next < NEWS_FEEDS.length) {
        const i = next++;
        try {
          fetched[i] = parseRss(await this.fetcher.text(NEWS_FEEDS[i].url));
        } catch (e) {
          fetched[i] = e instanceof Error ? e : new Error(String(e));
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(FEED_CONCURRENCY, NEWS_FEEDS.length) }, worker));
    NEWS_FEEDS.forEach((feed, i) => {
      const items = fetched[i];
      if (items instanceof Error) return void errors.push(`${feed.label}: ${errMsg(items)}`);
      if (!items.length) errors.push(`${feed.label}: feed rỗng hoặc sai định dạng`);
      for (const it of items) {
        if (it.publishedAt.getTime() > now.getTime() + DAY_MS) continue; // ngày "tương lai" vô lý
        const h = linkHash(it.link);
        const prev = byHash.get(h);
        if (prev) prev.categories.add(feed.code);
        else byHash.set(h, { ...it, categories: new Set([feed.code]) });
      }
    });
    let inserted = 0;
    const hashes = [...byHash.keys()];
    for (let i = 0; i < hashes.length; i += 200) {
      const chunk = hashes.slice(i, i + 200);
      const existing = await this.newsRepo.find({ where: { linkHash: In(chunk) }, select: ['id', 'linkHash', 'categories'] });
      const existingBy = new Map(existing.map((e) => [e.linkHash, e]));
      const rows = chunk.map((h) => {
        const it = byHash.get(h)!;
        const cats = new Set([...(existingBy.get(h)?.categories.split(',').filter(Boolean) ?? []), ...it.categories]);
        return {
          linkHash: h,
          title: it.title,
          link: it.link,
          imageUrl: it.imageUrl,
          author: it.author,
          categories: [...cats].join(',').slice(0, 200),
          source: 'investing_vn',
          publishedAt: it.publishedAt,
        };
      });
      inserted += rows.filter((r) => !existingBy.has(r.linkHash)).length;
      // KHÔNG dùng `repo.upsert()`: MySQL 8 (Aiven) không có INSERT ... RETURNING nên TypeORM đọc lại dòng vừa ghi theo
      // `insertId`; lô toàn bài ĐÃ CÓ -> insertId = 0 -> "Cannot update entity because entity id is not set in the
      // entity" (MariaDB local có RETURNING nên không lộ). `updateEntity(false)` bỏ bước đọc lại - không cần kết quả.
      await this.newsRepo
        .createQueryBuilder()
        .insert()
        .into(MarketNewsItem)
        .values(rows)
        .orUpdate(['title', 'link', 'image_url', 'author', 'categories', 'published_at'], ['link_hash'])
        .updateEntity(false)
        .execute();
    }
    const status = errors.length === 0 ? 'success' : errors.length < NEWS_FEEDS.length ? 'partial' : 'failed';
    return { status, affected: inserted, errors };
  }

  async syncCalendar(): Promise<TargetResult> {
    try {
      const rows = parseFfCalendar(await this.fetcher.json(FF_CALENDAR_URL));
      if (!rows.length) return { status: 'failed', affected: 0, errors: ['Feed lịch kinh tế rỗng - giữ nguyên dữ liệu cũ'] };
      const times = rows.map((r) => r.eventAt.getTime());
      const from = new Date(Math.min(...times));
      const to = new Date(Math.max(...times));
      // THAY THẾ cả khoảng feed bao phủ trong 1 transaction: FF hay dời giờ / đổi tên -> xoá rồi ghi lại, không để trùng.
      await this.eventRepo.manager.transaction(async (em) => {
        await em.delete(EconomicCalendarEvent, { eventAt: Between(from, to) });
        for (let i = 0; i < rows.length; i += 200) {
          // updateEntity(false): như tin tức - không đọc lại dòng vừa ghi (MySQL không có RETURNING).
          await em
            .createQueryBuilder()
            .insert()
            .into(EconomicCalendarEvent)
            .values(rows.slice(i, i + 200).map((r) => ({ ...r, source: 'forexfactory' })))
            .updateEntity(false)
            .execute();
        }
      });
      return { status: 'success', affected: rows.length, errors: [] };
    } catch (e) {
      return { status: 'failed', affected: 0, errors: [errMsg(e)] };
    }
  }

  async cleanup(now = new Date()): Promise<{ news: number; calendar: number }> {
    const [n, c] = await Promise.all([
      this.newsRepo.delete({ publishedAt: LessThan(new Date(now.getTime() - NEWS_RETENTION_DAYS * DAY_MS)) }),
      this.eventRepo.delete({ eventAt: LessThan(new Date(now.getTime() - CALENDAR_RETENTION_DAYS * DAY_MS)) }),
      // Nhật ký lượt đồng bộ (8 lượt / ngày x 2 đối tượng) - giữ 30 ngày.
      this.runRepo.delete({ job: CRON_JOB, startedAt: LessThan(new Date(now.getTime() - 30 * DAY_MS)) }),
    ]);
    return { news: n.affected ?? 0, calendar: c.affected ?? 0 };
  }

  private async isRunning(now = new Date()): Promise<boolean> {
    const running = await this.runRepo.findOne({
      where: { job: CRON_JOB, status: 'running' },
      order: { id: 'DESC' },
      select: ['id', 'startedAt'],
    });
    return !!running && now.getTime() - new Date(running.startedAt).getTime() < RUNNING_STALE_MS;
  }

  private async recordRun(target: SyncTarget, trigger: SyncTrigger, fn: () => Promise<TargetResult>): Promise<TargetResult> {
    const run = await this.runRepo.save(this.runRepo.create({ job: CRON_JOB, target, startedAt: new Date(), status: 'running', affected: 0, message: `trigger=${trigger}` }));
    let res: TargetResult;
    try {
      res = await fn();
    } catch (e) {
      res = { status: 'failed', affected: 0, errors: [errMsg(e)] };
    }
    if (res.errors.length) this.logger.warn(`[MarketNews] ${target} (${trigger}): ${res.errors.join(' | ')}`);
    await this.runRepo.update(run.id, {
      finishedAt: new Date(),
      status: res.status,
      affected: res.affected,
      message: [`trigger=${trigger}`, ...res.errors].join('\n').slice(0, 4000),
    });
    return res;
  }

  /**
   * Dự phòng khi cron không chạy: người xem mở trang mà lần THÀNH CÔNG gần nhất của tin đã cũ hơn 3 tiếng -> đồng bộ
   * NỀN (không chặn phản hồi). Lần thử gần nhất (kể cả lỗi) chưa quá 30 phút thì thôi, tránh dội nguồn khi nguồn chặn.
   */
  async refreshInBackgroundIfStale(now = new Date()): Promise<boolean> {
    const [lastAny, lastOk] = await Promise.all([this.lastRun('news'), this.lastRun('news', true)]);
    const staleOk = !lastOk || now.getTime() - new Date(lastOk.startedAt).getTime() > STALE_AFTER_MS;
    const retryOk = !lastAny || now.getTime() - new Date(lastAny.startedAt).getTime() > RETRY_AFTER_MS;
    if (!staleOk || !retryOk) return false;
    const job = this.syncAll('auto').then(
      () => undefined,
      (e) => this.logger.error(`[MarketNews] đồng bộ nền lỗi: ${errMsg(e)}`),
    );
    try {
      waitUntil(job);
    } catch {
      // Ngoài Vercel: promise vẫn chạy.
    }
    return true;
  }

  private async lastRun(target: SyncTarget, successOnly = false): Promise<LastRunInfo | null> {
    const row = await this.runRepo.findOne({
      where: { job: CRON_JOB, target, ...(successOnly ? { status: In(['success', 'partial']) } : {}) },
      order: { id: 'DESC' },
    });
    return row ? { status: row.status, startedAt: row.startedAt, finishedAt: row.finishedAt, affected: row.affected, message: row.message } : null;
  }

  async status() {
    const [news, newsOk, calendar, calendarOk] = await Promise.all([
      this.lastRun('news'),
      this.lastRun('news', true),
      this.lastRun('calendar'),
      this.lastRun('calendar', true),
    ]);
    return { news: { last: news, lastSuccess: newsOk }, calendar: { last: calendar, lastSuccess: calendarOk } };
  }

  // ───────────── Đọc ─────────────

  async listNews(query: { page?: number; limit?: number; category?: string; search?: string }) {
    const page = Math.max(1, query.page ?? 1);
    const limit = Math.min(100, Math.max(1, query.limit ?? 30));
    const qb = this.newsRepo.createQueryBuilder('n').orderBy('n.publishedAt', 'DESC').addOrderBy('n.id', 'DESC');
    if (query.category) qb.andWhere('FIND_IN_SET(:cat, n.categories) > 0', { cat: query.category });
    const search = query.search?.trim();
    if (search) qb.andWhere('n.title LIKE :q', { q: `%${search.replace(/[\\%_]/g, (c) => `\\${c}`)}%` });
    const [items, total] = await qb.skip((page - 1) * limit).take(limit).getManyAndCount();
    return {
      items: items.map((n) => ({
        id: n.id,
        title: n.title,
        link: n.link,
        imageUrl: n.imageUrl,
        author: n.author,
        categories: n.categories.split(',').filter(Boolean),
        publishedAt: n.publishedAt,
      })),
      total,
      page,
      limit,
      categories: NEWS_FEEDS.map((f) => ({ code: f.code, label: f.label })),
    };
  }

  async listCalendar(query: { from?: string; to?: string; impacts?: string[]; currencies?: string[] }, now = new Date()) {
    const from = query.from ? new Date(query.from) : startOfWeekVn(now);
    const to = query.to ? new Date(query.to) : new Date(from.getTime() + 7 * DAY_MS);
    const qb = this.eventRepo
      .createQueryBuilder('e')
      .where('e.eventAt >= :from AND e.eventAt < :to', { from, to })
      .orderBy('e.eventAt', 'ASC')
      .addOrderBy('e.id', 'ASC');
    if (query.impacts?.length) qb.andWhere('e.impact IN (:...impacts)', { impacts: query.impacts });
    if (query.currencies?.length) qb.andWhere('e.currency IN (:...cur)', { cur: query.currencies.map((c) => c.toUpperCase()) });
    const rows = await qb.take(1000).getMany();
    return {
      from,
      to,
      events: rows.map((e) => ({
        id: e.id,
        eventAt: e.eventAt,
        allDay: !!e.allDay,
        currency: e.currency,
        currencyLabel: CURRENCY_VI[e.currency] ?? e.currency,
        impact: e.impact,
        title: e.title,
        titleVi: e.titleVi,
        forecast: e.forecast,
        previous: e.previous,
        actual: e.actual,
      })),
    };
  }
}

function errMsg(e: unknown): string {
  if (!(e instanceof Error)) return String(e);
  if (e.name === 'TimeoutError') return 'quá thời gian chờ';
  // undici: "fetch failed" + nguyên nhân thật ở `cause` (ENOTFOUND, ECONNREFUSED, chứng chỉ...).
  const cause = (e as Error & { cause?: { code?: string; message?: string } }).cause;
  return cause ? `${e.message} (${cause.code ?? cause.message ?? 'không rõ'})` : e.message;
}
