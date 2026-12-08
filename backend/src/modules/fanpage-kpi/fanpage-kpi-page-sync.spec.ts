import { FanpageKpiBotController } from './fanpage-kpi-bot.controller';
import { FanpageKpiService } from './fanpage-kpi.service';

describe('Đồng bộ Page với bot qua heartbeat (bot v1.0.5)', () => {
  const OLD = process.env.FANPAGE_KPI_BOT_SECRET;
  beforeAll(() => (process.env.FANPAGE_KPI_BOT_SECRET = 's3cret'));
  afterAll(() => (process.env.FANPAGE_KPI_BOT_SECRET = OLD));

  it('heartbeat / wait trả kèm danh sách Page + ngày gần nhất có số liệu; lỗi đọc Page không làm hỏng heartbeat', async () => {
    const pages = { count: 2, ids: [1, 9], lastDates: { 1: '2026-12-06', 9: null } };
    const service = { botPagesSync: jest.fn().mockResolvedValueOnce(pages).mockRejectedValueOnce(new Error('db')).mockResolvedValue(pages) };
    const control = { heartbeat: jest.fn().mockResolvedValue({ job: null, serverTime: 't' }), waitForJob: jest.fn().mockResolvedValue({ job: null, serverTime: 't' }) };
    const ctl = new FanpageKpiBotController(service as never, control as never);
    expect(await ctl.heartbeat('s3cret', { status: 'idle', pageCount: 2 } as never)).toEqual({ job: null, serverTime: 't', pages });
    expect(control.heartbeat).toHaveBeenCalledWith({ status: 'idle', pageCount: 2 });
    expect(await ctl.heartbeat('s3cret', { status: 'idle' } as never)).toEqual({ job: null, serverTime: 't' });
    expect(await ctl.wait('s3cret', { status: 'idle', waitSeconds: 10 } as never)).toMatchObject({ pages });
    expect(control.waitForJob).toHaveBeenCalledWith({ status: 'idle' }, 10);
  });

  it('botPagesSync: Page chưa có số liệu = null, ngày dạng Date / chuỗi đều về YYYY-MM-DD', async () => {
    const qb: any = {};
    for (const k of ['select', 'addSelect', 'where', 'groupBy']) qb[k] = jest.fn(() => qb);
    qb.getRawMany = jest.fn().mockResolvedValue([
      { fanpageId: '1', lastDate: '2026-12-06' },
      { fanpageId: 2, lastDate: new Date(2026, 11, 5) },
    ]);
    const dailyRepo = { createQueryBuilder: jest.fn(() => qb) };
    const svc = new FanpageKpiService({} as never, dailyRepo as never, {} as never, {} as never, {} as never);
    jest.spyOn(svc, 'botPageIds').mockResolvedValue([1, 2, 9]);
    await expect(svc.botPagesSync()).resolves.toEqual({ count: 3, ids: [1, 2, 9], lastDates: { 1: '2026-12-06', 2: '2026-12-05', 9: null } });
  });

  it('độ phủ: mốc = ngày đã chốt cũ nhất trong Workbase -> ngày mới nhất; Page mới / Page lỡ quét được liệt kê ngày thiếu', async () => {
    const pageQb: any = {};
    for (const k of ['select', 'orderBy']) pageQb[k] = jest.fn(() => pageQb);
    pageQb.getMany = jest.fn().mockResolvedValue([
      { id: 1, name: 'A' },
      { id: 2, name: 'B' },
      { id: 9, name: 'Page mới' },
    ]);
    const dQb: any = {};
    for (const k of ['select', 'addSelect', 'where', 'andWhere', 'groupBy']) dQb[k] = jest.fn(() => dQb);
    dQb.getRawOne = jest.fn().mockResolvedValue({ first: '2026-12-01', last: '2026-12-04' });
    const full = ['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04'];
    dQb.getRawMany = jest.fn().mockResolvedValue([
      ...full.map((date) => ({ fanpageId: 1, date })),
      ...['2026-12-01', '2026-12-04'].map((date) => ({ fanpageId: '2', date: new Date(`${date}T00:00:00`) })),
    ]);
    const svc = new FanpageKpiService({} as never, { createQueryBuilder: jest.fn(() => dQb) } as never, {} as never, {} as never, {} as never);
    jest.spyOn(svc as any, 'facebookPagesQuery').mockReturnValue(pageQb);
    await expect(svc.coverage()).resolves.toEqual({
      anchor: '2026-12-01',
      end: '2026-12-04',
      days: 4,
      total: 3,
      pages: [
        { id: 2, name: 'B', haveDays: 2, missingDates: ['2026-12-02', '2026-12-03'] },
        { id: 9, name: 'Page mới', haveDays: 0, missingDates: full },
      ],
      noReels: [],
      suspectHidden: [],
    });
    // khung dài quá maxDays -> giữ các ngày gần mốc cuối
    expect((await svc.coverage({ maxDays: 2 })).anchor).toBe('2026-12-03');
    // khoảng ngày người dùng chọn
    expect((await svc.coverage({ from: '2026-12-02', to: '2026-12-02' })).pages.map((p) => p.id)).toEqual([2, 9]);
    const web = await svc.pagesMissingData();
    expect(web).toMatchObject({ reference: '2026-12-04', anchor: '2026-12-01', total: 3 });
    expect(web.missing[1]).toMatchObject({ name: 'Page mới', missingDays: 4, firstMissing: '2026-12-01' });
  });

  it('dấu Page: Page chưa có reel bỏ khỏi danh sách thiếu; ngày trước reel đầu tiên không tính thiếu', async () => {
    const pageQb: any = {};
    for (const k of ['select', 'orderBy']) pageQb[k] = jest.fn(() => pageQb);
    pageQb.getMany = jest.fn().mockResolvedValue([
      { id: 1, name: 'A' },
      { id: 2, name: 'Mới 3 ngày' },
      { id: 9, name: 'Chưa có reel' },
    ]);
    const dQb: any = {};
    for (const k of ['select', 'addSelect', 'where', 'andWhere', 'groupBy']) dQb[k] = jest.fn(() => dQb);
    dQb.getRawOne = jest.fn().mockResolvedValue({ first: '2026-12-01', last: '2026-12-04' });
    dQb.getRawMany = jest.fn().mockResolvedValue(['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04'].map((date) => ({ fanpageId: 1, date })));
    const since = new Date('2026-12-05T02:00:00Z');
    const stateRepo = {
      find: jest.fn().mockResolvedValue([
        { fanpageId: 2, noReelsAt: null, firstReelDate: '2026-12-03', checkedAt: since },
        { fanpageId: 9, noReelsAt: since, firstReelDate: null, checkedAt: since },
      ]),
    };
    const svc = new FanpageKpiService({} as never, { createQueryBuilder: jest.fn(() => dQb) } as never, {} as never, {} as never, {
      getRepository: () => stateRepo,
    } as never);
    jest.spyOn(svc as any, 'facebookPagesQuery').mockReturnValue(pageQb);
    const cov = await svc.coverage();
    expect(cov.pages).toEqual([{ id: 2, name: 'Mới 3 ngày', haveDays: 0, missingDates: ['2026-12-03', '2026-12-04'], firstReelDate: '2026-12-03' }]);
    expect(cov.noReels).toEqual([{ id: 9, name: 'Chưa có reel', since, checkedAt: since }]);
    expect(cov.total).toBe(3);
  });
});
