import {
  applyHeartbeat,
  BOT_RUN_STALE_MS,
  BOT_RUNS_KEEP,
  BotRequestConflictError,
  cancelScan,
  emptyBotState,
  finishRun,
  parseBotState,
  queueScan,
  startRun,
  viewBotState,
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
    const req = queueScan(s, { mode: 'today', requestedBy: admin }, T0);
    expect(s.request?.id).toBe(req.id);

    const { job } = applyHeartbeat(s, { status: 'idle', pollSeconds: 60 }, later(30_000));
    expect(job?.id).toBe(req.id);
    expect(s.request).toBeNull();
    expect(s.runs[0]).toMatchObject({ id: req.id, source: 'web', mode: 'today', status: 'running' });
    expect(s.heartbeat?.status).toBe('running');
  });

  it('bot ĐANG BẬN thì không nhận job (giữ yêu cầu chờ)', () => {
    const s = emptyBotState();
    queueScan(s, { mode: 'catchup', requestedBy: admin }, T0);
    const { job } = applyHeartbeat(s, { status: 'running' }, later(1000));
    expect(job).toBeNull();
    expect(s.request).not.toBeNull();
  });

  it('heartbeat claim=false (npm run check) chỉ báo Online, không lấy mất yêu cầu', () => {
    const s = emptyBotState();
    queueScan(s, { mode: 'catchup', requestedBy: admin }, T0);
    const { job } = applyHeartbeat(s, { status: 'idle' }, later(1000), false);
    expect(job).toBeNull();
    expect(s.request).not.toBeNull();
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
    expect(queueScan(s, { mode: 'date', date: '2026-11-28', requestedBy: null }, T0).date).toBe('2026-11-28');
    cancelScan(s);
    expect(queueScan(s, { mode: 'today', date: '2026-11-28', requestedBy: null }, T0).date).toBeUndefined();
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

    for (let i = 0; i < BOT_RUNS_KEEP + 5; i++) startRun(s, { source: 'manual', mode: 'today' }, T0);
    expect(s.runs).toHaveLength(BOT_RUNS_KEEP);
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
    expect(s.request).toBeNull();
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
    expect(s.request).not.toBeNull();
  });
});
