import { FanpageKpiBotControlService } from './fanpage-kpi-bot-control.service';
import { BOT_STATE_KEY } from './fanpage-kpi-bot-state';

describe('FanpageKpiBotControlService.waitForJob (chờ tín hiệu)', () => {
  const make = (rows: Array<string | null>) => {
    const settingRepo = { findOne: jest.fn() };
    rows.forEach((v) =>
      settingRepo.findOne.mockResolvedValueOnce(
        v == null ? null : { key: BOT_STATE_KEY, value: v },
      ),
    );
    settingRepo.findOne.mockResolvedValue(null);
    const svc = new FanpageKpiBotControlService(
      settingRepo as never,
      {} as never,
      {} as never,
      { save: jest.fn(), create: (x: unknown) => x } as never,
    );
    const heartbeat = jest.spyOn(svc, 'heartbeat');
    return { svc, heartbeat, settingRepo };
  };
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('có yêu cầu ngay lần đầu -> trả job, không chờ', async () => {
    const { svc, heartbeat } = make([]);
    heartbeat.mockResolvedValueOnce({
      job: { id: 'j1' } as never,
      serverTime: '',
    });
    await expect(svc.waitForJob({ status: 'idle' }, 25)).resolves.toMatchObject(
      { job: { id: 'j1' } },
    );
    expect(heartbeat).toHaveBeenCalledTimes(1);
  });

  it('chưa có -> chờ, Admin bấm Quét giữa chừng -> nhận việc ngay', async () => {
    const { svc, heartbeat } = make([
      JSON.stringify({ request: null }),
      JSON.stringify({
        request: {
          id: 'r1',
          mode: 'today',
          requestedAt: new Date().toISOString(),
        },
      }),
    ]);
    heartbeat
      .mockResolvedValueOnce({ job: null, serverTime: '' })
      .mockResolvedValueOnce({ job: { id: 'r1' } as never, serverTime: '' });
    const p = svc.waitForJob({ status: 'idle' }, 25);
    await jest.advanceTimersByTimeAsync(4100);
    await expect(p).resolves.toMatchObject({ job: { id: 'r1' } });
    expect(heartbeat).toHaveBeenCalledTimes(2);
  });

  it('hết thời gian chờ mà không có việc -> job null; bot đang quét thì không chờ', async () => {
    const { svc, heartbeat } = make([]);
    heartbeat.mockResolvedValue({ job: null, serverTime: '' });
    const p = svc.waitForJob({ status: 'idle' }, 6);
    await jest.advanceTimersByTimeAsync(7000);
    await expect(p).resolves.toMatchObject({ job: null });
    const busy = await svc.waitForJob({ status: 'running' }, 25);
    expect(busy.job).toBeNull();
  });
});

describe('FanpageKpiBotControlService: báo NGAY tình trạng tài khoản Facebook của bot', () => {
  const setup = (prevFb: string | null) => {
    const notifications = { isEnabled: () => true, emitNow: jest.fn().mockResolvedValue(undefined) };
    const permissions = { hasPermission: jest.fn(async (role: string) => ({ allowed: role === 'manager', scope: null })) };
    const userRepo = {
      find: jest.fn().mockResolvedValue([
        { id: 1, role: 'admin', isRootAdmin: true },
        { id: 2, role: 'manager', departmentId: 3, positionId: null, isRootAdmin: false },
        { id: 3, role: 'employee', departmentId: 3, positionId: null, isRootAdmin: false },
      ]),
    };
    const svc = new FanpageKpiBotControlService({} as never, {} as never, {} as never, {} as never, notifications as never, permissions as never, userRepo as never);
    const state: any = { heartbeat: prevFb ? { at: '', status: 'idle', facebook: { status: prevFb } } : null, request: null, runs: [] };
    jest.spyOn(svc as any, 'mutate').mockImplementation(async (fn: any) => fn(state, new Date()));
    return { svc, notifications };
  };
  const flush = () => new Promise((r) => setImmediate(r));

  it('ok -> bị bắt xác minh: báo root admin + người có quyền fanpage_kpi.manage (1 lần)', async () => {
    const { svc, notifications } = setup('ok');
    const fb = { status: 'checkpoint' as const, checkedAt: '2026-12-07T05:00:00.000Z' };
    await svc.heartbeat({ status: 'idle', host: 'Win165377', facebook: fb });
    await flush();
    expect(notifications.emitNow).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'fanpage_kpi.bot_account',
        recipients: { fanpageKpi: { managerIds: [1, 2] } },
        params: { fbStatus: 'checkpoint', host: 'Win165377' },
        dedupeSuffix: 'checkpoint:2026-12-07T05:00:00.000Z',
      }),
    );
    // heartbeat kế tiếp vẫn checkpoint -> không báo lại
    await svc.heartbeat({ status: 'idle', facebook: fb });
    await flush();
    expect(notifications.emitNow).toHaveBeenCalledTimes(1);
  });

  it('bot bản cũ (không gửi facebook) / vẫn tốt -> không báo', async () => {
    const { svc, notifications } = setup('ok');
    await svc.heartbeat({ status: 'idle' });
    await svc.heartbeat({ status: 'idle', facebook: { status: 'ok' } });
    await flush();
    expect(notifications.emitNow).not.toHaveBeenCalled();
  });
});
