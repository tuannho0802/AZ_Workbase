jest.mock('./fanpage-kpi-sync', () => ({
  ...jest.requireActual('./fanpage-kpi-sync'),
  applyKpiSync: jest.fn(async () => ({
    postsCreated: 0,
    postsUpdated: 0,
    postsSkipped: 0,
    followers: 'none',
  })),
}));

import { Fanpage } from '../../database/entities/fanpage.entity';
import { FanpageKpiClip } from '../../database/entities/fanpage-kpi-clip.entity';
import { FanpageKpiDaily } from '../../database/entities/fanpage-kpi-daily.entity';
import { FanpageKpiService } from './fanpage-kpi.service';

/**
 * DB giả mô phỏng MySQL InnoDB (REPEATABLE READ): mỗi transaction đọc 1 snapshot chụp ở câu đọc THƯỜNG đầu tiên,
 * câu đọc có khoá (FOR UPDATE) không tạo snapshot và chờ khoá dòng; khoá giữ tới khi transaction kết thúc;
 * commit kiểm tra khoá UNIQUE (fanpage_id, report_date).
 */
function mysqlLikeDb() {
  const committed = { daily: [] as any[], clips: [] as any[] };
  let nextId = 1;
  const rowLocks = new Map<number, Promise<void>>();
  const tick = () => new Promise((r) => setImmediate(r));

  const transaction = async (fn: (em: unknown) => Promise<unknown>) => {
    let snap: { daily: any[]; clips: any[] } | null = null;
    const view = () =>
      (snap ??= {
        daily: committed.daily.map((d) => ({ ...d })),
        clips: committed.clips.map((c) => ({ ...c })),
      });
    const releases: Array<() => void> = [];
    const em: any = {
      find: async (E: unknown, opt: any) => {
        await tick();
        if (E === Fanpage && opt?.lock) {
          for (const id of opt.where.id.value as number[]) {
            while (rowLocks.has(id)) await rowLocks.get(id);
            let release!: () => void;
            rowLocks.set(id, new Promise<void>((r) => (release = r)));
            releases.push(() => {
              rowLocks.delete(id);
              release();
            });
          }
          return [];
        }
        if (E === FanpageKpiClip)
          return view()
            .clips.filter((c) => c.dailyId === opt.where.dailyId)
            .map((c) => ({ ...c }));
        return [];
      },
      findOne: async (E: unknown, opt: any) => {
        await tick();
        const w = opt.where;
        if (E === FanpageKpiDaily)
          return (
            view().daily.find(
              (d) =>
                d.fanpageId === w.fanpageId && d.reportDate === w.reportDate,
            ) ?? null
          );
        return null;
      },
      create: (_E: unknown, v: any) => ({ ...v }),
      save: async (_E: unknown, v: any) => {
        await tick();
        const t = view();
        if (!v.id) {
          v.id = nextId++;
          v.__new = true;
          t.daily.push(v);
        } else Object.assign(t.daily.find((d) => d.id === v.id) ?? {}, v);
        return v;
      },
      delete: async (E: unknown, w: any) => {
        await tick();
        if (E === FanpageKpiClip)
          view().clips = view().clips.filter((c) => c.dailyId !== w.dailyId);
      },
      insert: async (E: unknown, v: any) => {
        await tick();
        if (E === FanpageKpiClip) view().clips.push(...v);
      },
    };
    try {
      const r = await fn(em);
      const t = view();
      for (const d of t.daily.filter((x) => x.__new))
        if (
          committed.daily.some(
            (c) => c.fanpageId === d.fanpageId && c.reportDate === d.reportDate,
          )
        )
          throw new Error(
            "ER_DUP_ENTRY: Duplicate entry for key 'UQ_fanpage_kpi_daily_page_date'",
          );
      const ids = new Set(t.daily.map((d) => d.id));
      committed.daily = [
        ...committed.daily.filter((d) => !ids.has(d.id)),
        ...t.daily.map(({ __new, ...d }) => d),
      ];
      const dailyIds = new Set(t.daily.map((d) => d.id));
      committed.clips = [
        ...committed.clips.filter((c) => !dailyIds.has(c.dailyId)),
        ...t.clips.filter((c) => dailyIds.has(c.dailyId)),
      ];
      return r;
    } finally {
      releases.forEach((rel) => rel());
    }
  };
  const fanpageRepo: any = {
    find: jest.fn(async () => [
      {
        id: 7,
        name: 'Vàng Mỗi Ngày',
        url: 'https://www.facebook.com/vangmoingay',
        platform: { id: 1, name: 'Facebook' },
      },
    ]),
  };
  const service = new FanpageKpiService(
    fanpageRepo,
    {} as any,
    {} as any,
    {} as any,
    { transaction } as any,
  );
  return { committed, service };
}

const DATE = '2026-12-01';
const at = (h: number) => new Date(Date.UTC(2026, 11, 1, 2 + h)).toISOString();
const clip = (id: string, views: number) => ({
  externalId: id,
  url: null,
  title: null,
  publishedAt: at(1),
  views,
  viewsText: null,
  likes: 1,
  comments: 0,
  shares: 0,
});

describe('KPI Fanpage ingest: bot gửi lại khi lần đầu chưa xong (timeout -> thử lại) / 2 lượt chồng nhau', () => {
  it('2 lần gửi CÙNG (Page, ngày) chạy song song, ngày chưa có dòng -> cả 2 thành công, 1 dòng, clip không nhân đôi', async () => {
    const { committed, service } = mysqlLikeDb();
    const dto = {
      date: DATE,
      pages: [{ fanpageId: 7, clips: [clip('a', 100), clip('b', 50)] }],
    } as any;
    const results = await Promise.allSettled([
      service.ingest(dto),
      service.ingest(dto),
    ]);
    expect(results.map((r) => r.status)).toEqual(['fulfilled', 'fulfilled']);
    expect(committed.daily).toHaveLength(1);
    expect(committed.daily[0]).toMatchObject({ clipCount: 2, totalViews: 150 });
    expect(committed.clips.map((c) => c.externalId).sort()).toEqual(['a', 'b']);
  });

  it('lần gửi sau thấy kết quả lần trước (không đọc snapshot cũ): lần 2 ghi đè số mới', async () => {
    const { committed, service } = mysqlLikeDb();
    await Promise.all([
      service.ingest({
        date: DATE,
        pages: [{ fanpageId: 7, clips: [clip('a', 100)] }],
      } as any),
      service.ingest({
        date: DATE,
        pages: [{ fanpageId: 7, clips: [clip('a', 120)] }],
      } as any),
    ]);
    expect(committed.daily).toHaveLength(1);
    expect(committed.clips).toHaveLength(1);
    expect(committed.daily[0].totalViews).toBe(120);
  });
});
