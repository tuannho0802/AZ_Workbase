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

describe('FanpageKpiBotControlService: báo sự cố bot + nhắc sau lượt tối', () => {
  const setup = (state: any) => {
    const notifications = { isEnabled: () => true, emitNow: jest.fn().mockResolvedValue(undefined) };
    const permissions = { hasPermission: jest.fn(async () => ({ allowed: false, scope: null })) };
    const userRepo = { find: jest.fn().mockResolvedValue([{ id: 1, role: 'admin', isRootAdmin: true }]) };
    const runRepo = { save: jest.fn(), create: (x: unknown) => x };
    const reminders = { runDueReminders: jest.fn().mockResolvedValue({ pastCutoff: true, silentPageIds: [], atRiskPageIds: [], unscannedPageIds: [] }) };
    const svc = new FanpageKpiBotControlService(
      {} as never, {} as never, {} as never, runRepo as never,
      notifications as never, permissions as never, userRepo as never, reminders as never,
    );
    jest.spyOn(svc as any, 'mutate').mockImplementation(async (fn: any) => fn(state, new Date()));
    const types = () => notifications.emitNow.mock.calls.map((c) => `${c[0].type}:${c[0].params.kind ?? ''}`);
    return { svc, notifications, reminders, runRepo, types };
  };
  const minAgo = (m: number) => new Date(Date.now() - m * 60000).toISOString();

  it('heartbeat v1.0.7 không còn chạy lượt -> đóng lượt, ghi lịch sử, báo "stalled"', async () => {
    const state = { heartbeat: null, request: null, runs: [{ id: 'r1', source: 'schedule', mode: 'today', startedAt: minAgo(5), status: 'running' }] };
    const { svc, runRepo, types } = setup(state);
    await svc.heartbeat({ status: 'idle', runTracking: true, activeRunId: null });
    expect(runRepo.save).toHaveBeenCalledWith(expect.objectContaining({ id: 'r1', status: 'failed' }));
    expect(types()).toEqual(['fanpage_kpi.bot_alert:stalled']);
  });

  it('đã báo offline -> heartbeat kế tiếp báo "online" 1 lần', async () => {
    const state: any = { heartbeat: { at: minAgo(50), status: 'idle' }, request: null, runs: [], alerts: { offlineHbAt: minAgo(50) } };
    const { svc, types } = setup(state);
    await svc.heartbeat({ status: 'idle' });
    await svc.heartbeat({ status: 'idle' });
    expect(types()).toEqual(['fanpage_kpi.bot_alert:online']);
  });

  it('lượt tối thành công -> nhắc "chưa đăng bài" ngay; lượt lỗi -> báo run_failed, không nhắc', async () => {
    const state: any = {
      heartbeat: { at: minAgo(0), status: 'running' },
      request: null,
      runs: [
        { id: 'a', source: 'schedule', mode: 'today', startedAt: minAgo(20), status: 'running' },
        { id: 'b', source: 'schedule', mode: 'today', startedAt: minAgo(20), status: 'running' },
      ],
    };
    const { svc, reminders, types } = setup(state);
    await svc.finishRun('a', { status: 'success', pagesOk: 40 });
    expect(reminders.runDueReminders).toHaveBeenCalledTimes(1);
    await svc.finishRun('b', { status: 'failed', message: 'timeout' });
    expect(reminders.runDueReminders).toHaveBeenCalledTimes(1);
    expect(types()).toEqual(['fanpage_kpi.bot_alert:run_failed']);
  });

  it('watchdog: bot mất liên lạc 40 phút -> báo offline 1 lần', async () => {
    const state: any = { heartbeat: { at: minAgo(40), status: 'idle', pollSeconds: 60 }, request: null, runs: [] };
    const { svc, types } = setup(state);
    await svc.watchdog();
    await svc.watchdog();
    expect(types()).toEqual(['fanpage_kpi.bot_alert:offline']);
  });

  it('lượt lịch lỡ: báo khi bot đang liên lạc đều; bot vừa liên lạc lại sau quãng mất liên lạc -> chưa báo', async () => {
    const at = new Date();
    const vn = new Date(at.getTime() + 7 * 3600_000);
    const past = new Date(at.getTime() - 40 * 60000 + 7 * 3600_000); // giờ VN 40 phút trước
    if (past.getUTCDate() !== vn.getUTCDate()) return; // sát nửa đêm VN: bỏ qua
    const hhmm = `${String(past.getUTCHours()).padStart(2, '0')}:${String(past.getUTCMinutes()).padStart(2, '0')}`;
    const schedule = { enabled: true, evening: hhmm };
    const back: any = { heartbeat: { at: minAgo(60), status: 'idle', pollSeconds: 60, schedule }, request: null, runs: [] };
    const a = setup(back);
    await a.svc.heartbeat({ status: 'idle', pollSeconds: 60, schedule });
    expect(a.types()).toEqual([]);
    const steady: any = { heartbeat: { at: minAgo(1), status: 'idle', pollSeconds: 60, schedule }, request: null, runs: [] };
    const b = setup(steady);
    await b.svc.heartbeat({ status: 'idle', pollSeconds: 60, schedule });
    await b.svc.heartbeat({ status: 'idle', pollSeconds: 60, schedule });
    expect(b.types()).toEqual(['fanpage_kpi.bot_alert:missed_slot']);
  });
});
