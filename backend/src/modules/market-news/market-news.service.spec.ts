import { MarketNewsService, linkHash, startOfWeekVn } from './market-news.service';
import { NEWS_FEEDS, FF_CALENDAR_URL } from './market-news.constants';

jest.mock('@vercel/functions', () => ({ waitUntil: jest.fn() }));

const rss = (items: Array<{ t: string; l: string; d?: string }>) =>
  `<rss><channel>${items.map((i) => `<item><title>${i.t}</title><link>${i.l}</link><pubDate>${i.d ?? '2026-12-14 03:00:00'}</pubDate></item>`).join('')}</channel></rss>`;

function build() {
  const newsRepo = {
    find: jest.fn().mockResolvedValue([]),
    upsert: jest.fn().mockResolvedValue(undefined),
    delete: jest.fn().mockResolvedValue({ affected: 2 }),
    createQueryBuilder: jest.fn(),
  };
  const em = { delete: jest.fn(), insert: jest.fn() };
  const eventRepo = {
    delete: jest.fn().mockResolvedValue({ affected: 1 }),
    manager: { transaction: jest.fn(async (cb: (e: typeof em) => Promise<void>) => cb(em)) },
    createQueryBuilder: jest.fn(),
  };
  const runRepo = {
    findOne: jest.fn().mockResolvedValue(null),
    create: jest.fn((x) => x),
    save: jest.fn(async (x) => ({ id: 5, ...x })),
    update: jest.fn(),
    delete: jest.fn().mockResolvedValue({ affected: 0 }),
  };
  const fetcher = { text: jest.fn(), json: jest.fn() };
  const svc = new MarketNewsService(newsRepo as never, eventRepo as never, runRepo as never, fetcher as never);
  return { svc, newsRepo, eventRepo, em, runRepo, fetcher };
}

describe('MarketNewsService.syncNews', () => {
  it('gộp bài trùng giữa các feed thành 1 dòng (nhiều danh mục), giữ danh mục cũ trong DB, đếm đúng số bài MỚI', async () => {
    const { svc, newsRepo, fetcher } = build();
    fetcher.text.mockImplementation(async (url: string) => {
      if (url === NEWS_FEEDS[0].url) return rss([{ t: 'A', l: 'https://vn.investing.com/a' }, { t: 'B', l: 'https://vn.investing.com/b' }]);
      if (url === NEWS_FEEDS[1].url) return rss([{ t: 'A', l: 'https://vn.investing.com/a' }]);
      return rss([]);
    });
    newsRepo.find.mockResolvedValue([{ id: 1, linkHash: linkHash('https://vn.investing.com/b'), categories: 'world' }]);

    const res = await svc.syncNews(new Date('2026-12-14T04:00:00Z'));

    const rows = newsRepo.upsert.mock.calls[0][0] as Array<{ linkHash: string; categories: string }>;
    const a = rows.find((r) => r.linkHash === linkHash('https://vn.investing.com/a'))!;
    const b = rows.find((r) => r.linkHash === linkHash('https://vn.investing.com/b'))!;
    expect(rows).toHaveLength(2);
    expect(a.categories).toBe(`${NEWS_FEEDS[0].code},${NEWS_FEEDS[1].code}`);
    expect(b.categories).toBe(`world,${NEWS_FEEDS[0].code}`);
    expect(newsRepo.upsert.mock.calls[0][1]).toEqual(expect.objectContaining({ conflictPaths: ['linkHash'] }));
    expect(res.affected).toBe(1); // chỉ A là mới
    expect(res.status).toBe('partial'); // các feed còn lại rỗng
  });

  it('1 feed lỗi mạng không làm hỏng các feed khác -> partial; tất cả lỗi -> failed, không ghi gì', async () => {
    const { svc, newsRepo, fetcher } = build();
    fetcher.text.mockImplementation(async (url: string) => {
      if (url === NEWS_FEEDS[0].url) throw new Error('HTTP 403 khi tải vn.investing.com');
      return rss([{ t: url, l: `${url}#x` }]);
    });
    const ok = await svc.syncNews(new Date('2026-12-14T04:00:00Z'));
    expect(ok.status).toBe('partial');
    expect(ok.errors[0]).toContain('HTTP 403');
    expect(ok.affected).toBe(NEWS_FEEDS.length - 1);

    newsRepo.upsert.mockClear();
    fetcher.text.mockRejectedValue(new Error('down'));
    const bad = await svc.syncNews();
    expect(bad).toMatchObject({ status: 'failed', affected: 0 });
    expect(bad.errors).toHaveLength(NEWS_FEEDS.length);
    expect(newsRepo.upsert).not.toHaveBeenCalled();
  });

  it('bỏ bài có ngày "tương lai" vô lý (> 1 ngày)', async () => {
    const { svc, newsRepo, fetcher } = build();
    fetcher.text.mockResolvedValue(rss([{ t: 'X', l: 'https://x.com/1', d: '2030-01-01 00:00:00' }]));
    await svc.syncNews(new Date('2026-12-14T04:00:00Z'));
    expect(newsRepo.upsert).not.toHaveBeenCalled();
  });
});

describe('MarketNewsService.syncCalendar', () => {
  it('THAY THẾ cả khoảng feed bao phủ trong 1 transaction: xoá [min, max] rồi ghi lại', async () => {
    const { svc, em, fetcher } = build();
    fetcher.json.mockResolvedValue([
      { title: 'CPI m/m', country: 'USD', date: '2026-12-15T08:30:00-05:00', impact: 'High' },
      { title: 'GDP q/q', country: 'EUR', date: '2026-12-14T05:00:00-05:00', impact: 'Medium' },
    ]);
    const res = await svc.syncCalendar();
    expect(fetcher.json).toHaveBeenCalledWith(FF_CALENDAR_URL);
    const where = em.delete.mock.calls[0][1].eventAt;
    expect(where._value).toEqual([new Date('2026-12-14T10:00:00Z'), new Date('2026-12-15T13:30:00Z')]);
    expect(em.insert.mock.calls[0][1]).toHaveLength(2);
    expect(em.delete.mock.invocationCallOrder[0]).toBeLessThan(em.insert.mock.invocationCallOrder[0]);
    expect(res).toEqual({ status: 'success', affected: 2, errors: [] });
  });

  it('feed rỗng / lỗi -> failed và KHÔNG xoá dữ liệu cũ', async () => {
    const { svc, em, eventRepo, fetcher } = build();
    fetcher.json.mockResolvedValueOnce([]);
    expect((await svc.syncCalendar()).status).toBe('failed');
    fetcher.json.mockRejectedValueOnce(new Error('HTTP 429'));
    expect(await svc.syncCalendar()).toMatchObject({ status: 'failed', errors: ['HTTP 429'] });
    expect(eventRepo.manager.transaction).not.toHaveBeenCalled();
    expect(em.delete).not.toHaveBeenCalled();
  });
});

describe('MarketNewsService.syncAll', () => {
  it('lượt khác đang chạy (< 10 phút) -> skipped RUNNING, không gọi nguồn', async () => {
    const { svc, runRepo, fetcher } = build();
    runRepo.findOne.mockResolvedValueOnce({ id: 1, startedAt: new Date(Date.now() - 60_000) });
    expect(await svc.syncAll('cron')).toEqual({ skipped: 'RUNNING' });
    expect(fetcher.text).not.toHaveBeenCalled();
  });

  it('ghi cron_runs (running -> kết quả) cho tin + lịch; cleanup chỉ khi được yêu cầu', async () => {
    const { svc, runRepo, fetcher, newsRepo } = build();
    runRepo.findOne.mockResolvedValueOnce({ id: 1, startedAt: new Date(Date.now() - 3600_000) }); // "running" chết -> không chặn
    fetcher.text.mockResolvedValue(rss([]));
    fetcher.json.mockResolvedValue([]);
    const res = await svc.syncAll('cron');
    expect(res.cleanup).toBeUndefined();
    expect(runRepo.save).toHaveBeenCalledTimes(2);
    expect(runRepo.save.mock.calls.map((c) => c[0].target)).toEqual(['news', 'calendar']);
    expect(runRepo.update).toHaveBeenCalledWith(5, expect.objectContaining({ status: 'failed', message: expect.stringContaining('trigger=cron') }));
    expect(newsRepo.delete).not.toHaveBeenCalled();

    const daily = await svc.syncAll('cron_daily', { cleanup: true });
    expect(daily.cleanup).toEqual({ news: 2, calendar: 1 });
  });
});

describe('MarketNewsService.refreshInBackgroundIfStale', () => {
  const now = new Date('2026-12-14T10:00:00Z');
  const ago = (min: number) => ({ id: 1, status: 'success', startedAt: new Date(now.getTime() - min * 60_000) });

  it.each([
    ['chưa từng đồng bộ', null, null, true],
    ['thành công 1 tiếng trước', ago(60), ago(60), false],
    ['thành công 4 tiếng trước, thử gần nhất 4 tiếng', ago(240), ago(240), true],
    ['thành công 4 tiếng trước nhưng vừa thử (lỗi) 10 phút trước', ago(10), ago(240), false],
  ])('%s', async (_n, lastAny, lastOk, expected) => {
    const { svc, runRepo } = build();
    runRepo.findOne.mockImplementation(async (opts: { where: { status?: unknown } }) => (opts.where.status ? lastOk : lastAny));
    const spy = jest.spyOn(svc, 'syncAll').mockResolvedValue({});
    expect(await svc.refreshInBackgroundIfStale(now)).toBe(expected);
    expect(spy).toHaveBeenCalledTimes(expected ? 1 : 0);
  });
});

describe('startOfWeekVn', () => {
  it('Thứ 2 00:00 giờ VN (= Chủ nhật 17:00 UTC)', () => {
    expect(startOfWeekVn(new Date('2026-12-14T03:00:00Z')).toISOString()).toBe('2026-12-13T17:00:00.000Z'); // T2 10:00 VN
    expect(startOfWeekVn(new Date('2026-12-13T16:59:00Z')).toISOString()).toBe('2026-12-06T17:00:00.000Z'); // CN 23:59 VN
    expect(startOfWeekVn(new Date('2026-12-13T17:00:00Z')).toISOString()).toBe('2026-12-13T17:00:00.000Z'); // T2 00:00 VN
  });
});

describe('MarketNewsService.listNews', () => {
  it('lọc danh mục bằng FIND_IN_SET, escape ký tự LIKE trong ô tìm, giới hạn limit 100', async () => {
    const { svc, newsRepo } = build();
    const qb: Record<string, jest.Mock> = {};
    for (const k of ['orderBy', 'addOrderBy', 'andWhere', 'skip', 'take']) qb[k] = jest.fn(() => qb);
    qb.getManyAndCount = jest.fn().mockResolvedValue([[{ id: 1, title: 't', link: 'l', imageUrl: null, author: null, categories: 'forex,economy', publishedAt: new Date() }], 1]);
    newsRepo.createQueryBuilder.mockReturnValue(qb);

    const res = await svc.listNews({ category: 'forex', search: '50%_off', limit: 500, page: 2 });

    expect(qb.andWhere).toHaveBeenCalledWith('FIND_IN_SET(:cat, n.categories) > 0', { cat: 'forex' });
    expect(qb.andWhere).toHaveBeenCalledWith('n.title LIKE :q', { q: '%50\\%\\_off%' });
    expect(qb.take).toHaveBeenCalledWith(100);
    expect(qb.skip).toHaveBeenCalledWith(100);
    expect(res.items[0].categories).toEqual(['forex', 'economy']);
  });
});
