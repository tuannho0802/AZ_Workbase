import { BotState } from './fanpage-kpi-bot-state';
import { missedSlotAlerts, offlineAlert, rememberAlerts, runResultAlert } from './fanpage-kpi-bot-watch';

// 2026-12-08 18:45 giờ VN = 11:45 UTC
const NOW = new Date('2026-12-08T11:45:00.000Z');
const ago = (min: number) => new Date(NOW.getTime() - min * 60000).toISOString();
const base = (over: Partial<BotState['heartbeat']> = {}, runs: BotState['runs'] = []): BotState => ({
  heartbeat: { at: ago(1), status: 'idle', host: 'VPS', pollSeconds: 400, schedule: { enabled: true, morning: '09:00', evening: '18:00' }, ...over },
  requests: [],
  agents: {},
  runs,
});

describe('offlineAlert', () => {
  it('mất liên lạc < 30 phút -> chưa báo; quá 30 phút -> báo 1 lần / đợt', () => {
    expect(offlineAlert(base({ at: ago(20), pollSeconds: 60 }), NOW)).toBeNull();
    const s = base({ at: ago(45), pollSeconds: 60 });
    const a = offlineAlert(s, NOW)!;
    expect(a).toMatchObject({ kind: 'offline', params: { minutes: 45, host: 'VPS' } });
    rememberAlerts(s, [a]);
    expect(offlineAlert(s, NOW)).toBeNull();
  });
  it('chu kỳ liên lạc dài (900s) -> ngưỡng = 2.5 chu kỳ (37.5 phút)', () => {
    expect(offlineAlert(base({ at: ago(35), pollSeconds: 900 }), NOW)).toBeNull();
    expect(offlineAlert(base({ at: ago(40), pollSeconds: 900 }), NOW)).not.toBeNull();
  });
  it('bot TẮT bằng nút nguồn -> báo ngay', () => {
    expect(offlineAlert(base({ status: 'stopped' }), NOW)).toMatchObject({ params: { stopped: 1 } });
  });
});

describe('missedSlotAlerts', () => {
  it('quá giờ tối 30 phút mà chưa có lượt "today" -> báo; sáng đã chạy -> không báo', () => {
    const s = base({}, [{ id: 'm', source: 'schedule', mode: 'catchup', startedAt: '2026-12-08T02:01:00.000Z', status: 'success' }]);
    const out = missedSlotAlerts(s, NOW, true);
    expect(out.map((a) => a.key)).toEqual(['missed:2026-12-08:evening']);
    rememberAlerts(s, out);
    expect(missedSlotAlerts(s, NOW, true)).toEqual([]);
  });
  it('chưa quá 30 phút / bot offline / đang bận / lịch tắt / tài khoản FB hỏng -> không báo', () => {
    const ran = [{ id: 'm', source: 'schedule' as const, mode: 'catchup' as const, startedAt: '2026-12-08T02:01:00.000Z', status: 'success' as const }];
    expect(missedSlotAlerts(base({ schedule: { enabled: true, morning: '09:00', evening: '18:20' } }, ran), NOW, true)).toEqual([]);
    expect(missedSlotAlerts(base({}, ran), NOW, false)).toEqual([]);
    expect(missedSlotAlerts(base({ status: 'running' }, ran), NOW, true)).toEqual([]);
    expect(missedSlotAlerts(base({ schedule: { enabled: false } }), NOW, true)).toEqual([]);
    expect(missedSlotAlerts(base({ facebook: { status: 'checkpoint' } }), NOW, true)).toEqual([]);
  });
});

describe('runResultAlert', () => {
  const run = { id: 'r1', source: 'schedule' as const, mode: 'today' as const, startedAt: ago(30) };
  it('lượt lỗi -> run_failed (trừ khi tài khoản Facebook hỏng: đã có báo riêng)', () => {
    expect(runResultAlert({ ...run, status: 'failed', message: 'timeout' }, null)).toMatchObject({ kind: 'run_failed', key: 'run:r1' });
    expect(runResultAlert({ ...run, status: 'failed' }, { at: '', status: 'idle', facebook: { status: 'logged_out' } })).toBeNull();
  });
  it('thành công nhưng >= 3 Page lỗi -> pages_failed; ít hơn -> không báo', () => {
    expect(runResultAlert({ ...run, status: 'success', pagesOk: 40, pagesFailed: ['A', 'B'] }, null)).toBeNull();
    expect(runResultAlert({ ...run, status: 'success', pagesOk: 39, pagesFailed: ['A', 'B', 'C'] }, null)).toMatchObject({
      kind: 'pages_failed',
      params: { failed: 3, ok: 39, pages: 'A, B, C' },
    });
    expect(runResultAlert({ ...run, status: 'success', pagesFailed: ['A'] }, null, 1)).not.toBeNull();
  });
});
