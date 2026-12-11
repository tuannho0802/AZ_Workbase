/**
 * "Báo sự cố bot" của Báo cáo KPI Fanpage - HÀM THUẦN (không DB, không đồng hồ: người gọi truyền `now`).
 *
 * Các sự cố báo cho người quản lý (`fanpage_kpi.manage`):
 *  - offline:     bot mất liên lạc quá 30 phút (hoặc lâu hơn 2.5 chu kỳ liên lạc bot báo) - 1 lần / đợt mất liên lạc;
 *  - online:      bot liên lạc lại sau khi đã báo offline;
 *  - missed_slot: quá giờ lượt sáng / tối (lịch của bot) 30 phút mà chưa có lượt chạy nào - 1 lần / lượt / ngày;
 *  - run_failed / pages_failed / stalled: báo ngay khi bot gửi kết quả (hoặc web phát hiện lượt treo).
 * Kiểm tra offline / lỡ lịch cần có người gọi định kỳ: cron `GET /api/fanpage-kpi-cron/bot-watchdog` (Uptime 10-15 phút),
 * và mỗi lần có người mở trang Báo cáo KPI Fanpage.
 */
import { BotHeartbeat, BotRun, BotState, agentKey } from './fanpage-kpi-bot-state';
import { LEGACY_AGENT, sortAgents } from './fanpage-kpi-bot-agents';

export const BOT_OFFLINE_ALERT_MS = 30 * 60 * 1000;
/** Khung gom sự cố lượt quét thành 1 thông báo. */
export const BOT_ALERT_DIGEST_MS = 10 * 60 * 1000;
/** Lời nhắn bot gửi khi lượt quét dừng bằng tay (bot v1.0.8 `STOPPED_MSG`). */
export const STOPPED_BY_USER_PREFIX = 'Đã dừng bằng tay';
export const BOT_SLOT_GRACE_MS = 30 * 60 * 1000;
/** Lượt thành công nhưng có từ N Page lỗi trở lên -> báo (đổi bằng env FANPAGE_KPI_ALERT_FAILED_PAGES). */
export const DEFAULT_ALERT_FAILED_PAGES = 3;
const VN_OFFSET_MS = 7 * 3600 * 1000;
const BAD_FB = new Set(['logged_out', 'checkpoint', 'missing']);

export type BotAlertKind = 'offline' | 'online' | 'missed_slot' | 'run_failed' | 'pages_failed' | 'stalled' | 'runs_digest' | 'page_hidden';
export interface BotAlert {
  kind: BotAlertKind;
  /** Khoá chống trùng (dedupeSuffix của thông báo). */
  key: string;
  params: Record<string, string | number>;
  /** v1.1.9 nhiều máy: máy gặp sự cố (để nhớ đã báo theo từng máy). */
  agent?: string;
}

export const offlineAfterMs = (hb: BotHeartbeat) => Math.max(BOT_OFFLINE_ALERT_MS, (hb.pollSeconds ?? 60) * 2500);

/** Mốc heartbeat lúc đã báo "offline" cho máy `key` (máy bot cũ dùng trường cũ `offlineHbAt`). */
export function offlineMark(state: BotState, key: string): string | undefined {
  return key === LEGACY_AGENT ? state.alerts?.offlineHbAt : state.alerts?.offlineAgents?.[key];
}

/** Máy liên lạc lại: quên mốc "đã báo offline", trả mốc cũ (để báo "hoạt động lại" 1 lần). */
export function clearOfflineMark(state: BotState, key: string): string | undefined {
  const at = offlineMark(state, key);
  if (!at || !state.alerts) return at;
  if (key === LEGACY_AGENT) delete state.alerts.offlineHbAt;
  else if (state.alerts.offlineAgents) delete state.alerts.offlineAgents[key];
  return at;
}

/**
 * Máy bot mất liên lạc đủ lâu để báo (chưa báo cho đợt này). Bot TẮT bằng nút nguồn cũng tính (chủ động tắt thì vẫn nên biết).
 * Nhiều máy (v1.1.9): xét TỪNG máy - 1 VPS chết vẫn báo dù VPS kia vẫn chạy.
 */
export function offlineAlerts(state: BotState, now: Date): BotAlert[] {
  const entries = Object.keys(state.agents ?? {}).length
    ? sortAgents(Object.entries(state.agents).map(([id, hb]) => ({ id, name: hb.name, hb })))
    : state.heartbeat
      ? [{ id: agentKey(state.heartbeat), name: state.heartbeat.name, hb: state.heartbeat }]
      : [];
  const out: BotAlert[] = [];
  for (const { id, hb } of entries) {
    const silentMs = now.getTime() - new Date(hb.at).getTime();
    if (hb.status !== 'stopped' && silentMs <= offlineAfterMs(hb)) continue;
    if (offlineMark(state, id) === hb.at) continue;
    out.push({
      kind: 'offline',
      key: id === LEGACY_AGENT ? `offline:${hb.at}` : `offline:${id}:${hb.at}`,
      agent: id,
      params: { minutes: Math.max(0, Math.round(silentMs / 60000)), ...(hb.status === 'stopped' ? { stopped: 1 } : {}), ...hostParam(hb) },
    });
  }
  return out;
}

/** Như `offlineAlerts` nhưng chỉ 1 cảnh báo đầu tiên (giữ cho chỗ gọi cũ). */
export const offlineAlert = (state: BotState, now: Date): BotAlert | null => offlineAlerts(state, now)[0] ?? null;

/** 'HH:MM' -> phút trong ngày (null = trống / sai). */
function hhmmMinutes(v?: string): number | null {
  const m = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(String(v ?? '').trim());
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}

/** Lượt sáng = chốt ngày hôm qua (bot báo chế độ `catchup`), lượt tối = tạm tính hôm nay (`today`). */
const SLOT_MODE: Record<'morning' | 'evening', BotRun['mode']> = { morning: 'catchup', evening: 'today' };

/**
 * Lượt lịch đã quá giờ + 30 phút trong NGÀY VN hôm nay mà không có lượt chạy nào cùng loại bắt đầu từ (giờ lượt - 5 phút).
 * Chỉ xét khi bot đang liên lạc được (mất liên lạc đã có báo offline), đang rảnh, lịch đang bật, tài khoản Facebook không
 * hỏng (đã có báo riêng) và chưa báo lượt đó.
 */
export function missedSlotAlerts(state: BotState, now: Date, online: boolean): BotAlert[] {
  if (!online) return [];
  const entries = Object.keys(state.agents ?? {}).length
    ? Object.entries(state.agents)
    : state.heartbeat
      ? [[agentKey(state.heartbeat), state.heartbeat] as const]
      : [];
  // Nhiều máy (v1.1.9): mỗi máy có lịch riêng, chỉ xét lượt của chính máy đó. Máy đã mất liên lạc: có báo offline riêng.
  return entries.flatMap(([key, hb]) =>
    now.getTime() - new Date(hb.at).getTime() > offlineAfterMs(hb) ? [] : agentMissedSlots(state, key, hb, now),
  );
}

function agentMissedSlots(state: BotState, agent: string, hb: BotHeartbeat, now: Date): BotAlert[] {
  if (hb.status === 'stopped' || !hb.schedule?.enabled || BAD_FB.has(hb.facebook?.status ?? '')) return [];
  const runs = state.runs.filter((r) => agentKey(r) === agent);
  // Bot đang bận lượt khác -> lượt lịch sẽ chạy ngay sau đó (bot tự chạy bù trong ngày), chưa phải lỡ.
  if (hb.status === 'running' || runs.some((r) => r.status === 'running')) return [];
  const vn = new Date(now.getTime() + VN_OFFSET_MS);
  const date = vn.toISOString().slice(0, 10);
  const dayStartUtc = Date.UTC(vn.getUTCFullYear(), vn.getUTCMonth(), vn.getUTCDate()) - VN_OFFSET_MS;
  const out: BotAlert[] = [];
  for (const slot of ['morning', 'evening'] as const) {
    const min = hhmmMinutes(hb.schedule[slot]);
    if (min == null) continue;
    const at = dayStartUtc + min * 60000;
    if (now.getTime() < at + BOT_SLOT_GRACE_MS) continue;
    const key = agent === LEGACY_AGENT ? `${date}:${slot}` : `${date}:${slot}:${agent}`;
    if (state.alerts?.missedSlots?.includes(key)) continue;
    const ran = runs.some((r) => r.mode === SLOT_MODE[slot] && new Date(r.startedAt).getTime() >= at - 5 * 60000);
    if (ran) continue;
    out.push({ kind: 'missed_slot', key: `missed:${key}`, agent, params: { slot, time: hb.schedule[slot]!, ...hostParam(hb) } });
  }
  return out;
}

/** Bot gửi kết quả 1 lượt: lỗi -> run_failed; thành công mà >= N Page lỗi -> pages_failed. Lỗi do tài khoản Facebook hỏng: đã có báo riêng. */
export function runResultAlert(
  run: BotRun,
  hb: BotHeartbeat | null,
  failedPagesThreshold = DEFAULT_ALERT_FAILED_PAGES,
  /** Tên các Page lỗi / bị bỏ qua lấy từ "Chi tiết" bot gửi (để thông báo gộp nêu đúng Page). */
  problemPages: string[] = [],
): BotAlert | null {
  // Người dùng bấm "Dừng quét" trên máy bot (v1.0.8, vd để cập nhật) -> không phải sự cố.
  if (run.message?.startsWith(STOPPED_BY_USER_PREFIX)) return null;
  const failedPages = run.pagesFailed?.length ?? 0;
  const base = { mode: run.mode, ...(run.message ? { message: run.message.slice(0, 200) } : {}), ...hostParam(hb) };
  if (run.status === 'failed') {
    if (BAD_FB.has(hb?.facebook?.status ?? '')) return null;
    const names = problemPages.length ? problemPages : (run.pagesFailed ?? []);
    return { kind: 'run_failed', key: `run:${run.id}`, params: { ...base, ...(names.length ? { pages: names.slice(0, 5).join(', ').slice(0, 200) } : {}) } };
  }
  if (run.status === 'success' && failedPages >= Math.max(1, failedPagesThreshold)) {
    return {
      kind: 'pages_failed',
      key: `run:${run.id}`,
      params: { ...base, failed: failedPages, ...(run.pagesOk != null ? { ok: run.pagesOk } : {}), pages: run.pagesFailed!.slice(0, 5).join(', ').slice(0, 200) },
    };
  }
  return null;
}

/** Lượt bị web đánh dấu dừng (bot báo không còn chạy / mất liên lạc giữa lượt). */
export const stalledAlert = (run: BotRun, hb: BotHeartbeat | null): BotAlert => ({
  kind: 'stalled',
  key: `run:${run.id}`,
  params: { mode: run.mode, ...(run.message ? { message: run.message.slice(0, 200) } : {}), ...hostParam(hb) },
});

/** Máy bot trong thông báo: "A4 (WIN165377)" khi đã đặt tên, không thì tên máy Windows. */
export function hostParam(hb: BotHeartbeat | null | undefined): { host?: string } {
  const host = hb?.host ? String(hb.host).slice(0, 60) : '';
  const name = hb?.name ? String(hb.name).slice(0, 40) : '';
  const label = name && host && name !== host ? `${name} (${host})` : name || host;
  return label ? { host: label } : {};
}

/** Ghi nhớ đã báo (để lần kiểm tra sau không tính lại). Giữ tối đa 20 khoá lượt lịch gần nhất. */
export function rememberAlerts(state: BotState, alerts: BotAlert[]): void {
  if (!alerts.length) return;
  const mem = { ...(state.alerts ?? {}) };
  for (const a of alerts) {
    if (a.kind === 'offline') {
      const key = a.agent ?? (state.heartbeat ? agentKey(state.heartbeat) : LEGACY_AGENT);
      const hb = state.agents?.[key] ?? state.heartbeat;
      if (!hb) continue;
      if (key === LEGACY_AGENT) mem.offlineHbAt = hb.at;
      else mem.offlineAgents = { ...(mem.offlineAgents ?? {}), [key]: hb.at };
    }
    if (a.kind === 'missed_slot') mem.missedSlots = [...(mem.missedSlots ?? []), a.key.replace(/^missed:/, '')].slice(-20);
  }
  state.alerts = mem;
}

const RUN_KINDS = new Set<BotAlertKind>(['run_failed', 'pages_failed', 'stalled']);
export const isRunAlert = (a: BotAlert) => RUN_KINDS.has(a.kind);

/** Đưa sự cố lượt quét vào khung gom (mở khung mới nếu chưa có). Giữ tối đa 20 mục chi tiết, `count` vẫn đếm đủ. */
export function addRunAlerts(state: BotState, alerts: BotAlert[], now: Date): void {
  const run = alerts.filter(isRunAlert);
  if (!run.length) return;
  const mem = (state.alerts = { ...(state.alerts ?? {}) });
  const d = mem.runDigest ?? { since: now.toISOString(), count: 0, items: [] };
  d.count += run.length;
  d.items = [...d.items, ...run.map((a) => ({ kind: a.kind, key: a.key, params: a.params }))].slice(-20);
  mem.runDigest = d;
}

/**
 * Khung gom đã đủ 10 phút -> 1 thông báo: 1 sự cố thì giữ nguyên nội dung; nhiều sự cố thì gộp "N lượt quét gặp sự cố"
 * (kèm số lượt lỗi / dừng giữa chừng / nhiều Page lỗi, các Page liên quan, lý do gần nhất). Trả null khi chưa tới hạn.
 */
export function flushRunDigest(state: BotState, now: Date): BotAlert | null {
  const d = state.alerts?.runDigest;
  if (!d || now.getTime() - new Date(d.since).getTime() < BOT_ALERT_DIGEST_MS) return null;
  delete state.alerts!.runDigest;
  if (d.count === 1 && d.items[0]) return d.items[0] as BotAlert;
  const by = (k: string) => d.items.filter((i) => i.kind === k).length;
  const pages = [
    ...new Set(
      d.items.flatMap((i) => (typeof i.params.pages === 'string' && i.params.pages ? i.params.pages.split(', ') : [])),
    ),
  ];
  const last = [...d.items].reverse().find((i) => typeof i.params.message === 'string');
  const host = d.items.find((i) => i.params.host)?.params.host;
  return {
    kind: 'runs_digest',
    key: `digest:${d.since}`,
    params: {
      count: d.count,
      failed: by('run_failed'),
      stalled: by('stalled'),
      pagesFailed: by('pages_failed'),
      minutes: Math.round((now.getTime() - new Date(d.since).getTime()) / 60000),
      ...(pages.length ? { pages: pages.slice(0, 6).join(', ').slice(0, 200) } : {}),
      ...(last ? { message: String(last.params.message).slice(0, 200) } : {}),
      ...(host ? { host } : {}),
    },
  };
}

/** Còn khung gom chưa gửi mà đã tới hạn. */
export const runDigestDue = (state: BotState, now: Date) =>
  !!state.alerts?.runDigest && now.getTime() - new Date(state.alerts.runDigest.since).getTime() >= BOT_ALERT_DIGEST_MS;
