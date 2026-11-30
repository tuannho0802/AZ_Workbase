import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { Brackets, DataSource, In, IsNull, Repository } from 'typeorm';
import { Fanpage } from '../../database/entities/fanpage.entity';
import { FanpageKpiDaily } from '../../database/entities/fanpage-kpi-daily.entity';
import { FanpageKpiClip } from '../../database/entities/fanpage-kpi-clip.entity';
import { Setting } from '../../database/entities/setting.entity';
import { User } from '../../database/entities/user.entity';
import {
  IngestFanpageKpiDto,
  UpdateFanpageKpiSettingsDto,
} from './dto/fanpage-kpi.dto';
import {
  FanpageKpiConfig,
  evaluateKpi,
  kpiForOwner,
  parseKpiConfig,
} from './fanpage-kpi-evaluate';
import { kpiDateOf, kpiWindow, previousDate } from './fanpage-kpi-window';
import { applyKpiSync, KpiSyncResult } from './fanpage-kpi-sync';

export const KPI_SETTINGS_KEY = 'fanpage_kpi.config';

@Injectable()
export class FanpageKpiService {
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
          select: ['id'],
        })
      : [];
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

  async getSettings() {
    const config = await this.getConfig();
    const owners = await this.facebookPagesQuery()
      .innerJoin('f.owner', 'o')
      .select(['o.id AS id', 'o.name AS name'])
      .distinct(true)
      .orderBy('o.name', 'ASC')
      .getRawMany<{ id: number; name: string }>();
    return {
      config,
      owners: owners.map((o) => ({ id: Number(o.id), name: o.name })),
    };
  }

  async updateSettings(dto: UpdateFanpageKpiSettingsDto) {
    const perUser: FanpageKpiConfig['perUser'] = {};
    for (const p of dto.perUser) {
      const entry: { minClips?: number; minViews?: number } = {};
      if (p.minClips != null) entry.minClips = p.minClips;
      if (p.minViews != null) entry.minViews = p.minViews;
      if (Object.keys(entry).length) perUser[String(p.userId)] = entry;
    }
    const config: FanpageKpiConfig = {
      mode: dto.mode,
      all: { minClips: dto.all.minClips, minViews: dto.all.minViews },
      perUser,
    };
    await this.settingRepo.save({
      key: KPI_SETTINGS_KEY,
      value: JSON.stringify(config),
      description:
        'Cài đặt KPI cho trang Báo cáo KPI Fanpage (chung hoặc riêng từng người phụ trách)',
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
      const kpi = kpiForOwner(config, p.ownerId);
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
