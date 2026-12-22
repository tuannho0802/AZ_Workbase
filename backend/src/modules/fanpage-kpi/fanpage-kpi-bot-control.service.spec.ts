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

  it('ok -> bị bắt xác minh: chưa chỉ định người nhận -> chỉ báo Admin gốc (1 lần)', async () => {
    const { svc, notifications } = setup('ok');
    const fb = { status: 'checkpoint' as const, checkedAt: '2026-12-07T05:00:00.000Z' };
    await svc.heartbeat({ status: 'idle', host: 'Win165377', facebook: fb });
    await flush();
    expect(notifications.emitNow).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'fanpage_kpi.bot_account',
        recipients: { fanpageKpi: { managerIds: [1] } },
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

  it('heartbeat v1.0.7 không còn chạy lượt -> đóng lượt, ghi lịch sử; báo "stalled" khi khung gom 10 phút tới hạn', async () => {
    const state: any = { heartbeat: null, request: null, runs: [{ id: 'r1', source: 'schedule', mode: 'today', startedAt: minAgo(5), status: 'running' }] };
    const { svc, runRepo, types } = setup(state);
    await svc.heartbeat({ status: 'idle', runTracking: true, activeRunId: null });
    expect(runRepo.save).toHaveBeenCalledWith(expect.objectContaining({ id: 'r1', status: 'failed' }));
    expect(types()).toEqual([]);
    expect(state.alerts.runDigest.count).toBe(1);
    state.alerts.runDigest.since = minAgo(11);
    await svc.watchdog();
    expect(types()).toEqual(['fanpage_kpi.bot_alert:stalled']);
  });

  it('nhiều lượt lỗi liên tiếp (bù từng Page mới) -> GOM thành 1 thông báo "runs_digest" nêu các Page', async () => {
    const state: any = {
      heartbeat: { at: minAgo(0), status: 'running', host: 'Win165377' },
      request: null,
      runs: ['a', 'b', 'c'].map((id) => ({ id, source: 'schedule', mode: 'newpages', startedAt: minAgo(3), status: 'running' })),
    };
    const { svc, notifications, types } = setup(state);
    for (const [id, name] of [['a', 'Nhịp Đập Giá'], ['b', 'Tâm Điểm Thị'], ['c', 'GenZ Hiểu Vàng']])
      await svc.finishRun(id, { status: 'failed', message: 'Đã gửi (không có): 0/1 Page OK', pages: [{ fanpageId: 1, name, ok: false, error: 'x' }] });
    expect(types()).toEqual([]);
    state.alerts.runDigest.since = minAgo(11);
    await svc.heartbeat({ status: 'idle' });
    expect(types()).toEqual(['fanpage_kpi.bot_alert:runs_digest']);
    expect(notifications.emitNow.mock.calls[0][0].params).toMatchObject({ count: 3, failed: 3, pages: 'Nhịp Đập Giá, Tâm Điểm Thị, GenZ Hiểu Vàng' });
  });

  it('dừng bằng tay trên máy bot (v1.0.8) -> không báo sự cố', async () => {
    const state: any = { heartbeat: { at: minAgo(0), status: 'running' }, request: null, runs: [{ id: 's', source: 'schedule', mode: 'today', startedAt: minAgo(3), status: 'running' }] };
    const { svc } = setup(state);
    await svc.finishRun('s', { status: 'failed', message: 'Đã dừng bằng tay (bấm "Dừng quét" trên máy bot) sau 2/40 Page.' });
    expect(state.alerts?.runDigest).toBeUndefined();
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
    expect(state.alerts.runDigest.items[0]).toMatchObject({ kind: 'run_failed' });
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

describe('FanpageKpiBotControlService: người nhận thông báo bot (chỉ định)', () => {
  const users = [
    { id: 1, name: 'Root', isRootAdmin: true },
    { id: 2, name: 'Lan', isRootAdmin: false },
    { id: 3, name: 'Minh', isRootAdmin: false },
  ];
  const make = (stored: unknown) => {
    const settingRepo = {
      findOne: jest.fn().mockResolvedValue(stored == null ? null : { value: JSON.stringify(stored) }),
      save: jest.fn().mockResolvedValue(undefined),
    };
    const userRepo = { find: jest.fn().mockResolvedValue(users) };
    const svc = new FanpageKpiBotControlService(settingRepo as never, {} as never, {} as never, {} as never, undefined, undefined, userRepo as never);
    return { svc, settingRepo };
  };
  it('chỉ định 2, 3 -> chỉ gửi 2, 3 (không gửi Admin gốc); chưa chỉ định -> chỉ Admin gốc', async () => {
    expect(await (make({ userIds: [2, 3, 99] }).svc as any).alertRecipientIds()).toEqual([2, 3]);
    expect(await (make(null).svc as any).alertRecipientIds()).toEqual([1]);
  });
  it('lưu danh sách (bỏ trùng / số sai) và trả lại kèm danh sách người dùng để chọn', async () => {
    const { svc, settingRepo } = make({ userIds: [2] });
    const r = await svc.setAlertRecipients([3, 3, 0, -1]);
    expect(settingRepo.save).toHaveBeenCalledWith(expect.objectContaining({ key: 'fanpage_kpi.alert_recipients', value: JSON.stringify({ userIds: [3] }) }));
    expect(r.defaultUserIds).toEqual([1]);
    expect(r.users).toHaveLength(3);
  });
});

describe('FanpageKpiBotControlService: Page 0 reel (phiên tốt) -> ghi 0 clip thay vì lỗi', () => {
  it('ghi 0 clip cho ngày CHƯA có số liệu, lượt thành công, không báo sự cố', async () => {
    const state: any = { heartbeat: { at: new Date().toISOString(), status: 'running' }, request: null, runs: [{ id: 'r', source: 'schedule', mode: 'newpages', startedAt: new Date().toISOString(), status: 'running' }] };
    const dataSource = {
      query: jest.fn(async (sql: string) =>
        sql.includes('report_date >=') ? [] : sql.includes('clip_count > 0') ? [{ fid: 1 }] : [{ fid: 1, d: '2026-12-06' }],
      ),
      getRepository: () => {
        throw new Error('no table');
      },
    };
    const kpi = { ingest: jest.fn().mockResolvedValue({}) };
    const runRepo = { save: jest.fn(), create: (x: unknown) => x };
    const svc = new FanpageKpiBotControlService({} as never, {} as never, dataSource as never, runRepo as never, undefined, undefined, undefined, undefined, kpi as never);
    jest.spyOn(svc as any, 'mutate').mockImplementation(async (fn: any) => fn(state, new Date()));
    jest.spyOn(svc as any, 'saveBotReport').mockResolvedValue(undefined);
    await svc.finishRun('r', {
      status: 'failed',
      message: 'bỏ qua (không thấy video, giữ số cũ): A',
      dates: ['2026-12-06', '2026-12-07'],
      pagesOk: 0,
      pagesFailed: [],
      pages: [{ fanpageId: 1, name: 'A', ok: false, error: 'Không thấy video nào ở tab Reels lẫn tab Video (phiên Facebook vẫn bình thường).' }],
    });
    expect(kpi.ingest).toHaveBeenCalledTimes(1);
    expect(kpi.ingest).toHaveBeenCalledWith({ date: '2026-12-07', pages: [{ fanpageId: 1, clips: [] }], runId: 'r' });
    expect(state.runs[0]).toMatchObject({ status: 'success', pagesOk: 1 });
    expect(state.alerts?.runDigest).toBeUndefined();
  });
});

describe('FanpageKpiBotControlService: Page có clip gần đây mà không thấy video -> KHÔNG ghi 0 (nghi bị ẩn)', () => {
  it('không ghi 0 clip, lượt vẫn lỗi (bất thường)', async () => {
    const state: any = { heartbeat: { at: new Date().toISOString(), status: 'running' }, request: null, runs: [{ id: 'r', source: 'schedule', mode: 'today', startedAt: new Date().toISOString(), status: 'running' }] };
    const dataSource = {
      query: jest.fn(async () => [{ fid: 1 }]),
      getRepository: () => {
        throw new Error('no table');
      },
    };
    const kpi = { ingest: jest.fn() };
    const svc = new FanpageKpiBotControlService({} as never, {} as never, dataSource as never, { save: jest.fn(), create: (x: unknown) => x } as never, undefined, undefined, undefined, undefined, kpi as never);
    jest.spyOn(svc as any, 'mutate').mockImplementation(async (fn: any) => fn(state, new Date()));
    jest.spyOn(svc as any, 'saveBotReport').mockResolvedValue(undefined);
    await svc.finishRun('r', {
      status: 'failed',
      dates: ['2026-12-07'],
      pagesOk: 0,
      pagesFailed: [],
      pages: [{ fanpageId: 1, name: 'A', ok: false, error: 'Không thấy video nào ở tab Reels lẫn tab Video (phiên Facebook vẫn bình thường).' }],
    });
    expect(kpi.ingest).not.toHaveBeenCalled();
    expect(state.runs[0].status).toBe('failed');
  });
});

describe('FanpageKpiBotControlService: bot gửi lại bắt đầu / kết thúc lượt (timeout -> thử lại)', () => {
  const EMPTY = 'Không thấy video nào ở tab Reels lẫn tab Video (phiên Facebook vẫn bình thường).';
  const setup = (state: any) => {
    const pageStates: any[] = [];
    const repo = {
      find: jest.fn(async () => pageStates.map((x) => ({ ...x }))),
      save: jest.fn(async (rows: any[]) => {
        for (const r of rows) {
          const i = pageStates.findIndex((x) => x.fanpageId === r.fanpageId);
          if (i >= 0) pageStates[i] = { ...r };
          else pageStates.push({ ...r });
        }
      }),
      create: (x: unknown) => x,
    };
    // Page 1 có clip gần đây -> "không thấy video" là bất thường (đếm lượt liên tiếp, đủ 2 lượt = nghi bị ẩn).
    const dataSource = { query: jest.fn(async () => [{ fid: 1 }]), getRepository: () => repo };
    const runRepo = { save: jest.fn(), create: (x: unknown) => x };
    const svc = new FanpageKpiBotControlService({} as never, {} as never, dataSource as never, runRepo as never);
    jest.spyOn(svc as any, 'mutate').mockImplementation(async (fn: any) => fn(state, new Date()));
    jest.spyOn(svc as any, 'saveBotReport').mockResolvedValue(undefined);
    return { svc, pageStates, runRepo };
  };
  const report = { status: 'failed' as const, dates: ['2026-12-07'], pagesOk: 0, pagesFailed: ['A'], pages: [{ fanpageId: 1, name: 'A', ok: false, error: EMPTY }] };

  it('báo kết thúc 2 lần cho CÙNG 1 lượt -> chỉ đếm 1 lượt "không thấy video" (không gắn nhầm "Nghi bị ẩn")', async () => {
    const state: any = { heartbeat: null, request: null, runs: [{ id: 'r1', source: 'schedule', mode: 'today', startedAt: new Date().toISOString(), status: 'running' }] };
    const { svc, pageStates } = setup(state);
    await svc.finishRun('r1', report);
    const again = await svc.finishRun('r1', report);
    expect(again).toMatchObject({ ok: true });
    expect(pageStates[0]).toMatchObject({ fanpageId: 1, emptyStreak: 1, suspectHiddenAt: null });
  });

  it('2 lần báo kết thúc CHẠY SONG SONG (lần đầu chưa xong) -> lần sau bỏ qua', async () => {
    const state: any = { heartbeat: null, request: null, runs: [{ id: 'r1', source: 'schedule', mode: 'today', startedAt: new Date().toISOString(), status: 'running' }] };
    const { svc, pageStates } = setup(state);
    await Promise.all([svc.finishRun('r1', report), svc.finishRun('r1', report)]);
    expect(pageStates[0].emptyStreak).toBe(1);
  });

  it('lượt web đã tự đóng (mất liên lạc) -> bot báo kết thúc sau vẫn được nhận; lỗi giữa chừng -> gửi lại được', async () => {
    const state: any = { heartbeat: null, request: null, runs: [{ id: 'r1', source: 'schedule', mode: 'today', startedAt: new Date().toISOString(), status: 'failed', finishedAt: new Date().toISOString(), message: 'Mất liên lạc với bot giữa lượt quét (máy bot tắt / mất mạng / bot bị treo).' }] };
    const { svc } = setup(state);
    jest.spyOn(svc as any, 'persistRun').mockRejectedValueOnce(new Error('db down'));
    await expect(svc.finishRun('r1', { status: 'success', pagesOk: 3 })).rejects.toThrow('db down');
    await svc.finishRun('r1', { status: 'success', pagesOk: 3 });
    expect(state.runs[0]).toMatchObject({ status: 'success', pagesOk: 3 });
    await expect(svc.finishRun('khong-co', { status: 'success' })).rejects.toThrow(/Không thấy lượt chạy/);
  });

  it('bắt đầu lượt gửi lại cùng requestKey -> cùng 1 lượt (không có lượt "ngừng giữa chừng" giả)', async () => {
    const state: any = { heartbeat: null, request: null, runs: [] };
    const { svc } = setup(state);
    const a = await svc.startRun({ source: 'schedule', mode: 'today', requestKey: 'k-1' });
    const b = await svc.startRun({ source: 'schedule', mode: 'today', requestKey: 'k-1' });
    expect(b.id).toBe(a.id);
    expect(state.runs).toHaveLength(1);
    const c = await svc.startRun({ source: 'schedule', mode: 'today', requestKey: 'k-2' });
    expect(c.id).not.toBe(a.id);
  });

  it('> 30 lượt mới trong lúc 1 lượt dài còn chạy -> lượt đó vẫn báo kết thúc được', async () => {
    const state: any = { heartbeat: null, request: null, runs: [] };
    const { svc } = setup(state);
    const long = await svc.startRun({ source: 'schedule', mode: 'today', agentId: 'mayA' });
    for (let i = 0; i < 31; i++) {
      const r = await svc.startRun({ source: 'schedule', mode: 'newpages', agentId: 'mayB' });
      await svc.finishRun(r.id, { status: 'success', pagesOk: 1 });
    }
    await expect(svc.finishRun(long.id, { status: 'success', pagesOk: 40 })).resolves.toMatchObject({ ok: true });
    expect(state.runs.filter((r: any) => r.status === 'running')).toHaveLength(0);
  });
});
