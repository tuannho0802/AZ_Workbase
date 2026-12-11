import {
  cleanAgentId,
  cleanAgentName,
  evenAssignments,
  isAgentActive,
  pagesOfAgent,
  sortAgents,
  splitPages,
} from './fanpage-kpi-bot-agents';
import {
  activeAgents,
  applyHeartbeat,
  BotHeartbeat,
  emptyBotState,
  finishRun,
  forgetAgent,
  parseBotState,
  queueScan,
  renameAgent,
  startRun,
  viewBotState,
} from './fanpage-kpi-bot-state';
import { clearOfflineMark, missedSlotAlerts, offlineAlerts, rememberAlerts } from './fanpage-kpi-bot-watch';

const T0 = new Date('2026-12-11T01:00:00.000Z'); // 08:00 giờ VN
const at = (min: number) => new Date(T0.getTime() + min * 60000);
const ids37 = Array.from({ length: 37 }, (_, i) => i + 1);
const hb = (agentId: string | undefined, over: Partial<Omit<BotHeartbeat, 'at'>> = {}): Omit<BotHeartbeat, 'at'> => ({
  status: 'idle',
  pollSeconds: 60,
  host: agentId ? `WIN-${agentId}` : 'WIN-OLD',
  version: '1.1.9',
  runTracking: true,
  activeRunId: null,
  ...(agentId ? { agentId } : {}),
  ...over,
});

describe('chia Page giữa nhiều máy bot (v1.1.9)', () => {
  it('0-1 máy -> không chia (máy đó quét tất cả như trước)', () => {
    expect(splitPages(ids37, [])).toBeNull();
    expect(splitPages(ids37, [{ id: 'a4aaaa' }])).toBeNull();
    expect(pagesOfAgent('a4aaaa', ids37, [{ id: 'a4aaaa' }])).toBeNull();
    // bot cũ không gửi mã máy
    expect(pagesOfAgent(undefined, ids37, [{ id: 'x1' }, { id: 'x2' }])).toBeNull();
  });

  it('2 / 3 / 4 máy: chia đều, không trùng, không sót, giống nhau mọi lần tính', () => {
    for (const n of [2, 3, 4]) {
      const agents = Array.from({ length: n }, (_, i) => ({ id: `agent${i}`, name: `A${i + 1}` }));
      const split = splitPages(ids37, agents)!;
      expect(split.size).toBe(37);
      const counts = agents.map((a) => [...split.values()].filter((v) => v === a.id).length);
      expect(Math.max(...counts) - Math.min(...counts)).toBeLessThanOrEqual(1);
      expect(counts.reduce((x, y) => x + y, 0)).toBe(37);
      expect([...splitPages(ids37, [...agents].reverse())!.entries()]).toEqual([...split.entries()]);
      const union = agents.flatMap((a) => pagesOfAgent(a.id, ids37, agents)!);
      expect(union.sort((x, y) => x - y)).toEqual(ids37);
    }
  });

  it('thứ tự máy theo tên tự nhiên (A4 trước A12), không tên thì theo mã', () => {
    expect(sortAgents([{ id: 'z', name: 'A12' }, { id: 'y', name: 'A4' }, { id: 'b' }]).map((a) => a.id)).toEqual(['y', 'z', 'b']);
  });

  it('Page gán tay cho máy đang chạy -> giữ đúng máy; gán cho máy đã ngừng -> tự chia cho máy còn lại', () => {
    const agents = [{ id: 'a4', name: 'A4' }, { id: 'a12', name: 'A12' }];
    const manual = new Map([[1, 'a12'], [2, 'a12'], [3, 'gone']]);
    const split = splitPages(ids37, agents, manual)!;
    expect(split.get(1)).toBe('a12');
    expect(split.get(2)).toBe('a12');
    expect(['a4', 'a12']).toContain(split.get(3));
    const a4 = [...split.values()].filter((v) => v === 'a4').length;
    expect(Math.abs(a4 - (37 - a4))).toBeLessThanOrEqual(1);
  });

  it('máy đang hỏi luôn được tính (lần liên lạc đầu tiên chưa có trong danh sách)', () => {
    const mine = pagesOfAgent('new1', ids37, [{ id: 'old1', name: 'A4' }])!;
    expect(mine.length).toBeGreaterThan(0);
    expect(mine.length).toBeLessThan(37);
  });

  it('"Chia đều lại": gán lần lượt cho các máy; < 2 máy -> không gán', () => {
    const plan = evenAssignments([5, 1, 3, 2], [{ id: 'b', name: 'A12' }, { id: 'a', name: 'A4' }]);
    expect([...plan.entries()]).toEqual([[1, 'a'], [2, 'b'], [3, 'a'], [5, 'b']]);
    expect(evenAssignments(ids37, [{ id: 'a' }]).size).toBe(0);
  });

  it('máy đang làm việc: liên lạc trong 5 phút, chưa tắt (tắt bằng nút nguồn -> ngừng ngay)', () => {
    expect(isAgentActive({ at: at(-4).toISOString(), status: 'idle' }, T0)).toBe(true);
    expect(isAgentActive({ at: at(-6).toISOString(), status: 'idle' }, T0)).toBe(false);
    expect(isAgentActive({ at: at(-1).toISOString(), status: 'stopped' }, T0)).toBe(false);
    // chu kỳ liên lạc dài
    expect(isAgentActive({ at: at(-50).toISOString(), status: 'idle', pollSeconds: 1800 }, T0)).toBe(true);
  });

  it('làm sạch mã / tên máy', () => {
    expect(cleanAgentId('k3f9a2b7c1d0')).toBe('k3f9a2b7c1d0');
    expect(cleanAgentId('default')).toBeNull();
    expect(cleanAgentId('a b')).toBeNull();
    expect(cleanAgentId('x'.repeat(25))).toBeNull();
    expect(cleanAgentName('  A   12 ')).toBe('A 12');
    expect(cleanAgentName('   ')).toBeNull();
  });
});

describe('trạng thái bot theo từng máy (v1.1.9)', () => {
  it('2 máy liên lạc -> mỗi máy 1 dòng; lượt của máy này KHÔNG bị heartbeat máy kia đánh dấu lỗi', () => {
    const s = emptyBotState();
    applyHeartbeat(s, hb('a4'), T0);
    applyHeartbeat(s, hb('a12'), T0);
    const r4 = startRun(s, { source: 'schedule', mode: 'catchup', agentId: 'a4' }, T0);
    applyHeartbeat(s, hb('a4', { status: 'running', activeRunId: r4 }), at(4));
    // Máy A12 rảnh, không chạy lượt nào -> trước v1.1.9 sẽ đánh dấu lượt của A4 là "ngừng giữa chừng".
    const { stopped } = applyHeartbeat(s, hb('a12'), at(5));
    expect(stopped).toEqual([]);
    expect(s.runs.find((r) => r.id === r4)?.status).toBe('running');
    expect(Object.keys(s.agents).sort()).toEqual(['a12', 'a4']);
    const v = viewBotState(s, at(5));
    expect(v.status).toBe('running');
    expect(v.agents.map((a) => a.status).sort()).toEqual(['idle', 'running']);
    // Chính A4 báo không còn chạy lượt đó -> lượt lỗi.
    expect(applyHeartbeat(s, hb('a4'), at(6)).stopped.map((r) => r.id)).toEqual([r4]);
  });

  it('kết thúc lượt chỉ đổi trạng thái máy chạy lượt đó', () => {
    const s = emptyBotState();
    applyHeartbeat(s, hb('a4', { status: 'running' }), T0);
    applyHeartbeat(s, hb('a12'), T0);
    const r12 = startRun(s, { source: 'manual', mode: 'today', agentId: 'a12' }, T0);
    expect(s.agents.a12.status).toBe('running');
    finishRun(s, r12, { status: 'success' }, at(1));
    expect(s.agents.a12.status).toBe('idle');
    expect(s.agents.a4.status).toBe('running');
  });

  it('"Quét" gửi cho nhiều máy: mỗi máy 1 yêu cầu, máy chỉ nhận yêu cầu của mình', () => {
    const s = emptyBotState();
    applyHeartbeat(s, hb('a4'), T0);
    applyHeartbeat(s, hb('a12', { status: 'running' }), T0);
    const reqs = queueScan(s, { mode: 'today', requestedBy: null, targets: ['a4', 'a12'] }, T0);
    expect(reqs.map((r) => r.agentId)).toEqual(['a4', 'a12']);
    expect(new Set(reqs.map((r) => r.id)).size).toBe(2);
    const j4 = applyHeartbeat(s, hb('a4'), at(1)).job;
    expect(j4?.agentId).toBe('a4');
    // không lấy yêu cầu của A12
    expect(applyHeartbeat(s, hb('a4'), at(2)).job).toBeNull();
    expect(s.runs[0]).toMatchObject({ id: j4!.id, agentId: 'a4', status: 'running' });
    expect(applyHeartbeat(s, hb('a12'), at(3)).job?.agentId).toBe('a12');
    expect(s.requests).toEqual([]);
  });

  it('kiểm tra phiên bản theo đúng máy nhận yêu cầu', () => {
    const s = emptyBotState();
    applyHeartbeat(s, hb('a4', { version: '1.1.3' }), T0);
    applyHeartbeat(s, hb('a12'), T0);
    expect(() => queueScan(s, { mode: 'weekly', requestedBy: null, targets: ['a4', 'a12'] }, T0)).toThrow(/1\.1\.4/);
    expect(queueScan(s, { mode: 'weekly', requestedBy: null, targets: ['a12'] }, T0)).toHaveLength(1);
  });

  it('tên máy: Tool đặt -> lưu; web đổi sau -> giữ tên web và trả về cho Tool; Tool đổi sau nữa -> lấy tên Tool', () => {
    const s = emptyBotState();
    expect(applyHeartbeat(s, hb('a4', { agentName: 'VPS 4', agentNameAt: at(-60).toISOString() }), T0).agent).toMatchObject({ id: 'a4', name: 'VPS 4' });
    renameAgent(s, 'a4', 'A4', at(1));
    const r = applyHeartbeat(s, hb('a4', { agentName: 'VPS 4', agentNameAt: at(-60).toISOString() }), at(2));
    expect(r.agent).toMatchObject({ name: 'A4', nameAt: at(1).toISOString() });
    expect(applyHeartbeat(s, hb('a4', { agentName: 'A4-new', agentNameAt: at(3).toISOString() }), at(4)).agent.name).toBe('A4-new');
    // Tool chưa từng đặt tên (gửi rỗng, không mốc) -> không xoá tên.
    expect(applyHeartbeat(s, hb('a4', { agentName: '' }), at(5)).agent.name).toBe('A4-new');
    expect(viewBotState(s, at(5)).agents[0].name).toBe('A4-new');
  });

  it('bot cũ trên cùng máy nâng cấp lên v1.1.9 -> bỏ dòng "bot cũ", lượt đang chạy chuyển sang mã mới', () => {
    const s = parseBotState(
      JSON.stringify({ heartbeat: { at: T0.toISOString(), status: 'running', host: 'WIN165377', pollSeconds: 60 }, request: null, runs: [{ id: 'r1', source: 'schedule', mode: 'catchup', startedAt: T0.toISOString(), status: 'running' }] }),
    );
    expect(Object.keys(s.agents)).toEqual(['default']);
    applyHeartbeat(s, { ...hb('a4'), host: 'WIN165377', activeRunId: 'r1' }, at(1));
    expect(Object.keys(s.agents)).toEqual(['a4']);
    expect(s.runs[0]).toMatchObject({ id: 'r1', agentId: 'a4', status: 'running' });
  });

  it('bot cũ ở máy KHÁC vẫn giữ (2 máy: 1 cũ, 1 mới) và các máy đang làm việc được liệt kê', () => {
    const s = emptyBotState();
    applyHeartbeat(s, hb(undefined), T0);
    applyHeartbeat(s, hb('a12'), T0);
    expect(activeAgents(s, at(1)).map((a) => a.id).sort()).toEqual(['a12', 'default']);
    expect(activeAgents(s, at(40)).map((a) => a.id)).toEqual([]);
  });

  it('bỏ máy khỏi danh sách: xoá yêu cầu chờ của máy đó', () => {
    const s = emptyBotState();
    applyHeartbeat(s, hb('a4'), T0);
    applyHeartbeat(s, hb('a12'), T0);
    queueScan(s, { mode: 'today', requestedBy: null, targets: ['a4', 'a12'] }, T0);
    expect(forgetAgent(s, 'a12')).toBe(true);
    expect(s.requests.map((r) => r.agentId)).toEqual(['a4']);
    expect(forgetAgent(s, 'nope')).toBe(false);
  });

  it('1 máy mất liên lạc giữa lượt -> chỉ lượt của máy đó bị coi là dừng', () => {
    const s = emptyBotState();
    applyHeartbeat(s, hb('a4', { status: 'running' }), T0);
    applyHeartbeat(s, hb('a12', { status: 'running' }), T0);
    const r4 = startRun(s, { source: 'schedule', mode: 'catchup', agentId: 'a4' }, T0);
    const r12 = startRun(s, { source: 'schedule', mode: 'catchup', agentId: 'a12' }, T0);
    applyHeartbeat(s, hb('a4', { status: 'running', activeRunId: r4 }), at(30));
    const runs = viewBotState(s, at(30)).runs;
    expect(runs.find((r) => r.id === r4)?.status).toBe('running');
    expect(runs.find((r) => r.id === r12)?.status).toBe('failed');
  });
});

describe('báo sự cố theo từng máy (v1.1.9)', () => {
  it('1 VPS mất liên lạc -> báo offline riêng máy đó (dù VPS kia vẫn chạy), 1 lần; liên lạc lại -> quên mốc', () => {
    const s = emptyBotState();
    applyHeartbeat(s, hb('a4', { agentName: 'A4' }), T0);
    applyHeartbeat(s, hb('a12', { agentName: 'A12' }), T0);
    applyHeartbeat(s, hb('a4', { agentName: 'A4' }), at(44));
    const alerts = offlineAlerts(s, at(45));
    expect(alerts).toHaveLength(1);
    expect(alerts[0]).toMatchObject({ kind: 'offline', agent: 'a12', params: { host: 'A12 (WIN-a12)' } });
    expect(alerts[0].key.length).toBeLessThanOrEqual(60);
    rememberAlerts(s, alerts);
    expect(offlineAlerts(s, at(50))).toEqual([]);
    expect(clearOfflineMark(s, 'a12')).toBe(T0.toISOString());
    expect(clearOfflineMark(s, 'a12')).toBeUndefined();
  });

  it('lỡ lịch: xét lịch + lượt của từng máy', () => {
    // 10:00 VN, lịch sáng 09:00
    const now = new Date('2026-12-11T03:00:00.000Z');
    const s = emptyBotState();
    const sched = { schedule: { enabled: true, morning: '09:00', evening: '18:00' } };
    applyHeartbeat(s, hb('a4', sched), new Date(now.getTime() - 60000));
    applyHeartbeat(s, hb('a12', sched), new Date(now.getTime() - 60000));
    const r = startRun(s, { source: 'schedule', mode: 'catchup', agentId: 'a4' }, new Date('2026-12-11T02:01:00.000Z'));
    finishRun(s, r, { status: 'success' }, new Date('2026-12-11T02:30:00.000Z'));
    const missed = missedSlotAlerts(s, now, true);
    expect(missed.map((a) => a.agent)).toEqual(['a12']);
    expect(missed[0].key).toBe('missed:2026-12-11:morning:a12');
  });

  it('v1.1.9+: 1 VPS tắt / chết -> yêu cầu Quét của máy đó được máy còn sống nhận thay (Page đã dồn sang máy sống)', () => {
    const s = emptyBotState();
    applyHeartbeat(s, hb('a4'), T0);
    applyHeartbeat(s, hb('a12'), T0);
    queueScan(s, { mode: 'today', requestedBy: null, targets: ['a4', 'a12'] }, T0);
    // A12 tắt bằng nút nguồn trước khi nhận yêu cầu.
    applyHeartbeat(s, hb('a12', { status: 'stopped' }), at(1), false);
    expect(splitPages(ids37, activeAgents(s, at(1)))).toBeNull();
    expect(pagesOfAgent('a4', ids37, activeAgents(s, at(1)))).toBeNull();
    const j1 = applyHeartbeat(s, hb('a4'), at(2)).job;
    expect(j1?.agentId).toBe('a4');
    // A4 xong lượt của mình -> nhận nốt yêu cầu của A12 (quét lại với phần Page mới = tất cả).
    finishRun(s, j1!.id, { status: 'success' }, at(3));
    expect(applyHeartbeat(s, hb('a4'), at(4)).job?.agentId).toBe('a12');
    expect(s.requests).toEqual([]);
  });

  it('v1.1.9+: máy mất liên lạc > 5 phút -> không còn được chia Page; còn sống thì giữ yêu cầu của mình', () => {
    const s = emptyBotState();
    applyHeartbeat(s, hb('a4'), T0);
    applyHeartbeat(s, hb('a12'), T0);
    queueScan(s, { mode: 'today', requestedBy: null, targets: ['a4', 'a12'] }, T0);
    applyHeartbeat(s, hb('a4', { status: 'running' }), at(3));
    // A12 vẫn sống (3 phút) -> A4 không lấy yêu cầu của A12.
    expect(applyHeartbeat(s, hb('a4'), at(3)).job?.agentId).toBe('a4');
    expect(applyHeartbeat(s, hb('a4'), at(4)).job).toBeNull();
    expect(activeAgents(s, at(4)).map((a) => a.id).sort()).toEqual(['a12', 'a4']);
    // A12 im lặng 6 phút -> ngừng.
    expect(activeAgents(s, at(6)).map((a) => a.id)).toEqual(['a4']);
    expect(applyHeartbeat(s, hb('a4'), at(6)).job?.agentId).toBe('a12');
  });

  it('báo "đã tắt" không kèm mã máy từ đúng tên máy Windows của 1 máy -> là máy đó (không tạo dòng "bot cũ" ma)', () => {
    const s = emptyBotState();
    applyHeartbeat(s, hb('a12', { host: 'Win170559' }), T0);
    applyHeartbeat(s, { status: 'stopped', host: 'Win170559', version: '1.1.9' }, at(1), false);
    expect(Object.keys(s.agents)).toEqual(['a12']);
    expect(s.agents.a12.status).toBe('stopped');
    // 2 máy cùng tên máy Windows (chép ảnh đĩa) -> không đoán, giữ dòng bot cũ.
    applyHeartbeat(s, hb('a99', { host: 'Win170559' }), at(2));
    applyHeartbeat(s, { status: 'idle', host: 'Win170559', version: '1.1.8' }, at(3));
    expect(Object.keys(s.agents).sort()).toEqual(['a12', 'a99', 'default']);
  });
});

describe('v1.2.1: phiên Facebook của 1 VPS hỏng -> dồn Page, tự chia lại', () => {
  it('máy phiên hỏng không được chia Page, lệnh của máy đó máy khác nhận thay; đăng nhập lại -> chia lại', () => {
    const s = emptyBotState();
    const fb = (status: string) => ({ facebook: { status } as never });
    applyHeartbeat(s, hb('a4', fb('ok')), T0);
    applyHeartbeat(s, hb('a12', fb('ok')), T0);
    expect(pagesOfAgent('a4', ids37, activeAgents(s, T0))).toHaveLength(19);
    queueScan(s, { mode: 'today', requestedBy: null, targets: ['a4', 'a12'] }, T0);
    applyHeartbeat(s, hb('a12', { ...fb('checkpoint'), status: 'running' }), at(1));
    expect(activeAgents(s, at(1)).map((a) => a.id)).toEqual(['a4']);
    expect(pagesOfAgent('a4', ids37, activeAgents(s, at(1)))).toBeNull();
    const j1 = applyHeartbeat(s, hb('a4', fb('ok')), at(2)).job;
    finishRun(s, j1!.id, { status: 'success' }, at(3));
    expect(applyHeartbeat(s, hb('a4', fb('ok')), at(4)).job?.agentId).toBe('a12');
    applyHeartbeat(s, hb('a12', fb('ok')), at(5));
    expect(pagesOfAgent('a4', ids37, activeAgents(s, at(5)))).toHaveLength(19);
  });
});

describe('v1.2.1: quét lại 1 ngày - Ghi đè / Bổ sung / Chỉ Page thiếu', () => {
  it('giữ lựa chọn cho mode date, bỏ với mode khác; bot cũ (< 1.2.1) bị từ chối khi không phải ghi đè', () => {
    const s = emptyBotState();
    applyHeartbeat(s, hb('a4', { version: '1.2.1' }), T0);
    expect(queueScan(s, { mode: 'date', date: '2026-12-10', write: 'merge', requestedBy: null }, T0)[0].write).toBe('merge');
    s.requests = [];
    expect(queueScan(s, { mode: 'date', date: '2026-12-10', write: 'replace', requestedBy: null }, T0)[0].write).toBeUndefined();
    s.requests = [];
    expect(queueScan(s, { mode: 'today', write: 'missing', requestedBy: null }, T0)[0].write).toBeUndefined();
    s.requests = [];
    applyHeartbeat(s, hb('a4', { version: '1.2.0' }), at(1));
    expect(() => queueScan(s, { mode: 'date', date: '2026-12-10', write: 'missing', requestedBy: null }, at(1))).toThrow(/1\.2\.1/);
    expect(() => queueScan(s, { mode: 'date', date: '2026-12-10', write: 'replace', requestedBy: null }, at(1))).not.toThrow();
  });
});
