import {
  applyHeartbeat,
  BOT_RUN_STALE_MS,
  BOT_RUNS_KEEP,
  BotRequestConflictError,
  cancelScan,
  closeStoppedRuns,
  emptyBotState,
  finishRun,
  parseBotState,
  queueScan,
  startRun,
  supportsVerifyScan,
  viewBotState,
  RUN_LOST_MSG,
  RUN_STOPPED_MSG,
} from './fanpage-kpi-bot-state';

const T0 = new Date('2026-11-30T02:00:00.000Z'); // 9:00 VN
const later = (ms: number) => new Date(T0.getTime() + ms);
const admin = { id: 1, name: 'Admin' };

describe('fanpage-kpi-bot-state', () => {
  it('parseBotState chịu được chuỗi rỗng / JSON hỏng', () => {
    expect(parseBotState(undefined)).toEqual(emptyBotState());
    expect(parseBotState('{oops')).toEqual(emptyBotState());
    expect(parseBotState('{}')).toEqual(emptyBotState());
  });

  it('Quét ngay -> heartbeat lúc bot RẢNH nhận job, yêu cầu chuyển thành lượt chạy running', () => {
    const s = emptyBotState();
    const req = queueScan(s, { mode: 'today', requestedBy: admin }, T0)[0];
    expect((s.requests[0] ?? null)?.id).toBe(req.id);

    const { job } = applyHeartbeat(s, { status: 'idle', pollSeconds: 60 }, later(30_000));
    expect(job?.id).toBe(req.id);
    expect((s.requests[0] ?? null)).toBeNull();
    expect(s.runs[0]).toMatchObject({ id: req.id, source: 'web', mode: 'today', status: 'running' });
    expect(s.heartbeat?.status).toBe('running');
  });

  it('bot ĐANG BẬN thì không nhận job (giữ yêu cầu chờ)', () => {
    const s = emptyBotState();
    queueScan(s, { mode: 'catchup', requestedBy: admin }, T0);
    const { job } = applyHeartbeat(s, { status: 'running' }, later(1000));
    expect(job).toBeNull();
    expect((s.requests[0] ?? null)).not.toBeNull();
  });

  it('heartbeat claim=false (npm run check) chỉ báo Online, không lấy mất yêu cầu', () => {
    const s = emptyBotState();
    queueScan(s, { mode: 'catchup', requestedBy: admin }, T0);
    const { job } = applyHeartbeat(s, { status: 'idle' }, later(1000), false);
    expect(job).toBeNull();
    expect((s.requests[0] ?? null)).not.toBeNull();
    expect(viewBotState(s, later(2000)).online).toBe(true);
  });

  it('không cho xếp 2 yêu cầu cùng lúc; huỷ xong thì xếp lại được', () => {
    const s = emptyBotState();
    queueScan(s, { mode: 'catchup', requestedBy: admin }, T0);
    expect(() => queueScan(s, { mode: 'today', requestedBy: admin }, T0)).toThrow(BotRequestConflictError);
    expect(cancelScan(s)).toBe(true);
    expect(() => queueScan(s, { mode: 'today', requestedBy: admin }, T0)).not.toThrow();
  });

  it('mode date giữ ngày, mode khác bỏ ngày', () => {
    const s = emptyBotState();
    expect(queueScan(s, { mode: 'date', date: '2026-11-28', requestedBy: null }, T0)[0].date).toBe('2026-11-28');
    cancelScan(s);
    expect(queueScan(s, { mode: 'today', date: '2026-11-28', requestedBy: null }, T0)[0].date).toBeUndefined();
  });

  it('startRun + finishRun ghi kết quả, giới hạn số lượt lưu', () => {
    const s = emptyBotState();
    applyHeartbeat(s, { status: 'idle' }, T0);
    const id = startRun(s, { source: 'schedule', mode: 'catchup' }, T0);
    expect(finishRun(s, id, { status: 'success', dates: ['2026-11-29'], pagesOk: 3 }, later(60_000))).toBe(true);
    expect(s.runs[0]).toMatchObject({ id, status: 'success', pagesOk: 3 });
    expect(s.runs[0].finishedAt).toBeDefined();
    expect(s.heartbeat?.status).toBe('idle');
    expect(finishRun(s, 'khong-co', { status: 'failed' }, T0)).toBe(false);

    for (let i = 0; i < BOT_RUNS_KEEP + 5; i++) finishRun(s, startRun(s, { source: 'manual', mode: 'today' }, T0), { status: 'success' }, T0);
    expect(s.runs).toHaveLength(BOT_RUNS_KEEP);
  });

  it('lượt ĐANG CHẠY không bị đẩy khỏi danh sách bởi các lượt mới (vẫn có trần)', () => {
    const s = emptyBotState();
    const long = startRun(s, { source: 'schedule', mode: 'today', agentId: 'mayA' }, T0);
    for (let i = 0; i < BOT_RUNS_KEEP + 5; i++) finishRun(s, startRun(s, { source: 'manual', mode: 'page', agentId: 'mayB' }, T0), { status: 'success' }, T0);
    expect(s.runs).toHaveLength(BOT_RUNS_KEEP + 1);
    expect(finishRun(s, long, { status: 'success' }, later(60_000))).toBe(true);
    for (let i = 0; i < BOT_RUNS_KEEP * 3; i++) startRun(s, { source: 'manual', mode: 'today' }, T0);
    expect(s.runs).toHaveLength(BOT_RUNS_KEEP * 2);
  });

  it('viewBotState: Online/Offline theo tuổi heartbeat + lượt chạy treo hiện là lỗi', () => {
    const s = emptyBotState();
    expect(viewBotState(s, T0).status).toBe('offline');

    applyHeartbeat(s, { status: 'idle', pollSeconds: 60 }, T0);
    expect(viewBotState(s, later(2 * 60_000)).online).toBe(true);
    expect(viewBotState(s, later(10 * 60_000)).status).toBe('offline');

    // poll thưa ngoài giờ (15 phút) -> vẫn Online sau 20 phút
    applyHeartbeat(s, { status: 'idle', pollSeconds: 900 }, T0);
    expect(viewBotState(s, later(20 * 60_000)).online).toBe(true);

    startRun(s, { source: 'schedule', mode: 'catchup' }, T0);
    expect(viewBotState(s, later(BOT_RUN_STALE_MS + 1)).runs[0].status).toBe('failed');
  });

  it('yêu cầu quá 24h không ai nhận thì tự bỏ', () => {
    const s = emptyBotState();
    queueScan(s, { mode: 'catchup', requestedBy: admin }, T0);
    const { job } = applyHeartbeat(s, { status: 'idle' }, later(25 * 3600_000));
    expect(job).toBeNull();
    expect((s.requests[0] ?? null)).toBeNull();
  });
});

describe('nút nguồn (stopped)', () => {
  it('bot báo stopped -> web hiện "Đã tắt" ngay, không còn Online dù heartbeat mới', () => {
    const s = emptyBotState();
    applyHeartbeat(s, { status: 'stopped', message: 'tắt' }, T0, false);
    const v = viewBotState(s, new Date(T0.getTime() + 1000));
    expect(v.online).toBe(false);
    expect(v.status).toBe('stopped');
  });
  it('bot stopped không nhận yêu cầu Quét', () => {
    const s = emptyBotState();
    queueScan(s, { mode: 'today', requestedBy: null }, T0);
    expect(applyHeartbeat(s, { status: 'stopped' }, T0).job).toBeNull();
    expect((s.requests[0] ?? null)).not.toBeNull();
  });
});

describe('Phát hiện lượt quét bị treo (bot v1.0.7 gửi activeRunId)', () => {
  const T = new Date('2026-12-08T03:00:00.000Z');
  const mk = (startedMinAgo: number) => {
    const s = parseBotState(null);
    s.runs = [{ id: 'r1', source: 'schedule', mode: 'newpages', startedAt: new Date(T.getTime() - startedMinAgo * 60000).toISOString(), status: 'running' }];
    return s;
  };
  it('bot báo không còn chạy lượt (quá 2 phút) -> lỗi ngay', () => {
    const s = mk(5);
    const { stopped } = applyHeartbeat(s, { status: 'idle', runTracking: true, activeRunId: null }, T);
    expect(stopped.map((r) => r.id)).toEqual(['r1']);
    expect(s.runs[0]).toMatchObject({ status: 'failed', message: RUN_STOPPED_MSG });
  });
  it('lượt vừa tạo (< 2 phút) / đúng lượt đang chạy / bot cũ / lượt ở tiến trình khác -> giữ nguyên', () => {
    for (const [s, hb] of [
      [mk(1), { status: 'idle' as const, runTracking: true, activeRunId: null }],
      [mk(5), { status: 'running' as const, runTracking: true, activeRunId: 'r1' }],
      [mk(5), { status: 'idle' as const }],
      [mk(5), { status: 'idle' as const, runTracking: true, activeRunId: null, lockedElsewhere: true }],
    ] as const) {
      expect(applyHeartbeat(s, hb, T).stopped).toEqual([]);
      expect(s.runs[0].status).toBe('running');
    }
  });
  it('mất liên lạc > 10 phút giữa lượt -> hiển thị lỗi; bot báo kết thúc sau đó -> lấy kết quả thật', () => {
    const s = mk(20);
    applyHeartbeat(s, { status: 'running', pollSeconds: 30, runTracking: true, activeRunId: 'r1' }, new Date(T.getTime() - 12 * 60000));
    expect(viewBotState(s, T).runs[0]).toMatchObject({ status: 'failed', message: RUN_LOST_MSG });
    expect(closeStoppedRuns(s, T).map((r) => r.id)).toEqual(['r1']);
    finishRun(s, 'r1', { status: 'success', pagesOk: 3 }, T);
    expect(s.runs[0]).toMatchObject({ status: 'success', pagesOk: 3 });
    expect(s.runs[0].message).toBeUndefined();
  });
});

describe('queueScan verify (xác minh cờ Nghi ngờ, bot v1.1.0+)', () => {
  const hbWith = (version: string) => ({ status: 'idle' as const, version });
  const withBot = (version: string) => {
    const s = emptyBotState();
    s.heartbeat = { ...hbWith(version), at: T0.toISOString() } as never;
    return s;
  };

  it('supportsVerifyScan: từ 1.1.0', () => {
    expect(supportsVerifyScan('1.0.9')).toBe(false);
    expect(supportsVerifyScan('1.1.0')).toBe(true);
    expect(supportsVerifyScan('1.2.0')).toBe(true);
    expect(supportsVerifyScan('2.0.0')).toBe(true);
    expect(supportsVerifyScan(undefined)).toBe(false);
  });

  it('bot đủ mới: yêu cầu quét Page mang cờ verify', () => {
    const s = withBot('1.1.0');
    const req = queueScan(s, { mode: 'page', fanpageId: 5, pageName: 'A', verify: true, requestedBy: admin }, T0)[0];
    expect(req).toMatchObject({ mode: 'page', fanpageId: 5, verify: true });
  });

  it('không verify -> không có cờ verify', () => {
    const s = withBot('1.1.0');
    expect(queueScan(s, { mode: 'page', fanpageId: 5, pageName: 'A', requestedBy: admin }, T0)[0].verify).toBeUndefined();
  });

  it('bot cũ (1.0.9) -> từ chối, không giao việc (tránh quét thường mà cờ vẫn treo)', () => {
    const s = withBot('1.0.9');
    expect(() => queueScan(s, { mode: 'page', fanpageId: 5, pageName: 'A', verify: true, requestedBy: admin }, T0)).toThrow(BotRequestConflictError);
    expect((s.requests[0] ?? null)).toBeFalsy();
  });
});
