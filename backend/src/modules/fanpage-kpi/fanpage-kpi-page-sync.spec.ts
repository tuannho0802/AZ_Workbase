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
});
