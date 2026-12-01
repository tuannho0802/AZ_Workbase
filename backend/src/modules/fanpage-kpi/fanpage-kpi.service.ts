import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { Brackets, DataSource, In, IsNull, Repository } from 'typeorm';
import { Fanpage } from '../../database/entities/fanpage.entity';
import { FanpageKpiDaily } from '../../database/entities/fanpage-kpi-daily.entity';
import { FanpageKpiClip } from '../../database/entities/fanpage-kpi-clip.entity';
import { FanpageKpiRunDetail } from '../../database/entities/fanpage-kpi-run-detail.entity';
import { Setting } from '../../database/entities/setting.entity';
import { User } from '../../database/entities/user.entity';
import {
  IngestFanpageKpiDto,
  UpdateFanpageKpiSettingsDto,
} from './dto/fanpage-kpi.dto';
import {
  FanpageKpiConfig,
  evaluateKpi,
  kpiForPage,
  parseKpiConfig,
} from './fanpage-kpi-evaluate';
import { kpiDateOf, kpiWindow, previousDate } from './fanpage-kpi-window';
import { addDaysStr, buildTrend, dateRange, TREND_MAX_DAYS } from './fanpage-kpi-trend';
import { applyKpiSync, KpiSyncResult } from './fanpage-kpi-sync';
import {
  addIngest,
  diffClipIds,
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

  /** Page Facebook đang hoạt động (chưa lưu trữ) - danh sách bot cần quét. */
  private facebookPagesQuery() {
    return this.fanpageRepo
      .createQueryBuilder('f')
      .leftJoin('f.platform', 'p')
      .where('f.archived_at IS NULL')
      .andWhere(
        new Brackets((qb) =>
          qb
            .where('LOWER(p.name) LIKE :fb', { fb: '%facebook%' })
            .orWhere('LOWER(f.url) LIKE :fbUrl', { fbUrl: '%facebook.com%' })
            .orWhere('LOWER(f.url) LIKE :fbShort', { fbShort: '%fb.com%' }),
        ),
      );
  }

  async listPagesForBot() {
    const pages = await this.facebookPagesQuery()
      .select(['f.id', 'f.name', 'f.url'])
      .orderBy('f.id', 'ASC')
      .getMany();
    return {
      pages: pages.map((p) => ({ id: p.id, name: p.name, url: p.url })),
    };
  }

  async ingest(dto: IngestFanpageKpiDto) {
    const { start, end } = kpiWindow(dto.date);
    const now = new Date();
    if (start.getTime() > now.getTime())
      throw new BadRequestException('Ngày KPI chưa bắt đầu');
    const isFinal = dto.isFinal ?? now.getTime() >= end.getTime();

    const ids = [...new Set(dto.pages.map((p) => p.fanpageId))];
    const known = ids.length
      ? await this.fanpageRepo.find({
          where: { id: In(ids), archivedAt: IsNull() },
          select: ['id', 'name'],
        })
      : [];
    const nameById = new Map(known.map((f) => [f.id, f.name]));
    const knownIds = new Set(known.map((f) => f.id));
    const unknown = ids.filter((id) => !knownIds.has(id));
    if (unknown.length)
      throw new BadRequestException(
        `Không tìm thấy Page id: ${unknown.join(', ')}`,
      );

    const prevDate = previousDate(dto.date);
    const result: {
      fanpageId: number;
      clips: number;
      skippedOutsideWindow: number;
      /** Đã đồng bộ sang module Fanpage (bài đăng + follower + nhật ký). */
      sync: KpiSyncResult;
    }[] = [];

    const logPages: RunIngestPage[] = [];
    await this.dataSource.transaction(async (em) => {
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
        const followers = page.followers ?? null;
        const newFollowers =
          followers != null && prev?.followers != null
            ? followers - prev.followers
            : null;

        let daily = await em.findOne(FanpageKpiDaily, {
          where: { fanpageId: page.fanpageId, reportDate: dto.date },
        });
        // Chụp số liệu TRƯỚC lượt này (cho "Chi tiết" lượt quét): tổng + danh sách clip cũ để biết clip mới/mất.
        const snap = (x: FanpageKpiDaily): RunPageSnapshot => ({
          clipCount: x.clipCount,
          totalViews: x.totalViews,
          totalLikes: x.totalLikes,
          totalComments: x.totalComments,
          followers: x.followers,
        });
        const before = daily ? snap(daily) : null;
        const beforeClipIds = daily
          ? (
              await em.find(FanpageKpiClip, {
                where: { dailyId: daily.id },
                select: ['externalId'],
              })
            ).map((c) => c.externalId)
          : [];
        if (!daily)
          daily = em.create(FanpageKpiDaily, {
            fanpageId: page.fanpageId,
            reportDate: dto.date,
          });
        Object.assign(daily, {
          clipCount: clips.length,
          totalViews: clips.reduce((a, c) => a + c.views, 0),
          totalLikes: clips.reduce((a, c) => a + c.likes, 0),
          totalComments: clips.reduce((a, c) => a + c.comments, 0),
          followers,
          newFollowers,
          isFinal,
          scannedAt: now,
        });
        daily = await em.save(FanpageKpiDaily, daily);

        // Ghi đè toàn bộ clip của (Page, ngày) -> gửi lại không bị nhân đôi.
        await em.delete(FanpageKpiClip, { dailyId: daily.id });
        if (clips.length) {
          await em.insert(
            FanpageKpiClip,
            clips.map((c) => ({
              dailyId: daily!.id,
              externalId: c.externalId,
              url: c.url ?? null,
              title: c.title ?? null,
              publishedAt: new Date(c.publishedAt),
              views: c.views,
              viewsText: c.viewsText ?? null,
              likes: c.likes,
              comments: c.comments,
            })),
          );
        }
        // Liên kết sang Fanpage: clip -> bài đăng (bỏ qua bài đã nhập tay), follower -> Số liệu, ghi Nhật ký cập nhật (nguồn: bot).
        const sync = await applyKpiSync(em, {
          fanpageId: page.fanpageId,
          reportDate: dto.date,
          isFinal,
          clips,
          followers,
          scannedAt: now,
        });
        result.push({
          fanpageId: page.fanpageId,
          clips: clips.length,
          skippedOutsideWindow: page.clips.length - clips.length,
          sync,
        });
        const diff = diffClipIds(
          beforeClipIds,
          clips.map((c) => c.externalId),
        );
        logPages.push({
          fanpageId: page.fanpageId,
          pageName: nameById.get(page.fanpageId) ?? `Page ${page.fanpageId}`,
          before,
          after: snap(daily),
          newFollowers,
          clipsAdded: diff.added,
          clipsRemoved: diff.removed,
          skippedOutsideWindow: page.clips.length - clips.length,
          sync,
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

    return { date: dto.date, isFinal, window: { start, end }, pages: result };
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
    };
    await this.settingRepo.save({
      key: KPI_SETTINGS_KEY,
      value: JSON.stringify(config),
      description:
        'Cài đặt KPI cho trang Báo cáo KPI Fanpage (chung cho tất cả hoặc riêng từng Page)',
    });
    return this.getSettings();
  }

  async listDates() {
    const rows = await this.dailyRepo
      .createQueryBuilder('d')
      .select('d.report_date', 'date')
      .addSelect('MIN(d.is_final)', 'allFinal')
      .groupBy('d.report_date')
      .orderBy('d.report_date', 'DESC')
      .limit(60)
      .getRawMany<{ date: string | Date; allFinal: number | string }>();
    return {
      currentKpiDate: kpiDateOf(new Date()),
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

    const rows = pages.map((p) => {
      const d = byPage.get(p.id);
      const kpi = kpiForPage(config, p.id, p.ownerId);
      const clips = (d?.clips ?? []).map((c) => ({
        externalId: c.externalId,
        url: c.url,
        title: c.title,
        publishedAt: c.publishedAt,
        views: c.views,
        viewsText: c.viewsText,
        likes: c.likes,
        comments: c.comments,
        meetsViews: c.views >= kpi.minViews,
      }));
      const evaluation = d
        ? evaluateKpi(
            clips.map((c) => c.views),
            kpi,
          )
        : null;
      const ownerNames = p.owners?.length
        ? p.owners.map((o) => o.name)
        : p.owner
          ? [p.owner.name]
          : [];
      return {
        fanpageId: p.id,
        pageName: p.name,
        url: p.url,
        ownerId: p.ownerId,
        ownerNames,
        scanned: !!d,
        isFinal: d?.isFinal ?? false,
        scannedAt: d?.scannedAt ?? null,
        clipCount: d?.clipCount ?? 0,
        totalViews: d?.totalViews ?? 0,
        totalLikes: d?.totalLikes ?? 0,
        totalComments: d?.totalComments ?? 0,
        followers: d?.followers ?? null,
        newFollowers: d?.newFollowers ?? null,
        kpi,
        passed: evaluation?.passed ?? false,
        qualifiedClips: evaluation?.qualifiedClips ?? 0,
        reason: evaluation?.reason ?? 'Chưa có dữ liệu quét cho ngày này',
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
        pages: rows.length,
        scannedPages: scanned.length,
        passedPages: rows.filter((r) => r.passed).length,
        totalClips: rows.reduce((a, r) => a + r.clipCount, 0),
        totalViews: rows.reduce((a, r) => a + r.totalViews, 0),
      },
      rows,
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
    const dates = dateRange(from, to);

    const config = await this.getConfig();
    const qb = this.facebookPagesQuery()
      .leftJoinAndSelect('f.owner', 'owner')
      .leftJoinAndSelect('f.owners', 'owners')
      .orderBy('f.name', 'ASC');
    if (query.fanpageId) qb.andWhere('f.id = :fid', { fid: query.fanpageId });
    const pages = await qb.getMany();

    const dailies = pages.length
      ? await this.dailyRepo
          .createQueryBuilder('d')
          .where('d.fanpage_id IN (:...ids)', { ids: pages.map((p) => p.id) })
          .andWhere('d.report_date BETWEEN :from AND :to', { from, to })
          .getMany()
      : [];
    const clips = dailies.length
      ? await this.dataSource
          .getRepository(FanpageKpiClip)
          .createQueryBuilder('c')
          .select(['c.dailyId', 'c.views'])
          .where('c.daily_id IN (:...ids)', { ids: dailies.map((d) => d.id) })
          .getMany()
      : [];
    const viewsByDaily = new Map<number, number[]>();
    for (const c of clips) {
      const arr = viewsByDaily.get(c.dailyId) ?? [];
      arr.push(c.views);
      viewsByDaily.set(c.dailyId, arr);
    }

    const trend = buildTrend(
      dates,
      pages.map((p) => ({
        fanpageId: p.id,
        pageName: p.name,
        url: p.url,
        ownerNames: p.owners?.length ? p.owners.map((o) => o.name) : p.owner ? [p.owner.name] : [],
        kpi: kpiForPage(config, p.id, p.ownerId),
      })),
      dailies.map((d) => ({
        fanpageId: d.fanpageId,
        reportDate: this.dateStr(d.reportDate),
        isFinal: d.isFinal,
        clipCount: d.clipCount,
        totalViews: d.totalViews,
        totalLikes: d.totalLikes,
        totalComments: d.totalComments,
        followers: d.followers,
        newFollowers: d.newFollowers,
        clipViews: viewsByDaily.get(d.id) ?? [],
      })),
    );
    return { from, to, currentKpiDate: current, ...trend };
  }

  /**
   * Lần bot quét gần nhất của từng Page (cho trang Fanpage: cột "Bot quét", chi tiết Page). Chỉ người có `fanpage_kpi.view`.
   * Lấy dòng `fanpage_kpi_daily` có `scanned_at` mới nhất mỗi Page.
   */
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
    return { pages };
  }
}
