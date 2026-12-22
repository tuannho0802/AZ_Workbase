import { onlyActiveHealth } from './fanpage-kpi-pages';
import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { Brackets, DataSource, EntityManager, In, IsNull, LessThan, MoreThanOrEqual, Not, Repository } from 'typeorm';
import { Fanpage } from '../../database/entities/fanpage.entity';
import { FanpageKpiDaily } from '../../database/entities/fanpage-kpi-daily.entity';
import { FanpageKpiClip } from '../../database/entities/fanpage-kpi-clip.entity';
import { FanpageKpiRunDetail } from '../../database/entities/fanpage-kpi-run-detail.entity';
import { buildFanpageExportBuffer } from '../fanpages/fanpage-export.excel';
import { buildKpiExportModel, exportDays, KPI_EXPORT_MAX_DAYS, KpiExportDay, kpiExportFilename, vnDateTime } from './fanpage-kpi-export';
import { FanpageKpiPageState } from '../../database/entities/fanpage-kpi-page-state.entity';
import { FanpageMetricSnapshot } from '../../database/entities/fanpage-metric-snapshot.entity';
import { groupRows, InsightClip, InsightPageInput, pageQuality, topClips } from './fanpage-kpi-insights';
import { classifyMissing, datesFromFirstReel, KpiExempt, pageLifecycle, STARTING_DAYS, toYmdStr } from './fanpage-kpi-page-states';
import { FanpageKpiBackup } from '../../database/entities/fanpage-kpi-backup.entity';
import { FanpagePost } from '../../database/entities/fanpage-post.entity';
import { FanpageActivityLog } from '../../database/entities/fanpage-activity-log.entity';
import { Setting } from '../../database/entities/setting.entity';
import { User } from '../../database/entities/user.entity';
import { isFacebookPageUrl, isFacebookShareUrl, postUrlKey } from '../fanpages/helpers/fanpage-url.helper';
import {
  BotFollowersDto,
  BotPageUrlDto,
  BotPostMetricsDto,
  IngestFanpageKpiDto,
  UpdateFanpageKpiSettingsDto,
} from './dto/fanpage-kpi.dto';
import {
  cleanWorkDays,
  FanpageKpiConfig,
  evaluateKpi,
  isKpiDay,
  kpiForPage,
  parseKpiConfig,
} from './fanpage-kpi-evaluate';
import { kpiDateOf, kpiWindow, previousDate, weekDates } from './fanpage-kpi-window';
import { assertDateStarted, assertFacebookPages, assertUniquePages, BotInputError } from './fanpage-kpi-bot-guards';

/** Lỗi dữ liệu bot gửi (fanpage-kpi-bot-guards) -> 400 kèm lý do. */
function botGuard(fn: () => void): void {
  try {
    fn();
  } catch (e) {
    if (e instanceof BotInputError) throw new BadRequestException(e.message);
    throw e;
  }
}
import { buildWeekly } from './fanpage-kpi-weekly';
import { FanpageKpiBotRun } from '../../database/entities/fanpage-kpi-bot-run.entity';
import { addDaysStr, buildTrend, dateRange, TREND_MAX_DAYS } from './fanpage-kpi-trend';
import { FollowerReview, recordHeldFollowers, reviewFollowers, saveFollowers } from './fanpage-kpi-followers';
import { emptyWatch, flagFromHistory, nextWatch, pageAgeDays, recheckReason, WatchRow } from './fanpage-kpi-follower-watch';
import { planCorrections, recomputeNewFollowers, resolvedWatch, VERIFY_WINDOW_DAYS } from './fanpage-kpi-follower-verify';
import { vnDateOf } from './fanpage-kpi-sync.plan';
import { FanpageFollowerWatch } from '../../database/entities/fanpage-follower-watch.entity';
import { applyKpiSync, KpiSyncResult, planPostMetrics, videoIdOf } from './fanpage-kpi-sync';
import { clipTotals, diffItemsByKind, diffUpdatesByKind, isClipMissingEngagement, KindTotals, KindUpdateCounts, kindTotals, KpiClipRow, mergeKpiClips } from './fanpage-kpi-clips';
import { backupRetentionDays, dailyToBackup, kpiDataChanged, parseBackupClips } from './fanpage-kpi-backups';

/** Ngày MySQL (chuỗi 'YYYY-MM-DD' hoặc Date theo cấu hình driver) -> 'YYYY-MM-DD'. */
function toYmd(v: string | Date | null | undefined): string | null {
  if (!v) return null;
  if (v instanceof Date) {
    const y = v.getFullYear();
    const m = String(v.getMonth() + 1).padStart(2, '0');
    const d = String(v.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
  return String(v).slice(0, 10);
}

export interface CoveragePage {
  id: number;
  name: string;
  /** Ngày KPI reel đầu tiên của Page (đã bỏ các ngày trước đó khỏi `missingDates`). */
  firstReelDate?: string | null;
  /** Số ngày đã chốt có số liệu trong khung. */
  haveDays: number;
  /** Ngày đã chốt còn THIẾU số liệu (cũ -> mới). */
  missingDates: string[];
}

/** Cộng dồn thống kê reel / bài viết của nhiều Page. */
const sumKind = (list: KindTotals[]): KindTotals =>
  list.reduce((a, t) => ({ count: a.count + t.count, views: a.views + t.views, likes: a.likes + t.likes, comments: a.comments + t.comments, shares: a.shares + t.shares }), {
    count: 0,
    views: 0,
    likes: 0,
    comments: 0,
    shares: 0,
  });

const EMPTY_SYNC: KpiSyncResult = { postsCreated: 0, postsUpdated: 0, postsSkipped: 0, followers: 'none' };
import {
  addIngest,
  parseRunDetails,
  RunIngestPage,
  RunPageSnapshot,
} from './fanpage-kpi-run-details';

export const KPI_SETTINGS_KEY = 'fanpage_kpi.config';

@Injectable()
export class FanpageKpiService {
  private readonly logger = new Logger(FanpageKpiService.name);

  constructor(
    @InjectRepository(Fanpage)
    private readonly fanpageRepo: Repository<Fanpage>,
    @InjectRepository(FanpageKpiDaily)
    private readonly dailyRepo: Repository<FanpageKpiDaily>,
    @InjectRepository(Setting)
    private readonly settingRepo: Repository<Setting>,
    @InjectRepository(User) private readonly userRepo: Repository<User>,
    @InjectDataSource() private readonly dataSource: DataSource,
  ) {}

  // ===== Sao lưu trước khi ghi đè (khôi phục khi bot quét lại sai) =====

  /** Bản sao lưu của 1 ngày KPI (mới nhất trước), kèm tên Page + tổng để so với số hiện tại. */
  async listBackups(date: string) {
    const rows = await this.dataSource.getRepository(FanpageKpiBackup).find({
      where: { reportDate: date },
      order: { createdAt: 'DESC', id: 'DESC' },
      take: 500,
    });
    const ids = [...new Set(rows.map((r) => r.fanpageId))];
    const pages = ids.length ? await this.fanpageRepo.find({ where: { id: In(ids) }, select: ['id', 'name'], withDeleted: true }) : [];
    const nameOf = new Map(pages.map((p) => [p.id, p.name]));
    const current = ids.length ? await this.dailyRepo.find({ where: { reportDate: date, fanpageId: In(ids) } }) : [];
    const curOf = new Map(current.map((d) => [d.fanpageId, d]));
    return {
      date,
      retentionDays: backupRetentionDays(),
      backups: rows.map((r) => {
        const d = JSON.parse(r.daily) as ReturnType<typeof dailyToBackup>;
        const cur = curOf.get(r.fanpageId);
        return {
          id: r.id,
          fanpageId: r.fanpageId,
          pageName: nameOf.get(r.fanpageId) ?? `Page ${r.fanpageId}`,
          reason: r.reason,
          runId: r.runId,
          createdAt: r.createdAt,
          backup: { clipCount: d.clipCount, totalViews: d.totalViews, totalLikes: d.totalLikes, totalComments: d.totalComments, totalShares: d.totalShares, followers: d.followers },
          current: cur
            ? { clipCount: cur.clipCount, totalViews: cur.totalViews, totalLikes: cur.totalLikes, totalComments: cur.totalComments, totalShares: cur.totalShares, followers: cur.followers }
            : null,
        };
      }),
    };
  }

  /**
   * Khôi phục 1 bản sao lưu: số liệu hiện tại của (Page, ngày) được sao lưu trước (lý do `restore`, khôi phục ngược lại
   * được), rồi ghi lại tổng + danh sách clip như lúc sao lưu. Không đụng bài đăng bên module Fanpage.
   */
  async restoreBackup(id: number, actorId?: number) {
    return this.dataSource.transaction(async (em) => {
      const b = await em.findOne(FanpageKpiBackup, { where: { id } });
      if (!b) throw new BadRequestException('Không tìm thấy bản sao lưu (có thể đã quá hạn giữ và bị dọn)');
      const snap = JSON.parse(b.daily) as ReturnType<typeof dailyToBackup>;
      const clips = parseBackupClips(b.clips);
      let daily = await em.findOne(FanpageKpiDaily, { where: { fanpageId: b.fanpageId, reportDate: b.reportDate } });
      if (daily) {
        const curClips: KpiClipRow[] = await em.find(FanpageKpiClip, {
          where: { dailyId: daily.id },
          select: ['kind', 'externalId', 'url', 'title', 'publishedAt', 'views', 'viewsText', 'likes', 'comments', 'shares'],
        });
        if (kpiDataChanged({ daily: dailyToBackup(daily), clips: curClips }, { daily: snap, clips }))
          await em.insert(FanpageKpiBackup, {
            fanpageId: b.fanpageId,
            reportDate: b.reportDate,
            reason: 'restore',
            runId: null,
            daily: JSON.stringify(dailyToBackup(daily)),
            clips: JSON.stringify(curClips),
          });
      } else daily = em.create(FanpageKpiDaily, { fanpageId: b.fanpageId, reportDate: b.reportDate });
      Object.assign(daily, {
        ...clipTotals(clips),
        followers: snap.followers,
        newFollowers: snap.newFollowers,
        isFinal: snap.isFinal,
        scannedAt: snap.scannedAt ? new Date(snap.scannedAt) : new Date(),
      });
      daily = await em.save(FanpageKpiDaily, daily);
      const dailyId = daily.id;
      await em.delete(FanpageKpiClip, { dailyId });
      if (clips.length) await em.insert(FanpageKpiClip, clips.map((c) => ({ ...c, dailyId })));
      this.logger.log(`Khôi phục KPI Page ${b.fanpageId} ngày ${b.reportDate} từ bản sao lưu #${b.id} (user ${actorId ?? '?'}): ${clips.length} clip`);
      return { restored: true, fanpageId: b.fanpageId, date: b.reportDate, clipCount: daily.clipCount, postCount: daily.postCount, totalViews: daily.totalViews };
    });
  }

  /** Dọn bản sao lưu quá `FANPAGE_KPI_BACKUP_DAYS` ngày (cron hằng ngày). */
  async cleanupBackups(now = new Date()) {
    const days = backupRetentionDays();
    const cutoff = new Date(now.getTime() - days * 86_400_000);
    try {
      const r = await this.dataSource.getRepository(FanpageKpiBackup).delete({ createdAt: LessThan(cutoff) });
      return { backupsDeleted: r.affected ?? 0, backupRetentionDays: days };
    } catch (e) {
      this.logger.warn(`Dọn bản sao lưu KPI lỗi: ${(e as Error).message}`);
      return { backupsDeleted: 0, backupRetentionDays: days };
    }
  }

  /**
   * Page Facebook đang hoạt động - danh sách bot cần quét + nguồn của báo cáo / xu hướng / cài đặt KPI:
   * chưa lưu trữ VÀ tình trạng không thuộc loại "Ngưng hoạt động" (vd "Đã bỏ") - xem `onlyActiveHealth`.
   */
  private facebookPagesQuery() {
    const qb = this.fanpageRepo
      .createQueryBuilder('f')
      .leftJoin('f.platform', 'p')
      .where('f.archived_at IS NULL')
      .andWhere(
        new Brackets((qb) =>
          qb
            .where('LOWER(p.name) LIKE :fb', { fb: '%facebook%' })
            .orWhere('LOWER(f.url) LIKE :fbUrl', { fbUrl: '%facebook.com%' })
            .orWhere('LOWER(f.url) LIKE :fbShort', { fbShort: '%fb.com%' })
            // Link rút gọn fb.me (bot v1.2.0 tự mở ra link Page thật rồi sửa lại).
            .orWhere('LOWER(f.url) LIKE :fbMe', { fbMe: '%fb.me/%' }),
        ),
      );
    return onlyActiveHealth(qb);
  }

  /** Id các Page bot cần quét (gửi kèm heartbeat để bot phát hiện Page mới). */
  async botPageIds(): Promise<number[]> {
    const rows = await this.facebookPagesQuery().select(['f.id']).orderBy('f.id', 'ASC').getMany();
    return rows.map((r) => r.id);
  }

  /**
   * Đồng bộ Page với bot (kèm heartbeat): id các Page cần quét + NGÀY KPI GẦN NHẤT đã có số liệu của từng Page (null = chưa
   * có ngày nào). Bot dùng để kéo số liệu những ngày gần nhất cho Page mới thêm / Page còn thiếu, cho đủ như các Page cũ.
   */
  async botPagesSync(): Promise<{ count: number; ids: number[]; lastDates: Record<string, string | null> }> {
    const ids = await this.botPageIds();
    const lastDates = await this.lastDatesOf(ids);
    return { count: ids.length, ids, lastDates };
  }

  /** Ngày KPI gần nhất có số liệu của từng Page (null = chưa có ngày nào). */
  async lastDatesOf(ids: number[]): Promise<Record<string, string | null>> {
    const lastDates: Record<string, string | null> = Object.fromEntries(ids.map((id) => [String(id), null]));
    if (!ids.length) return lastDates;
    const rows = await this.dailyRepo
      .createQueryBuilder('d')
      .select('d.fanpage_id', 'fanpageId')
      .addSelect('MAX(d.report_date)', 'lastDate')
      .where('d.fanpage_id IN (:...ids)', { ids })
      .groupBy('d.fanpage_id')
      .getRawMany<{ fanpageId: number | string; lastDate: string | Date | null }>();
    for (const r of rows) lastDates[String(r.fanpageId)] = toYmd(r.lastDate);
    return lastDates;
  }

  /**
   * ĐỘ PHỦ số liệu ĐÃ CHỐT của từng Page trong khung [anchor, end] (bot v1.0.6 + cảnh báo trên web):
   *  - anchor = `from` hoặc ngày đã chốt CŨ NHẤT trong Workbase (mọi Page đang quét) - mốc để Page mới / Page lỡ quét được kéo
   *    bù cho khớp với các Page cũ; end = `to` hoặc ngày đã chốt MỚI NHẤT. Khung dài quá `maxDays` -> giữ `maxDays` ngày gần `end`.
   *  - Trả các Page còn THIẾU ngày (không có số liệu đã chốt) + danh sách ngày thiếu (cũ -> mới).
   */
  /**
   * Dấu từng Page (Page mới chưa có reel / ngày reel đầu tiên). Bảng chưa migrate / lỗi -> rỗng (coi như chưa đánh dấu).
   */
  async pageStates(ids: number[]): Promise<Map<number, FanpageKpiPageState>> {
    if (!ids.length) return new Map();
    try {
      const rows = await this.dataSource.getRepository(FanpageKpiPageState).find({ where: { fanpageId: In(ids) } });
      return new Map(rows.map((r) => [Number(r.fanpageId), r]));
    } catch {
      return new Map();
    }
  }

  async coverage(opts: { from?: string; to?: string; maxDays?: number } = {}) {
    const maxDays = Math.min(Math.max(Math.floor(opts.maxDays ?? 60), 1), 366);
    const allPages = await this.facebookPagesQuery().select(['f.id', 'f.name']).orderBy('f.id', 'ASC').getMany();
    // Page mới chưa có reel nào: không tính "thiếu ngày", bot không kéo bù (lượt tối tự kiểm tra lại).
    const states = await this.pageStates(allPages.map((p) => p.id));
    const noReels = allPages
      .filter((p) => states.get(p.id)?.noReelsAt)
      .map((p) => ({ id: p.id, name: p.name, since: states.get(p.id)!.noReelsAt!, checkedAt: states.get(p.id)!.checkedAt }));
    // Page "Nghi bị ẩn / đổi link": tạm KHÔNG tính thiếu, không kéo bù (bot không thấy video nào - cần người kiểm tra).
    const suspectHidden = allPages
      .filter((p) => states.get(p.id)?.suspectHiddenAt && !states.get(p.id)?.noReelsAt)
      .map((p) => ({ id: p.id, name: p.name, since: states.get(p.id)!.suspectHiddenAt!, checkedAt: states.get(p.id)!.checkedAt }));
    const pages = allPages.filter((p) => !states.get(p.id)?.noReelsAt && !states.get(p.id)?.suspectHiddenAt);
    const ids = pages.map((p) => p.id);
    const empty = { anchor: null as string | null, end: null as string | null, days: 0, total: allPages.length, pages: [] as CoveragePage[], noReels, suspectHidden };
    if (!ids.length) return empty;
    let anchor = opts.from ?? null;
    let end = opts.to ?? null;
    if (!anchor || !end) {
      const agg = await this.dailyRepo
        .createQueryBuilder('d')
        .select('MIN(d.report_date)', 'first')
        .addSelect('MAX(d.report_date)', 'last')
        .where('d.is_final = 1')
        .andWhere('d.fanpage_id IN (:...ids)', { ids })
        .getRawOne<{ first: string | Date | null; last: string | Date | null }>();
      anchor = anchor ?? toYmd(agg?.first ?? null);
      end = end ?? toYmd(agg?.last ?? null);
    }
    if (!anchor || !end || anchor > end) return { ...empty, anchor, end };
    const all: string[] = [];
    for (let d = anchor; d <= end && all.length < 1000; d = addDaysStr(d, 1)) all.push(d);
    const window = all.slice(-maxDays);
    const [from, to] = [window[0], window[window.length - 1]];
    const rows = await this.dailyRepo
      .createQueryBuilder('d')
      .select('d.fanpage_id', 'fanpageId')
      .addSelect('d.report_date', 'date')
      .where('d.is_final = 1')
      .andWhere('d.fanpage_id IN (:...ids)', { ids })
      .andWhere('d.report_date BETWEEN :from AND :to', { from, to })
      .getRawMany<{ fanpageId: number | string; date: string | Date }>();
    const have = new Map<number, Set<string>>();
    for (const r of rows) {
      const id = Number(r.fanpageId);
      if (!have.has(id)) have.set(id, new Set());
      have.get(id)!.add(toYmd(r.date)!);
    }
    const out: CoveragePage[] = [];
    for (const p of pages) {
      const got = have.get(p.id) ?? new Set<string>();
      const st = states.get(p.id);
      // Ngày trước reel đầu tiên của Page không thể có số liệu -> không tính thiếu, không kéo bù.
      const missingDates = datesFromFirstReel(window.filter((d) => !got.has(d)), st);
      const firstReelDate = toYmdStr(st?.firstReelDate ?? null);
      if (missingDates.length) out.push({ id: p.id, name: p.name, haveDays: got.size, missingDates, ...(firstReelDate ? { firstReelDate } : {}) });
    }
    return { anchor: from, end: to, days: window.length, total: allPages.length, pages: out, noReels, suspectHidden };
  }

  /** Page còn thiếu ngày đã chốt so với khung chung (mốc = ngày cũ nhất trong Workbase, tối đa 60 ngày) - cảnh báo trên web. */
  /** Ngày KPI sớm nhất có ít nhất 1 clip của từng Page (cả lịch sử) - để nhận ra Page mới / reel đầu tiên mới hơn lịch sử chung. */
  async firstClipDates(ids: number[]): Promise<Map<number, string>> {
    const range = await this.clipDateRange(ids);
    return new Map([...range].map(([id, r]) => [id, r.first]));
  }

  /** Ngày KPI đầu tiên / gần nhất có ít nhất 1 clip của từng Page (cả lịch sử) - cho trạng thái vòng đời Page. */
  async clipDateRange(ids: number[]): Promise<Map<number, { first: string; last: string }>> {
    if (!ids.length) return new Map();
    const rows = await this.dailyRepo
      .createQueryBuilder('d')
      .select('d.fanpage_id', 'fanpageId')
      .addSelect('MIN(d.report_date)', 'first')
      .addSelect('MAX(d.report_date)', 'last')
      .where('d.clip_count > 0')
      .andWhere('d.fanpage_id IN (:...ids)', { ids })
      .groupBy('d.fanpage_id')
      .getRawMany<{ fanpageId: number | string; first: string | Date; last: string | Date }>();
    return new Map(rows.map((r) => [Number(r.fanpageId), { first: toYmd(r.first)!, last: toYmd(r.last)! }]));
  }

  /** Trạng thái vòng đời của các Page (xem `pageLifecycle`). Lỗi đọc -> rỗng. */
  async lifecycles(ids: number[]) {
    const out = new Map<number, NonNullable<ReturnType<typeof pageLifecycle>>>();
    if (!ids.length) return out;
    const [states, range] = await Promise.all([this.pageStates(ids), this.clipDateRange(ids).catch(() => new Map<number, { first: string; last: string }>())]);
    const today = kpiDateOf(new Date());
    for (const id of ids) {
      const lc = pageLifecycle({ state: states.get(id), firstClipDate: range.get(id)?.first, lastClipDate: range.get(id)?.last }, today);
      if (lc) out.set(id, lc);
    }
    return out;
  }

  /**
   * Page còn thiếu ngày đã chốt (mốc = ngày cũ nhất trong Workbase, tối đa 60 ngày), ĐÃ PHÂN LOẠI để web không báo nhiễu:
   *  - `gap`: thiếu thật (Page đã có clip mà lỡ ngày) -> cảnh báo; `new_page`: Page mới / reel đầu tiên mới hơn lịch sử chung;
   *  - `stuck` chỉ khi bot báo lỗi Page đó trong 24 giờ qua (kèm lý do). Page chưa có reel nào: danh sách `noReels` riêng.
   */
  async pagesMissingData() {
    const cov = await this.coverage({ maxDays: 60 });
    const ids = cov.pages.map((p) => p.id);
    const [states, firstClips] = await Promise.all([
      this.pageStates(ids),
      this.firstClipDates(ids).catch(() => new Map<number, string>()),
    ]);
    const now = new Date();
    const missing = cov.pages.map((p) => {
      const c = classifyMissing({ haveDays: p.haveDays, missingDates: p.missingDates, firstClipDate: firstClips.get(p.id) ?? null }, states.get(p.id), now);
      return {
        id: p.id,
        name: p.name,
        lastDate: null as string | null,
        haveDays: p.haveDays,
        missingDays: p.missingDates.length,
        firstMissing: p.missingDates[0] ?? null,
        lastMissing: p.missingDates[p.missingDates.length - 1] ?? null,
        missingDates: p.missingDates,
        ...(p.firstReelDate ? { firstReelDate: p.firstReelDate } : {}),
        ...c,
      };
    });
    return {
      reference: cov.end,
      anchor: cov.anchor,
      days: cov.days,
      total: cov.total,
      missing,
      /** Đếm theo loại - web chỉ cảnh báo khi có `gaps` / `stuck`. */
      counts: {
        gaps: missing.filter((m) => m.category === 'gap').length,
        newPages: missing.filter((m) => m.category === 'new_page').length,
        stuck: missing.filter((m) => m.status === 'stuck').length,
        noReels: cov.noReels.length,
        suspectHidden: cov.suspectHidden.length,
      },
      /** Page mới chưa có reel nào (bot bỏ qua kéo bù, lượt tối kiểm tra lại). */
      noReels: cov.noReels,
      /** Page "Nghi bị ẩn / đổi link" (có clip gần đây mà bot không thấy video nào nhiều lượt). */
      suspectHidden: cov.suspectHidden,
    };
  }


  /**
   * v1.2.1 - PAGE NÀO ĐÃ CÓ SỐ LIỆU CHỐT cho từng ngày KPI (bot hỏi trước khi quét để KHÔNG quét lại Page đã đủ; web hỏi trước
   * khi "Quét lại ngày" để hỏi Ghi đè / Bổ sung). final = đã chốt (quét sau khi hết khung giờ ngày đó), provisional = mới tạm tính.
   */
  async finalStatus(dates: string[]): Promise<Record<string, { final: number[]; provisional: number[]; lastScannedAt: string | null }>> {
    const list = [...new Set(dates.filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)))].sort().slice(-31);
    const out: Record<string, { final: number[]; provisional: number[]; lastScannedAt: string | null }> = Object.fromEntries(
      list.map((d) => [d, { final: [], provisional: [], lastScannedAt: null }]),
    );
    if (!list.length) return out;
    const rows = await this.dailyRepo
      .createQueryBuilder('d')
      .select('d.fanpage_id', 'fanpageId')
      .addSelect('d.report_date', 'reportDate')
      .addSelect('d.is_final', 'isFinal')
      .addSelect('d.scanned_at', 'scannedAt')
      .where('d.report_date IN (:...list)', { list })
      .getRawMany<{ fanpageId: number | string; reportDate: string | Date; isFinal: number | string | boolean; scannedAt: Date | string | null }>();
    for (const r of rows) {
      const d = toYmd(r.reportDate);
      const slot = d ? out[d] : undefined;
      if (!slot) continue;
      const final = r.isFinal === true || Number(r.isFinal) === 1;
      (final ? slot.final : slot.provisional).push(Number(r.fanpageId));
      const at = r.scannedAt ? new Date(r.scannedAt).toISOString() : null;
      if (at && (!slot.lastScannedAt || at > slot.lastScannedAt)) slot.lastScannedAt = at;
    }
    return out;
  }

  async listPagesForBot() {
    const pages = await this.facebookPagesQuery()
      .select(['f.id', 'f.name', 'f.url'])
      .orderBy('f.id', 'ASC')
      .getMany();
    // Kèm ngày gần nhất có số liệu từng Page: bot dùng để nhận ra Page mới / còn thiếu ngày cả khi không có danh sách
    // kèm heartbeat (bot liên lạc kiểu tắt / backend vừa deploy). Lỗi đọc ngày không làm hỏng danh sách Page.
    const lastDates = await this.lastDatesOf(pages.map((p) => p.id)).catch(() => null);
    // Dấu Page (bot v1.0.7): chưa có reel -> lượt sáng / kéo bù bỏ qua; ngày reel đầu tiên -> không gửi ngày trước đó.
    const states = await this.pageStates(pages.map((p) => p.id));
    // Cờ Nghi ngờ follower (bot v1.1.0 hiện thẻ "Nghi ngờ" + quét Page đó = xác minh & ghi đè). Lỗi -> không kèm cờ.
    const watches = await this.followerWatches(pages.map((p) => p.id)).catch(() => new Map<number, WatchRow>());
    return {
      pages: pages.map((p) => {
        const st = states.get(p.id);
        const w = watches.get(p.id);
        const first = toYmdStr(st?.firstReelDate ?? null);
        return {
          id: p.id,
          name: p.name,
          url: p.url,
          ...(lastDates ? { lastDate: lastDates[String(p.id)] ?? null } : {}),
          // Chưa có reel / nghi bị ẩn: bot bỏ qua lượt sáng + kéo bù (lượt tối kiểm tra lại).
          ...(st?.noReelsAt || st?.suspectHiddenAt ? { noReels: true } : {}),
          ...(first ? { firstReelDate: first } : {}),
          ...(w?.flag ? { flag: w.flag, flagFrom: w.flagFrom, flagTo: w.flagTo } : {}),
        };
      }),
    };
  }

  async ingest(dto: IngestFanpageKpiDto) {
    const { start, end } = kpiWindow(dto.date);
    const now = new Date();
    if (start.getTime() > now.getTime())
      throw new BadRequestException('Ngày KPI chưa bắt đầu');
    // Chỉ CHỐT khi khung ngày đã kết thúc (9:00 hôm sau): quét sớm hơn (vd lượt sáng đặt trước 9:00) luôn là tạm tính,
    // kể cả khi bot gửi isFinal=true - tránh chốt thiếu các bài đăng từ lúc quét tới 9:00.
    const isFinal = now.getTime() >= end.getTime() ? (dto.isFinal ?? true) : false;
    const mode = dto.mode ?? 'replace';
    botGuard(() => assertUniquePages(dto.pages));

    const ids = [...new Set(dto.pages.map((p) => p.fanpageId))];
    const known = ids.length
      ? await this.fanpageRepo.find({
          where: { id: In(ids), archivedAt: IsNull() },
          select: { id: true, name: true, url: true, platform: { id: true, name: true } },
          relations: { platform: true },
        })
      : [];
    const nameById = new Map(known.map((f) => [f.id, f.name]));
    const knownIds = new Set(known.map((f) => f.id));
    const unknown = ids.filter((id) => !knownIds.has(id));
    if (unknown.length)
      throw new BadRequestException(
        `Không tìm thấy Page id: ${unknown.join(', ')}`,
      );
    // Page TikTok / YouTube / Zalo...: bot không quét -> không nhận (trước đây vẫn tạo dòng 0 clip cho Page đó).
    botGuard(() => assertFacebookPages(known.map((f) => ({ id: f.id, name: f.name, url: f.url, platformName: f.platform?.name ?? null }))));

    const prevDate = previousDate(dto.date);
    const result: {
      fanpageId: number;
      clips: number;
      skippedOutsideWindow: number;
      /** Đã đồng bộ sang module Fanpage (bài đăng + follower + nhật ký). */
      sync: KpiSyncResult;
      /** true = bot gửi 0 clip đè lên ngày đang có clip -> GIỮ NGUYÊN số liệu cũ (không ghi). */
      keptExisting?: boolean;
      /** Bot v1.2.0 (Tổng kết tuần): reel / bài viết gửi lên lần này là mới, được cập nhật số liệu hay không đổi. */
      updates?: { clips: KindUpdateCounts; posts: KindUpdateCounts };
    }[] = [];

    const logPages: RunIngestPage[] = [];
    let backedUp = 0;
    await this.dataSource.transaction(async (em) => {
      // Khoá các Page (id tăng dần, tránh deadlock) TRƯỚC mọi câu đọc: 2 lần gửi cùng Page chạy song song (bot gửi lại sau
      // timeout khi lần đầu vẫn đang ghi, 2 lượt quét chồng nhau) phải chạy LẦN LƯỢT. Không khoá -> lần sau đọc snapshot cũ:
      // tạo trùng bài đăng bên module Fanpage, lỗi trùng khoá (Page, ngày) khi cả 2 cùng tạo dòng mới.
      if (ids.length)
        await em.find(Fanpage, {
          where: { id: In(ids) },
          select: { id: true },
          order: { id: 'ASC' },
          lock: { mode: 'pessimistic_write' },
        });
      for (const page of dto.pages) {
        const seen = new Set<string>();
        const clips = page.clips.filter((c) => {
          const t = new Date(c.publishedAt).getTime();
          if (
            t < start.getTime() ||
            t >= end.getTime() ||
            seen.has(c.externalId)
          )
            return false;
          seen.add(c.externalId);
          return true;
        });
        const prev = await em.findOne(FanpageKpiDaily, {
          where: { fanpageId: page.fanpageId, reportDate: prevDate },
        });
        let daily = await em.findOne(FanpageKpiDaily, {
          where: { fanpageId: page.fanpageId, reportDate: dto.date },
        });
        // Bot không gửi follower (ngày không phải mới nhất trong lượt, quét bù...) -> giữ số đã có, không xoá về trống.
        // Follower nhảy vọt so với mốc gần nhất (sự cố 08/12/2026: 0 -> 1.600) -> chưa ghi, chờ lần quét sau xác nhận.
        const review = mode !== 'merge' && page.followers != null ? await reviewFollowers(em, page.fanpageId, page.followers, now) : null;
        const followersHeld = !!review && !review.accept;
        const readFollowers = followersHeld ? null : (page.followers ?? null);
        const followers = readFollowers ?? daily?.followers ?? null;
        const newFollowers =
          followers != null && prev?.followers != null
            ? followers - prev.followers
            : null;
        // Chụp số liệu TRƯỚC lượt này (cho "Chi tiết" lượt quét): tổng + danh sách clip cũ để biết clip mới/mất.
        const snap = (x: FanpageKpiDaily): RunPageSnapshot => ({
          clipCount: x.clipCount,
          postCount: x.postCount ?? 0,
          totalViews: x.totalViews,
          totalLikes: x.totalLikes,
          totalComments: x.totalComments,
          totalShares: x.totalShares,
          followers: x.followers,
        });
        const before = daily ? snap(daily) : null;
        const beforeClips: KpiClipRow[] = daily
          ? await em.find(FanpageKpiClip, {
              where: { dailyId: daily.id },
              select: ['kind', 'externalId', 'url', 'title', 'publishedAt', 'views', 'viewsText', 'likes', 'comments', 'shares'],
            })
          : [];
        // CHẶN GHI 0 (sự cố 07/12/2026): bot gửi 0 clip ở chế độ replace trong khi ngày đó đang có clip -> gần như chắc
        // chắn bot không đọc được Facebook (đăng xuất / bị chặn), không phải Page mất hết clip. Giữ nguyên số liệu cũ,
        // ghi nhận vào "Chi tiết". Muốn xoá thật thì bot gửi `allowEmpty: true`.
        if (mode === 'replace' && !clips.length && beforeClips.length && !dto.allowEmpty && daily && before) {
          result.push({ fanpageId: page.fanpageId, clips: beforeClips.length, skippedOutsideWindow: page.clips.length, sync: EMPTY_SYNC, keptExisting: true });
          logPages.push({
            fanpageId: page.fanpageId,
            pageName: nameById.get(page.fanpageId) ?? `Page ${page.fanpageId}`,
            before,
            after: before,
            newFollowers: daily.newFollowers ?? null,
            clipsAdded: 0,
            clipsRemoved: 0,
            postsAdded: 0,
            postsRemoved: 0,
            skippedOutsideWindow: page.clips.length,
            sync: EMPTY_SYNC,
            keptExisting: true,
          });
          continue;
        }
        if (review) await this.trackFollowers(em, page.fanpageId, now, { reading: page.followers!, review });
        if (followersHeld) await recordHeldFollowers(em, page.fanpageId, page.followers!, review!, now);
        // replace: danh sách gửi lên = toàn bộ clip ngày đó; merge (quét bù): chỉ cập nhật / thêm clip gửi lên.
        const merged = mergeKpiClips(beforeClips, clips, mode);
        // SAO LƯU trước khi ghi đè (chỉ khi số liệu thật sự đổi) -> khôi phục được nếu lượt quét này đọc sai.
        const beforeBackup = daily ? dailyToBackup(daily) : null;
        if (!daily)
          daily = em.create(FanpageKpiDaily, {
            fanpageId: page.fanpageId,
            reportDate: dto.date,
          });
        Object.assign(daily, {
          ...clipTotals(merged.clips),
          followers,
          newFollowers,
          isFinal,
          scannedAt: now,
        });
        daily = await em.save(FanpageKpiDaily, daily);
        if (beforeBackup && kpiDataChanged({ daily: beforeBackup, clips: beforeClips }, { daily: dailyToBackup(daily), clips: merged.clips })) {
          // Phụ trợ: lỗi (vd chưa chạy migration bảng sao lưu) KHÔNG được làm hỏng lần gửi số liệu.
          try {
            await em.insert(FanpageKpiBackup, {
              fanpageId: page.fanpageId,
              reportDate: dto.date,
              reason: mode,
              runId: dto.runId ?? null,
              daily: JSON.stringify(beforeBackup),
              clips: JSON.stringify(beforeClips),
            });
            backedUp++;
          } catch (e) {
            this.logger.warn(`Không sao lưu được số liệu KPI Page ${page.fanpageId} ngày ${dto.date}: ${(e as Error).message}`);
          }
        }

        // Ghi lại toàn bộ clip của (Page, ngày) theo danh sách đã gộp -> gửi lại không bị nhân đôi.
        await em.delete(FanpageKpiClip, { dailyId: daily.id });
        if (merged.clips.length) {
          await em.insert(
            FanpageKpiClip,
            merged.clips.map((c) => ({ ...c, dailyId: daily!.id })),
          );
        }
        // Liên kết sang Fanpage: clip -> bài đăng (bài nhập tay cũ: chỉ cập nhật số liệu), follower -> Số liệu,
        // ghi Nhật ký cập nhật (nguồn: bot). Quét bù chỉ đồng bộ các clip vừa đọc lại; không đụng follower.
        const sync = await applyKpiSync(em, {
          fanpageId: page.fanpageId,
          reportDate: dto.date,
          isFinal,
          // Bài viết (kind = 'post') chỉ nằm trong báo cáo KPI, KHÔNG tạo / sửa bài đăng reel của module Fanpage.
          clips: merged.touched.filter((c) => c.kind !== 'post').map((c) => ({ ...c, publishedAt: c.publishedAt.toISOString() })),
          postsSeen: merged.touched.filter((c) => c.kind === 'post').length,
          followers: mode === 'merge' ? null : readFollowers,
          followersHeld,
          scannedAt: now,
        });
        const updates = diffUpdatesByKind(beforeClips, merged.touched);
        result.push({
          fanpageId: page.fanpageId,
          clips: merged.clips.length,
          skippedOutsideWindow: page.clips.length - clips.length,
          sync,
          updates,
        });
        const diff = diffItemsByKind(beforeClips, merged.clips);
        logPages.push({
          fanpageId: page.fanpageId,
          pageName: nameById.get(page.fanpageId) ?? `Page ${page.fanpageId}`,
          before,
          after: snap(daily),
          newFollowers,
          clipsAdded: diff.clipsAdded,
          clipsRemoved: diff.clipsRemoved,
          postsAdded: diff.postsAdded,
          postsRemoved: diff.postsRemoved,
          skippedOutsideWindow: page.clips.length - clips.length,
          sync,
          updates,
          ...(mode === 'merge' ? { merged: true } : {}),
        });
      }

      // Bot gửi kèm `runId` -> ghi vào "Chi tiết" của lượt quét đó (khoá dòng để các lần gửi cùng lượt không ghi đè nhau).
      // Chỉ là phụ trợ: lỗi (vd chưa chạy migration bảng chi tiết) KHÔNG được làm hỏng lần gửi số liệu (MySQL giữ transaction).
      if (dto.runId) {
        try {
          await em.query(
            'INSERT INTO fanpage_kpi_run_details (run_id, details) VALUES (?, ?) ON DUPLICATE KEY UPDATE run_id = run_id',
            [dto.runId, '{}'],
          );
          const row = await em.findOne(FanpageKpiRunDetail, {
            where: { runId: dto.runId },
            lock: { mode: 'pessimistic_write' },
          });
          const details = addIngest(parseRunDetails(row?.details), {
            date: dto.date,
            isFinal,
            at: now.toISOString(),
            pages: logPages,
          });
          await em.update(
            FanpageKpiRunDetail,
            { runId: dto.runId },
            { details: JSON.stringify(details) },
          );
        } catch (err) {
          this.logger.warn(
            `Không ghi được chi tiết lượt quét ${dto.runId}: ${err instanceof Error ? err.message : String(err)}`,
          );
        }
      }
    });

    return { date: dto.date, isFinal, mode, window: { start, end }, pages: result, backedUp };
  }

  /** Bài đăng (module Fanpage) có ngày đăng = `date` và link reel/video, theo Page. Dùng cho phát hiện thiếu số liệu + quét bù. */
  private async reelPostsOn(date: string, fanpageIds: number[]) {
    if (!fanpageIds.length) return [];
    const posts = await this.dataSource.getRepository(FanpagePost).find({
      where: { fanpageId: In(fanpageIds), postedDate: date },
      select: ['id', 'fanpageId', 'url', 'title', 'externalId', 'views', 'likes', 'comments', 'shares', 'source'],
      order: { id: 'ASC' },
    });
    return posts
      .map((p) => ({ post: p, videoId: p.externalId || videoIdOf(p.url) }))
      .filter((x): x is { post: FanpagePost; videoId: string } => !!x.videoId);
  }

  /**
   * QUÉT BÙ (bot): các reel cần đọc lại số liệu của 1 ngày KPI - mọi clip đã có của ngày + bài đăng có ngày đăng = ngày đó
   * (link reel/video, kể cả bài nhập tay) chưa nằm trong danh sách clip. `missing` = mục đang thiếu số liệu (chưa có số chia sẻ).
   * Bot đọc lại TẤT CẢ (không chỉ mục thiếu) để cập nhật cả reel đã thay đổi số.
   */
  async backfillTargets(date: string) {
    botGuard(() => assertDateStarted(date));
    const pages = await this.facebookPagesQuery().select(['f.id', 'f.name', 'f.url']).orderBy('f.id', 'ASC').getMany();
    const ids = pages.map((p) => p.id);
    const dailies = ids.length
      ? await this.dailyRepo.find({
          where: { reportDate: date, fanpageId: In(ids) },
          relations: { clips: true },
          order: { clips: { publishedAt: 'ASC' } },
        })
      : [];
    const dailyByPage = new Map(dailies.map((d) => [d.fanpageId, d]));
    const posts = await this.reelPostsOn(date, ids);
    let missing = 0;
    const out = pages.map((p) => {
      // Quét bù chỉ mở reel -> bỏ bài viết (kind = 'post').
      const clips = (dailyByPage.get(p.id)?.clips ?? []).filter((c) => c.kind !== 'post');
      const seen = new Set(clips.map((c) => c.externalId));
      const items: Array<Record<string, unknown>> = clips.map((c) => {
        const m = isClipMissingEngagement(c);
        if (m) missing++;
        return {
          externalId: c.externalId,
          url: c.url,
          title: c.title,
          publishedAt: c.publishedAt,
          views: c.views,
          viewsText: c.viewsText,
          likes: c.likes,
          comments: c.comments,
          missing: m,
        };
      });
      for (const { post, videoId } of posts.filter((x) => x.post.fanpageId === p.id)) {
        if (seen.has(videoId)) continue;
        seen.add(videoId);
        const m = post.shares == null;
        if (m) missing++;
        items.push({
          externalId: videoId,
          postId: post.id,
          url: post.url,
          title: post.title,
          views: post.views,
          likes: post.likes,
          comments: post.comments,
          missing: m,
        });
      }
      return { fanpageId: p.id, name: p.name, url: p.url, items };
    });
    return { date, missing, pages: out };
  }

  /**
   * Bot: CHỈ cập nhật follower / ngày tạo Page (Page không có reel, hoặc kiểm tra lại lúc rảnh), không đụng số liệu clip.
   * `recheck` = lượt kiểm tra lại -> ghi mốc đã kiểm tra.
   */
  async applyFollowers(dto: BotFollowersDto) {
    const page = await this.fanpageRepo.findOne({ where: { id: dto.fanpageId, archivedAt: IsNull() }, select: ['id'] });
    if (!page) throw new BadRequestException(`Không tìm thấy Page id: ${dto.fanpageId}`);
    const now = new Date();
    // Xác minh (bot v1.1.0): lấy trạng thái cờ TRƯỚC (kể cả cờ suy ra từ lịch sử) để biết số bị nghi cần sửa.
    const before = dto.verify ? ((await this.followerWatches([dto.fanpageId])).get(dto.fanpageId) ?? null) : null;
    return this.dataSource.transaction(async (em) => {
      if (dto.verify) return this.applyVerifiedFollowers(em, dto, before, now);
      const reading = dto.followers ?? null;
      const review = reading != null ? await reviewFollowers(em, dto.fanpageId, reading, now) : null;
      let followers: 'none' | 'held' | 'saved' | 'skipped_manual' = 'none';
      if (review && !review.accept) {
        await recordHeldFollowers(em, dto.fanpageId, reading!, review, now);
        followers = 'held';
      } else if (review) followers = (await saveFollowers(em, dto.fanpageId, reading!, now)).result;
      const w = await this.trackFollowers(em, dto.fanpageId, now, { reading, review, pageCreatedDate: dto.pageCreatedDate, checked: dto.recheck });
      return { followers, flagged: !!w?.flag };
    });
  }

  /**
   * XÁC MINH + QUÉT ĐÈ (bot v1.1.0, người quản lý bấm "Xác minh & quét đè"): số follower bot đọc 2 lần được coi là ĐÚNG ->
   *  - ghi đè mốc hôm nay (Số liệu Page + ngày KPI hôm nay);
   *  - số bị nghi (`flagTo`) KHÁC số đã xác minh = đọc nhầm -> sửa các mốc gần đây (14 ngày, do bot ghi) còn mang số đó;
   *  - gỡ cờ Nghi ngờ, nhớ số đã xác minh; ghi Nhật ký cập nhật (kèm số cũ để khôi phục).
   * Bot không đọc được follower -> không đổi gì, cờ giữ nguyên.
   */
  private async applyVerifiedFollowers(em: EntityManager, dto: BotFollowersDto, before: WatchRow | null, now: Date) {
    const id = dto.fanpageId;
    const watchRepo = em.getRepository(FanpageFollowerWatch);
    const old = await watchRepo.findOne({ where: { fanpageId: id } });
    const base: WatchRow = before ?? { ...emptyWatch(id), ...(old ?? {}) };
    const reading = dto.followers ?? null;
    if (reading == null) {
      await watchRepo.save({ ...base, ...(dto.pageCreatedDate ? { pageCreatedDate: dto.pageCreatedDate } : {}), checkedAt: now });
      return { followers: 'none' as const, flagged: !!base.flag, verified: false, cleared: false, corrected: 0 };
    }
    const bad = base.flag ? base.flagTo : null;
    const saved = await saveFollowers(em, id, reading, now);

    // Mốc Số liệu Page (chỉ số do bot ghi) mang số bị nghi.
    const snapRepo = em.getRepository(FanpageMetricSnapshot);
    const since = addDaysStr(vnDateOf(now), -VERIFY_WINDOW_DAYS);
    const snaps = await snapRepo.find({ where: { fanpageId: id, source: 'bot', followers: Not(IsNull()), snapshotDate: MoreThanOrEqual(since) }, order: { snapshotDate: 'ASC' } });
    const snapFix = planCorrections(snaps.map((x) => ({ date: toYmdStr(x.snapshotDate)!, followers: x.followers })), bad, reading, vnDateOf(now));
    const undo: { snapshots: Array<{ date: string; old: number | null }>; daily: Array<{ date: string; old: number | null }> } = { snapshots: [], daily: [] };
    for (const x of snaps) {
      const date = toYmdStr(x.snapshotDate)!;
      if (!snapFix.includes(date)) continue;
      undo.snapshots.push({ date, old: x.followers });
      await snapRepo.update(x.id, { followers: reading });
    }

    // Ngày KPI (Báo cáo KPI Fanpage): cùng quy tắc; tính lại "follower mới" của ngày sửa + ngày liền sau.
    const dailyRepo = em.getRepository(FanpageKpiDaily);
    const kpiToday = kpiDateOf(now);
    const dailies = await dailyRepo.find({ where: { fanpageId: id, reportDate: MoreThanOrEqual(addDaysStr(kpiToday, -VERIFY_WINDOW_DAYS - 1)) }, order: { reportDate: 'ASC' } });
    const dayFix = planCorrections(dailies.filter((d) => toYmdStr(d.reportDate)! >= since).map((d) => ({ date: toYmdStr(d.reportDate)!, followers: d.followers })), bad, reading, kpiToday);
    if (dayFix.length) {
      const after = new Map<string, number | null>(dailies.map((d) => [toYmdStr(d.reportDate)!, dayFix.includes(toYmdStr(d.reportDate)!) ? reading : d.followers]));
      const newF = recomputeNewFollowers(after, dayFix);
      for (const d of dailies) {
        const date = toYmdStr(d.reportDate)!;
        const fixed = dayFix.includes(date);
        if (fixed) undo.daily.push({ date, old: d.followers });
        if (fixed || newF.has(date)) await dailyRepo.update(d.id, { ...(fixed ? { followers: reading } : {}), ...(newF.has(date) ? { newFollowers: newF.get(date) ?? null } : {}) });
      }
    }

    await watchRepo.save(resolvedWatch(base, reading, dto.pageCreatedDate, now));
    const n = (v: number | null) => (v ?? 0).toLocaleString('vi-VN');
    const corrected = undo.snapshots.length + undo.daily.length;
    await em.getRepository(FanpageActivityLog).save({
      fanpageId: id,
      source: 'bot',
      action: 'BOT_FOLLOWERS_VERIFIED',
      userId: null,
      summary: `Bot xác minh follower = ${n(reading)}${base.flag ? ` (cờ Nghi ngờ ${n(base.flagFrom)} → ${n(base.flagTo)} đã gỡ)` : ''}${corrected ? `, sửa ${corrected} mốc` : ''}.`,
      data: { followers: reading, bad, hadFlag: !!base.flag, ...undo },
    });
    return { followers: saved.result, flagged: false, verified: true, cleared: !!base.flag, corrected };
  }

  /** Cập nhật theo dõi follower (ngày tạo Page, cờ Nghi ngờ). Phụ trợ: lỗi / chưa migrate bảng -> bỏ qua. */
  private async trackFollowers(
    em: EntityManager,
    fanpageId: number,
    now: Date,
    x: { reading: number | null; review: FollowerReview | null; pageCreatedDate?: string; checked?: boolean },
  ): Promise<WatchRow | null> {
    try {
      const repo = em.getRepository(FanpageFollowerWatch);
      const old = await repo.findOne({ where: { fanpageId } });
      let w: WatchRow = { ...emptyWatch(fanpageId), ...(old ?? {}) };
      if (x.pageCreatedDate) w = { ...w, pageCreatedDate: x.pageCreatedDate };
      if (x.reading != null && x.review)
        w = nextWatch(w, { reading: x.reading, prev: x.review.prev, reverted: x.review.reverted, accepted: x.review.accept }, now);
      if (x.checked) w = { ...w, checkedAt: now };
      const keys = Object.keys(w) as Array<keyof WatchRow>;
      if (old ? keys.some((k) => w[k] !== old[k]) : keys.some((k) => k !== 'fanpageId' && w[k] != null)) await repo.save(w);
      return w;
    } catch (e) {
      this.logger.warn(`Không cập nhật được theo dõi follower Page ${fanpageId}: ${(e as Error).message}`);
      return null;
    }
  }

  /** Theo dõi follower của các Page, gồm cả cú nhảy đã lỡ ghi trước khi có cờ (14 ngày gần đây). Chưa migrate bảng -> rỗng. */
  async followerWatches(ids: number[]): Promise<Map<number, WatchRow>> {
    if (!ids.length) return new Map();
    const now = new Date();
    try {
      const rows = await this.dataSource.getRepository(FanpageFollowerWatch).find({ where: { fanpageId: In(ids) } });
      const snaps: Array<{ fid: number | string; v: number | string }> = await this.dataSource.query(
        `SELECT fanpage_id AS fid, followers AS v FROM fanpage_metric_snapshots
         WHERE fanpage_id IN (${ids.map(() => '?').join(',')}) AND followers IS NOT NULL AND snapshot_date >= ?
         ORDER BY fanpage_id, snapshot_date DESC`,
        [...ids, addDaysStr(kpiDateOf(now), -14)],
      );
      const recent = new Map<number, number[]>();
      for (const s of snaps) recent.set(Number(s.fid), [...(recent.get(Number(s.fid)) ?? []), Number(s.v)]);
      const byId = new Map(rows.map((r) => [Number(r.fanpageId), r]));
      return new Map(ids.map((id) => [id, flagFromHistory({ ...emptyWatch(id), ...(byId.get(id) ?? {}) }, recent.get(id) ?? [], now)]));
    } catch (e) {
      this.logger.warn(`Không đọc được theo dõi follower: ${(e as Error).message}`);
      return new Map();
    }
  }

  /** Bot (lúc rảnh): Page cần đọc lại follower + ngày tạo. Page đang treo cờ trước, tối đa 10 Page / lần. */
  async followerWatchItems(onlyIds?: number[] | null) {
    const scope = onlyIds ? new Set(onlyIds) : null;
    // Nhiều máy bot (v1.1.9): mỗi máy chỉ đọc lại follower của Page mình phụ trách.
    const pages = (await this.facebookPagesQuery().select(['f.id', 'f.name', 'f.url']).orderBy('f.id', 'ASC').getMany()).filter(
      (p) => !scope || scope.has(p.id),
    );
    const watches = await this.followerWatches(pages.map((p) => p.id));
    const now = new Date();
    const repo = this.dataSource.getRepository(FanpageFollowerWatch);
    const items: Array<{ id: number; name: string; url: string; reason: 'flag' | 'age'; flag?: 'spike' | 'young'; from?: number | null; to?: number | null }> = [];
    for (const p of pages) {
      const w = watches.get(p.id);
      const reason = w ? recheckReason(w, now) : null;
      if (!w || !reason) continue;
      // Cờ suy ra từ lịch sử: lưu lại để không mất khi có mốc mới.
      if (w.flag) await repo.save(w);
      items.push({ id: p.id, name: p.name, url: p.url, reason, ...(w.flag ? { flag: w.flag, from: w.flagFrom, to: w.flagTo } : {}) });
    }
    return { items: items.sort((a, b) => Number(b.reason === 'flag') - Number(a.reason === 'flag')).slice(0, 10) };
  }

  /** Web: người quản lý đã xem -> bỏ cờ Nghi ngờ (không treo lại cho số tương tự). */
  async dismissFollowerFlag(fanpageId: number, userId?: number) {
    const w = (await this.followerWatches([fanpageId])).get(fanpageId);
    if (!w?.flag) throw new BadRequestException('Page này không có cờ nghi ngờ');
    await this.dataSource.getRepository(FanpageFollowerWatch).save({
      ...w,
      flag: null,
      flagFrom: null,
      flagTo: null,
      flaggedAt: null,
      confirmedAt: null,
      dismissedFollowers: w.flagTo,
      dismissedById: userId ?? null,
    });
    return { ok: true };
  }

  /** Page bot quét được (chưa lưu trữ, đang hoạt động, là Page Facebook) - để "Quét lại Page này". */
  async botPage(id: number): Promise<{ id: number; name: string }> {
    const p = await this.facebookPagesQuery().select(['f.id', 'f.name']).andWhere('f.id = :pid', { pid: id }).getOne();
    if (!p) throw new BadRequestException('Bot không quét được Page này (không phải Facebook, đã lưu trữ hoặc ngưng hoạt động)');
    return { id: p.id, name: p.name };
  }

  /**
   * Bot v1.2.0: Page đang lưu LINK CHIA SẺ (facebook.com/share/<mã>, fb.me/...) -> bot mở link ra Page thật rồi gửi lên đây
   * để SỬA LẠI link trong module Fanpage (lần quét sau ghép tab Reels / Video đúng, khỏi mở lại link chia sẻ).
   * An toàn: chỉ sửa khi link trên web VẪN là link chia sẻ bot đã đọc (`from`, người dùng chưa sửa khác), link mới là link
   * Page Facebook hợp lệ và không trùng Page khác. Ghi Nhật ký cập nhật của Page (nguồn: bot).
   */
  async fixPageUrl(dto: BotPageUrlDto): Promise<{ updated: boolean; url?: string; reason?: 'changed' | 'not_share' | 'duplicate'; duplicateOf?: { id: number; name: string } }> {
    const page = await this.fanpageRepo.findOne({ where: { id: dto.fanpageId }, select: ['id', 'name', 'url'] });
    if (!page) throw new BadRequestException(`Không tìm thấy Page id: ${dto.fanpageId}`);
    const url = dto.url.trim();
    if (!isFacebookPageUrl(url)) throw new BadRequestException('Link mới không phải link Page Facebook hợp lệ (profile.php?id=, /people/<tên>/<id> hoặc /<tên Page>)');
    if (page.url.trim() !== dto.from.trim()) return { updated: false, reason: 'changed', url: page.url };
    if (!isFacebookShareUrl(page.url)) return { updated: false, reason: 'not_share', url: page.url };
    // Trùng Page khác (so theo khoá chuẩn hoá: bỏ www / m., http(s), tham số theo dõi, dấu / cuối) -> không sửa, để người xử lý.
    const key = postUrlKey(url);
    const others = await this.fanpageRepo.find({ select: ['id', 'name', 'url'] });
    const dup = others.find((o) => o.id !== page.id && postUrlKey(o.url) === key);
    if (dup) return { updated: false, reason: 'duplicate', duplicateOf: { id: dup.id, name: dup.name } };
    await this.dataSource.transaction(async (em) => {
      await em.update(Fanpage, { id: page.id }, { url });
      await em.getRepository(FanpageActivityLog).save({
        fanpageId: page.id,
        source: 'bot',
        action: 'BOT_FIX_URL',
        userId: null,
        summary: `Bot sửa link Page: link chia sẻ ${page.url.slice(0, 150)} → ${url.slice(0, 200)}.`.slice(0, 500),
        data: { from: page.url, to: url },
      });
    });
    this.logger.log(`Bot sửa link Page ${page.id} "${page.name}": ${page.url} -> ${url}`);
    return { updated: true, url };
  }

  /** QUÉT BÙ (bot): ghi số liệu bot đọc được cho bài đăng nằm NGOÀI khung giờ của ngày (không phải clip KPI). */
  async applyPostMetrics(dto: BotPostMetricsDto) {
    const page = await this.fanpageRepo.findOne({ where: { id: dto.fanpageId }, select: ['id'] });
    if (!page) throw new BadRequestException(`Không tìm thấy Page id: ${dto.fanpageId}`);
    const ids = [...new Set(dto.items.map((i) => i.postId))];
    if (!ids.length) return { updated: 0 };
    const now = new Date();
    return this.dataSource.transaction(async (em) => {
      const repo = em.getRepository(FanpagePost);
      const posts = await repo.find({
        where: { id: In(ids), fanpageId: dto.fanpageId },
        select: ['id', 'views', 'likes', 'comments', 'shares', 'source'],
      });
      const byId = new Map(posts.map((p) => [p.id, p]));
      const changes: Array<{ id: number; after: Record<string, number> }> = [];
      for (const it of dto.items) {
        const post = byId.get(it.postId);
        if (!post) continue;
        const patch = planPostMetrics(post, it);
        if (!Object.keys(patch).length) continue;
        await repo.update(post.id, { ...patch, metricsUpdatedAt: now });
        changes.push({ id: post.id, after: patch as Record<string, number> });
      }
      if (changes.length) {
        await em.getRepository(FanpageActivityLog).save({
          fanpageId: dto.fanpageId,
          source: 'bot',
          action: 'BOT_SYNC',
          userId: null,
          summary: `Bot quét bù số liệu (lượt xem / cảm xúc / bình luận / chia sẻ) cho ${changes.length} bài đăng`.slice(0, 500),
          data: { postMetrics: changes },
        });
      }
      return { updated: changes.length, notFound: ids.filter((id) => !byId.has(id)) };
    });
  }

  async getConfig(): Promise<FanpageKpiConfig> {
    const row = await this.settingRepo.findOne({
      where: { key: KPI_SETTINGS_KEY },
    });
    return parseKpiConfig(row?.value);
  }

  /** Cài đặt KPI + danh sách Page Facebook (KPI đặt theo TỪNG PAGE). `effective` = mức đang áp (kể cả kế thừa cấu hình cũ). */
  async getSettings() {
    const config = await this.getConfig();
    const pages = await this.facebookPagesQuery()
      .leftJoinAndSelect('f.owner', 'owner')
      .orderBy('f.name', 'ASC')
      .getMany();
    return {
      config,
      pages: pages.map((p) => {
        const effective = kpiForPage(config, p.id, p.ownerId);
        return {
          id: p.id,
          name: p.name,
          url: p.url,
          ownerName: p.owner?.name ?? null,
          custom: config.perPage[String(p.id)] ?? null,
          effective,
        };
      }),
    };
  }

  async updateSettings(dto: UpdateFanpageKpiSettingsDto) {
    const perPage: FanpageKpiConfig['perPage'] = {};
    for (const p of dto.perPage) {
      const entry: { minClips?: number; minViews?: number } = {};
      if (p.minClips != null) entry.minClips = p.minClips;
      if (p.minViews != null) entry.minViews = p.minViews;
      if (Object.keys(entry).length) perPage[String(p.fanpageId)] = entry;
    }
    // Lưu là bỏ hẳn cấu hình CŨ theo người (legacyPerUser) - màn Cài đặt đã hiện sẵn mức kế thừa để Admin xác nhận.
    const config: FanpageKpiConfig = {
      mode: dto.mode,
      all: { minClips: dto.all.minClips, minViews: dto.all.minViews },
      perPage,
      workDays: dto.workDays ? cleanWorkDays(dto.workDays) : (await this.getConfig()).workDays,
    };
    await this.settingRepo.save({
      key: KPI_SETTINGS_KEY,
      value: JSON.stringify(config),
      description:
        'Cài đặt KPI cho trang Báo cáo KPI Fanpage (chung cho tất cả hoặc riêng từng Page)',
    });
    return this.getSettings();
  }

  /**
   * Các ngày KPI CÓ dữ liệu (mới nhất trước, tối đa ~3 năm) + `firstDate` = ngày có dữ liệu ĐẦU TIÊN -> bộ lọc ngày trên web
   * chỉ cho chọn từ `firstDate` tới ngày KPI hiện tại (ngày ở giữa không có dữ liệu vẫn chọn được, báo "chưa quét").
   */
  async listDates() {
    const rows = await this.dailyRepo
      .createQueryBuilder('d')
      .select('d.report_date', 'date')
      .addSelect('MIN(d.is_final)', 'allFinal')
      .groupBy('d.report_date')
      .orderBy('d.report_date', 'DESC')
      .limit(1100)
      .getRawMany<{ date: string | Date; allFinal: number | string }>();
    const first = await this.dailyRepo
      .createQueryBuilder('d')
      .select('MIN(d.report_date)', 'first')
      .getRawOne<{ first: string | Date | null }>();
    return {
      currentKpiDate: kpiDateOf(new Date()),
      firstDate: first?.first ? this.dateStr(first.first) : null,
      dates: rows.map((r) => ({
        date: this.dateStr(r.date),
        isFinal: Number(r.allFinal) === 1,
      })),
    };
  }

  private dateStr(v: string | Date): string {
    if (typeof v === 'string') return v.slice(0, 10);
    const y = v.getFullYear();
    return `${y}-${String(v.getMonth() + 1).padStart(2, '0')}-${String(v.getDate()).padStart(2, '0')}`;
  }

  /**
   * Xuất Excel báo cáo KPI cho khoảng ngày [from, to] (tối đa 31 ngày KPI): sheet "Theo ngày" + "Theo Page".
   * Mỗi ngày dựng lại đúng báo cáo như trên web (cùng KPI đang cài, cùng cách chấm Đạt / Chưa đạt).
   */
  async exportReport(from: string, to: string): Promise<{ buffer: Buffer; filename: string }> {
    if (from > to) throw new BadRequestException('Ngày bắt đầu phải trước ngày kết thúc');
    const days = exportDays(from, to);
    if (days[days.length - 1] !== to) throw new BadRequestException(`Chỉ xuất tối đa ${KPI_EXPORT_MAX_DAYS} ngày một lần`);
    const out: KpiExportDay[] = [];
    for (const d of days) {
      const r = await this.getReport(d);
      out.push({ date: d, rows: r.rows });
    }
    const buffer = await buildFanpageExportBuffer(buildKpiExportModel(from, to, out), {
      generatedAtText: vnDateTime(new Date()),
    });
    return { buffer, filename: kpiExportFilename(from, to) };
  }

  async getReport(date?: string) {
    const config = await this.getConfig();
    let reportDate = date;
    if (!reportDate) {
      const latest = (await this.listDates()).dates[0];
      reportDate = latest?.date ?? kpiDateOf(new Date());
    }

    const pages = await this.facebookPagesQuery()
      .leftJoinAndSelect('f.owner', 'owner')
      .leftJoinAndSelect('f.owners', 'owners')
      .orderBy('owner.name', 'ASC')
      .addOrderBy('f.name', 'ASC')
      .getMany();

    const dailies = pages.length
      ? await this.dailyRepo.find({
          where: { reportDate, fanpageId: In(pages.map((p) => p.id)) },
          relations: { clips: true },
          order: { clips: { publishedAt: 'ASC' } },
        })
      : [];
    const byPage = new Map(dailies.map((d) => [d.fanpageId, d]));
    // Phát hiện thiếu số liệu: bài đăng có ngày đăng = ngày này (link reel) chưa có số chia sẻ và không nằm trong clip.
    const reelPosts = await this.reelPostsOn(reportDate, pages.map((p) => p.id));
    const states = await this.pageStates(pages.map((p) => p.id));
    const [clipRange, lifecycles] = await Promise.all([
      this.clipDateRange(pages.map((p) => p.id)).catch(() => new Map<number, { first: string; last: string }>()),
      this.lifecycles(pages.map((p) => p.id)).catch(() => new Map<number, NonNullable<ReturnType<typeof pageLifecycle>>>()),
    ]);
    // Ngày nghỉ (ngoài "Ngày áp KPI" trong Cài đặt): vẫn ghi số liệu, KHÔNG chấm Đạt / Chưa đạt.
    const dayOff = !isKpiDay(config, reportDate);

    const rows = pages.map((p) => {
      const d = byPage.get(p.id);
      const kpi = kpiForPage(config, p.id, p.ownerId);
      const clips = (d?.clips ?? []).map((c) => ({
        kind: (c.kind ?? 'clip') as 'clip' | 'post',
        externalId: c.externalId,
        url: c.url,
        title: c.title,
        publishedAt: c.publishedAt,
        views: c.views,
        viewsText: c.viewsText,
        likes: c.likes,
        comments: c.comments,
        shares: c.shares,
        missingEngagement: isClipMissingEngagement(c),
        meetsViews: c.kind !== 'post' && c.views >= kpi.minViews,
      }));
      const clipIds = new Set(clips.map((c) => c.externalId));
      const missingPosts = reelPosts.filter((x) => x.post.fanpageId === p.id && !clipIds.has(x.videoId) && x.post.shares == null).length;
      const evaluation = d
        ? evaluateKpi(
            clips.filter((c) => c.kind !== 'post').map((c) => c.views), // bài viết không có lượt xem -> không tính KPI clip
            kpi,
          )
        : null;
      // Page chưa có reel nào / ngày này trước reel đầu tiên của Page (chưa có dữ liệu ngày này) -> không tính KPI ngày này.
      const st = states.get(p.id);
      const firstReelDate = toYmdStr(st?.firstReelDate ?? null);
      const first = [firstReelDate, clipRange.get(p.id)?.first ?? null].filter((x): x is string => !!x).sort()[0] ?? null;
      const daysFromFirst = first ? Math.round((Date.parse(`${reportDate}T00:00:00Z`) - Date.parse(`${first}T00:00:00Z`)) / 86400000) : null;
      // Lý do KHÔNG chấm KPI ngày này (null = chấm bình thường).
      const exempt: KpiExempt | null = dayOff
        ? 'day_off'
        : !d && st?.suspectHiddenAt
          ? 'suspect_hidden'
          : !d && st?.noReelsAt
            ? 'no_reels'
            : daysFromFirst != null && daysFromFirst < 0
              ? 'before_first_reel'
              : daysFromFirst != null && daysFromFirst < STARTING_DAYS
                ? 'starting'
                : null;
      const notStarted = exempt === 'no_reels' || exempt === 'before_first_reel' ? exempt : null;
      const ownerNames = p.owners?.length
        ? p.owners.map((o) => o.name)
        : p.owner
          ? [p.owner.name]
          : [];
      // Thống kê TÁCH RIÊNG reel/video và bài viết (tổng totalLikes / totalComments / totalShares cũ vẫn gộp cả hai).
      const split = kindTotals(clips);
      return {
        fanpageId: p.id,
        pageName: p.name,
        url: p.url,
        ownerId: p.ownerId,
        ownerNames,
        scanned: !!d,
        /** Reel / video: số clip, lượt xem, cảm xúc, bình luận, chia sẻ (chỉ của clip). */
        reels: split.reels,
        /** Bài viết (ảnh / chữ / link): số bài, cảm xúc, bình luận, chia sẻ (không có lượt xem, không tính KPI). */
        posts: split.posts,
        isFinal: d?.isFinal ?? false,
        scannedAt: d?.scannedAt ?? null,
        clipCount: d?.clipCount ?? 0,
        /** Số bài viết (ảnh/chữ/link) bot quét được - KHÔNG tính vào clipCount / KPI. */
        postCount: d?.postCount ?? 0,
        totalViews: d?.totalViews ?? 0,
        totalLikes: d?.totalLikes ?? 0,
        totalComments: d?.totalComments ?? 0,
        totalShares: d?.totalShares ?? 0,
        followers: d?.followers ?? null,
        newFollowers: d?.newFollowers ?? null,
        /** Clip / bài đăng của ngày còn thiếu số tương tác (chưa có số chia sẻ) -> cần "Quét bù số liệu". */
        missingClips: clips.filter((c) => c.missingEngagement).length,
        missingPosts,
        kpi,
        passed: !exempt && (evaluation?.passed ?? false),
        qualifiedClips: evaluation?.qualifiedClips ?? 0,
        reason:
          exempt === 'day_off'
            ? 'Ngày nghỉ - không chấm KPI'
            : exempt === 'suspect_hidden'
              ? 'Nghi bị ẩn / đổi link - bot không thấy video nào, tạm không chấm KPI'
              : exempt === 'no_reels'
                ? 'Page mới - chưa có reel nào'
                : exempt === 'before_first_reel'
                  ? `Trước reel đầu tiên (${first!.split('-').reverse().join('/')}) - không chấm KPI`
                  : exempt === 'starting'
                    ? `Đang khởi động (reel đầu tiên ${first!.split('-').reverse().join('/')}) - chưa chấm KPI`
                    : (evaluation?.reason ?? 'Chưa có dữ liệu quét cho ngày này'),
        /** Lý do không chấm KPI ngày này: day_off | suspect_hidden | no_reels | before_first_reel | starting. */
        exempt,
        /** Trạng thái vòng đời HIỆN TẠI của Page (không theo ngày đang xem). */
        lifecycle: lifecycles.get(p.id) ?? null,
        /** no_reels = Page chưa có reel nào; before_first_reel = ngày trước reel đầu tiên. Không tính vào "Page đạt KPI". */
        notStarted,
        ...(firstReelDate ? { firstReelDate } : {}),
        clips,
      };
    });

    const { start, end } = kpiWindow(reportDate);
    const scanned = rows.filter((r) => r.scanned);
    return {
      date: reportDate,
      window: { start, end },
      isFinal: scanned.length > 0 && scanned.every((r) => r.isFinal),
      config,
      summary: {
        // Page không chấm KPI ngày này (ngày nghỉ, chưa có reel, đang khởi động, nghi bị ẩn...) không tính vào mẫu số.
        pages: rows.filter((r) => !r.exempt).length,
        notStartedPages: rows.filter((r) => r.exempt).length,
        exemptPages: rows.filter((r) => r.exempt).length,
        // Độ tin cậy số liệu của ngày: bao nhiêu Page đã chốt / còn tạm tính / chưa quét (trong các Page có chấm KPI).
        finalPages: rows.filter((r) => r.scanned && r.isFinal).length,
        provisionalPages: rows.filter((r) => r.scanned && !r.isFinal).length,
        unscannedPages: rows.filter((r) => !r.scanned && !r.exempt).length,
        dayOff,
        scannedPages: scanned.length,
        passedPages: rows.filter((r) => r.passed).length,
        totalClips: rows.reduce((a, r) => a + r.clipCount, 0),
        totalPosts: rows.reduce((a, r) => a + r.postCount, 0),
        totalViews: rows.reduce((a, r) => a + r.totalViews, 0),
        totalShares: rows.reduce((a, r) => a + r.totalShares, 0),
        /** Tổng TÁCH RIÊNG reel/video và bài viết của ngày. */
        reels: sumKind(rows.map((r) => r.reels)),
        posts: sumKind(rows.map((r) => r.posts)),
        missing: {
          clips: rows.reduce((a, r) => a + r.missingClips, 0),
          posts: rows.reduce((a, r) => a + r.missingPosts, 0),
          pages: rows.filter((r) => r.missingClips + r.missingPosts > 0).length,
        },
      },
      rows,
    };
  }

  /**
   * TỔNG KẾT TUẦN (bot v1.2.0): số liệu T2 -> T7 của tuần chứa `date` (mặc định tuần hiện tại), TÁCH reel/video và bài viết,
   * bỏ trùng mục nằm ở 2 ngày, kèm kết quả lượt "Tổng kết tuần" gần nhất của tuần đó (reel / bài viết mới - được cập nhật -
   * không đổi, Page lỗi). Lượt tổng kết chạy tự động 23:59 Chủ nhật (đổi được ở giao diện bot) hoặc bấm trên web.
   */
  async getWeekly(date?: string) {
    const current = kpiDateOf(new Date());
    const anchor = date && date <= current ? date : current;
    const days = weekDates(anchor);
    const pages = await this.facebookPagesQuery()
      .leftJoinAndSelect('f.owner', 'owner')
      .leftJoinAndSelect('f.owners', 'owners')
      .orderBy('owner.name', 'ASC')
      .addOrderBy('f.name', 'ASC')
      .getMany();
    const ids = pages.map((p) => p.id);
    const dailies = ids.length
      ? await this.dailyRepo.find({ where: { reportDate: In(days), fanpageId: In(ids) }, relations: { clips: true } })
      : [];
    // Lượt tổng kết gần nhất có quét ngày trong tuần này (bảng lịch sử lượt quét; chưa migrate -> bỏ qua).
    let run: FanpageKpiBotRun | null = null;
    try {
      const candidates = await this.dataSource.getRepository(FanpageKpiBotRun).find({ where: { mode: 'weekly' }, order: { startedAt: 'DESC' }, take: 20 });
      run =
        candidates.find((r) => {
          let ds: string[] = [];
          try {
            ds = r.dates ? (JSON.parse(r.dates) as string[]) : [];
          } catch {}
          return ds.some((d) => days.includes(d)) || (!!r.reportDate && days.includes(r.reportDate));
        }) ?? null;
    } catch (e) {
      this.logger.warn(`Không đọc được lượt Tổng kết tuần: ${(e as Error).message}`);
    }
    const detail = run ? await this.dataSource.getRepository(FanpageKpiRunDetail).findOne({ where: { runId: run.id } }).catch(() => null) : null;
    const built = buildWeekly({
      pageIds: ids,
      days,
      dailies: dailies.map((d) => ({
        fanpageId: d.fanpageId,
        date: toYmd(d.reportDate as unknown as string)!,
        isFinal: d.isFinal,
        scannedAt: d.scannedAt,
        items: (d.clips ?? []).map((c) => ({ kind: c.kind, externalId: c.externalId, url: c.url, views: c.views, likes: c.likes, comments: c.comments, shares: c.shares })),
      })),
      run: detail ? parseRunDetails(detail.details) : null,
    });
    const byId = new Map(pages.map((p) => [p.id, p]));
    return {
      weekStart: days[0],
      weekEnd: days[days.length - 1],
      days,
      currentKpiDate: current,
      run: run
        ? {
            id: run.id,
            source: run.source,
            status: run.status,
            startedAt: run.startedAt,
            finishedAt: run.finishedAt,
            message: run.message,
            pagesOk: run.pagesOk,
          }
        : null,
      summary: built.summary,
      rows: built.rows.map((r) => {
        const p = byId.get(r.fanpageId)!;
        return {
          ...r,
          pageName: p.name,
          url: p.url,
          ownerNames: p.owners?.length ? p.owners.map((o) => o.name) : p.owner ? [p.owner.name] : [],
        };
      }),
    };
  }

  /**
   * Thống kê TĂNG TRƯỞNG theo khoảng ngày KPI (mặc định 14 ngày gần nhất, tối đa 92 ngày). Lọc 1 Page bằng `fanpageId`.
   * Đạt/Chưa đạt mỗi ngày chấm theo Cài đặt KPI HIỆN TẠI (cùng cách bảng báo cáo).
   */
  async getTrend(query: { from?: string; to?: string; fanpageId?: number }) {
    const current = kpiDateOf(new Date());
    let to = query.to && query.to <= current ? query.to : current;
    let from = query.from ?? addDaysStr(to, -13);
    if (from > to) [from, to] = [to, from];
    if (from < addDaysStr(to, -(TREND_MAX_DAYS - 1))) from = addDaysStr(to, -(TREND_MAX_DAYS - 1));
    const config = await this.getConfig();
    const cur = await this.loadTrend(from, to, query.fanpageId, config);
    const trend = cur.trend;

    // ===== Thống kê nâng cao: chất lượng clip, theo người / team (so với kỳ trước cùng độ dài), top clip =====
    let insights: Record<string, unknown> | undefined;
    try {
      const len = cur.trend.dates.length;
      const prev = await this.loadTrend(addDaysStr(from, -len), addDaysStr(from, -1), query.fanpageId, config);
      const clipsByPage = new Map<number, InsightClip[]>();
      for (const c of cur.clips) clipsByPage.set(c.fanpageId, [...(clipsByPage.get(c.fanpageId) ?? []), c]);
      const toInput = (rows: typeof trend.pages, owners: Map<number, Array<{ id: number; name: string }>>): InsightPageInput[] =>
        rows.map((r) => ({ fanpageId: r.fanpageId, pageName: r.pageName, owners: owners.get(r.fanpageId) ?? [], summary: r.summary }));
      const curIn = toInput(trend.pages, cur.owners);
      const prevIn = toInput(prev.trend.pages, prev.owners);
      const teamsOfUser = await this.teamsOfUsers([...new Set([...cur.owners.values()].flat().map((o) => o.id))]);
      const teamsOf = (p: InsightPageInput) => {
        const seen = new Map<number, { id: number; name: string }>();
        for (const o of p.owners) for (const t of teamsOfUser.get(o.id) ?? []) seen.set(t.id, t);
        return [...seen.values()];
      };
      insights = {
        pages: Object.fromEntries(
          trend.pages.map((r) => [r.fanpageId, pageQuality(trend.dates, clipsByPage.get(r.fanpageId) ?? [], r.summary.followersGrowthPct)]),
        ),
        owners: groupRows(curIn, clipsByPage, prevIn, (p) => p.owners),
        teams: groupRows(curIn, clipsByPage, prevIn, teamsOf),
        topClips: topClips(cur.clips, 5).map((c) => ({ ...c, pageName: trend.pages.find((p) => p.fanpageId === c.fanpageId)?.pageName ?? '' })),
        previous: { from: addDaysStr(from, -len), to: addDaysStr(from, -1) },
      };
    } catch (e) {
      this.logger.warn(`Thống kê nâng cao lỗi: ${(e as Error).message}`);
    }
    return { from, to, currentKpiDate: current, ...trend, ...(insights ? { insights } : {}) };
  }

  /** Team (Fanpage) của từng người dùng. Lỗi đọc -> rỗng. */
  private async teamsOfUsers(userIds: number[]): Promise<Map<number, Array<{ id: number; name: string }>>> {
    const out = new Map<number, Array<{ id: number; name: string }>>();
    if (!userIds.length) return out;
    try {
      const rows: Array<{ uid: number | string; tid: number | string; tname: string }> = await this.dataSource.query(
        `SELECT m.user_id AS uid, t.id AS tid, t.name AS tname FROM fanpage_team_members m JOIN fanpage_teams t ON t.id = m.team_id WHERE m.user_id IN (${userIds.map(() => '?').join(',')})`,
        userIds,
      );
      for (const r of rows) out.set(Number(r.uid), [...(out.get(Number(r.uid)) ?? []), { id: Number(r.tid), name: r.tname }]);
    } catch {
      // bảng team chưa có -> bỏ qua
    }
    return out;
  }

  /** Đọc DB + dựng thống kê tăng trưởng cho [from, to] (dùng cho kỳ hiện tại và kỳ trước). */
  private async loadTrend(from: string, to: string, fanpageId: number | undefined, config: FanpageKpiConfig) {
    const dates = dateRange(from, to);
    const qb = this.facebookPagesQuery()
      .leftJoinAndSelect('f.owner', 'owner')
      .leftJoinAndSelect('f.owners', 'owners')
      .orderBy('f.name', 'ASC');
    if (fanpageId) qb.andWhere('f.id = :fid', { fid: fanpageId });
    const pages = await qb.getMany();

    const dailies = pages.length
      ? await this.dailyRepo
          .createQueryBuilder('d')
          .where('d.fanpage_id IN (:...ids)', { ids: pages.map((p) => p.id) })
          .andWhere('d.report_date BETWEEN :from AND :to', { from, to })
          .getMany()
      : [];
    const clipRows = dailies.length
      ? await this.dataSource
          .getRepository(FanpageKpiClip)
          .createQueryBuilder('c')
          .select(['c.dailyId', 'c.kind', 'c.views', 'c.externalId', 'c.url', 'c.title', 'c.publishedAt', 'c.likes', 'c.comments', 'c.shares'])
          .where('c.daily_id IN (:...ids)', { ids: dailies.map((d) => d.id) })
          .getMany()
      : [];
    const viewsByDaily = new Map<number, number[]>();
    const dailyById = new Map(dailies.map((d) => [d.id, d]));
    const clips: InsightClip[] = [];
    for (const c of clipRows) {
      if (c.kind === 'post') continue; // thống kê lượt xem / top clip chỉ tính clip
      const arr = viewsByDaily.get(c.dailyId) ?? [];
      arr.push(c.views);
      viewsByDaily.set(c.dailyId, arr);
      const d = dailyById.get(c.dailyId);
      if (d)
        clips.push({
          fanpageId: d.fanpageId,
          date: this.dateStr(d.reportDate),
          externalId: c.externalId,
          url: c.url ?? `https://www.facebook.com/reel/${c.externalId}/`,
          title: c.title ?? null,
          publishedAt: new Date(c.publishedAt).toISOString(),
          views: c.views ?? 0,
          likes: c.likes ?? 0,
          comments: c.comments ?? 0,
          shares: c.shares ?? null,
        });
    }
    const owners = new Map(
      pages.map((p) => [
        p.id,
        p.owners?.length ? p.owners.map((o) => ({ id: o.id, name: o.name })) : p.owner ? [{ id: p.owner.id, name: p.owner.name }] : [],
      ]),
    );

    const trend = buildTrend(
      dates,
      pages.map((p) => ({
        fanpageId: p.id,
        pageName: p.name,
        url: p.url,
        ownerNames: (owners.get(p.id) ?? []).map((o) => o.name),
        kpi: kpiForPage(config, p.id, p.ownerId),
      })),
      dailies.map((d) => ({
        fanpageId: d.fanpageId,
        reportDate: this.dateStr(d.reportDate),
        isFinal: d.isFinal,
        clipCount: d.clipCount,
        postCount: d.postCount ?? 0,
        totalViews: d.totalViews,
        totalLikes: d.totalLikes,
        totalComments: d.totalComments,
        followers: d.followers,
        newFollowers: d.newFollowers,
        clipViews: viewsByDaily.get(d.id) ?? [],
      })),
      (date) => !isKpiDay(config, date),
    );
    return { trend, clips, owners };
  }

  /**
   * Lần bot quét gần nhất của từng Page (cho trang Fanpage: cột "Bot quét", chi tiết Page). Chỉ người có `fanpage_kpi.view`.
   * Lấy dòng `fanpage_kpi_daily` có `scanned_at` mới nhất mỗi Page.
   */
  /** Tên + link Facebook của mọi Page (kể cả đã lưu trữ - lịch sử quét / sao lưu cũ vẫn mở được). */
  async pageLinks() {
    const pages = await this.fanpageRepo.find({ select: ['id', 'name', 'url'], order: { id: 'ASC' } });
    return { pages: pages.map((p) => ({ id: p.id, name: p.name, url: p.url })) };
  }

  async lastScans() {
    const rows = await this.dailyRepo
      .createQueryBuilder('d')
      .innerJoin(
        (qb) => qb.select('x.fanpage_id', 'fid').addSelect('MAX(x.scanned_at)', 'mx').from(FanpageKpiDaily, 'x').groupBy('x.fanpage_id'),
        'm',
        'm.fid = d.fanpage_id AND m.mx = d.scanned_at',
      )
      .getMany();
    const seen = new Set<number>();
    const pages: Array<{
      fanpageId: number;
      reportDate: string;
      scannedAt: Date;
      isFinal: boolean;
      clipCount: number;
      totalViews: number;
      followers: number | null;
    }> = [];
    for (const d of rows.sort((a, b) => b.id - a.id)) {
      if (seen.has(d.fanpageId)) continue;
      seen.add(d.fanpageId);
      pages.push({
        fanpageId: d.fanpageId,
        reportDate: d.reportDate,
        scannedAt: d.scannedAt,
        isFinal: d.isFinal,
        clipCount: d.clipCount,
        totalViews: d.totalViews,
        followers: d.followers,
      });
    }
    // Trạng thái vòng đời mọi Page Facebook (cột Bot quét ở trang Fanpage). Lỗi -> bỏ qua.
    const fbIds = await this.facebookPagesQuery().select(['f.id']).getMany().then((r) => r.map((x) => x.id)).catch(() => [] as number[]);
    const lc = await this.lifecycles(fbIds).catch(() => new Map());
    // Cờ Nghi ngờ (follower đột biến / Page quá mới) + tuổi Page.
    const now = new Date();
    const watches = await this.followerWatches(fbIds);
    const followerWatch = [...watches.values()]
      .filter((w) => w.flag || w.pageCreatedDate)
      .map((w) => ({
        fanpageId: w.fanpageId,
        pageCreatedDate: toYmdStr(w.pageCreatedDate),
        ageDays: pageAgeDays(w.pageCreatedDate, now),
        flag: w.flag,
        from: w.flagFrom,
        to: w.flagTo,
        flaggedAt: w.flaggedAt,
        confirmedAt: w.confirmedAt,
      }));
    return { pages, lifecycles: [...lc].map(([fanpageId, v]) => ({ fanpageId, ...v })), followerWatch };
  }
}
