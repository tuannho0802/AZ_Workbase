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
import { BotHeartbeat, BotRun, BotState } from './fanpage-kpi-bot-state';

export const BOT_OFFLINE_ALERT_MS = 30 * 60 * 1000;
export const BOT_SLOT_GRACE_MS = 30 * 60 * 1000;
/** Lượt thành công nhưng có từ N Page lỗi trở lên -> báo (đổi bằng env FANPAGE_KPI_ALERT_FAILED_PAGES). */
export const DEFAULT_ALERT_FAILED_PAGES = 3;
const VN_OFFSET_MS = 7 * 3600 * 1000;
const BAD_FB = new Set(['logged_out', 'checkpoint', 'missing']);

export type BotAlertKind = 'offline' | 'online' | 'missed_slot' | 'run_failed' | 'pages_failed' | 'stalled';
export interface BotAlert {
  kind: BotAlertKind;
  /** Khoá chống trùng (dedupeSuffix của thông báo). */
  key: string;
  params: Record<string, string | number>;
}

export const offlineAfterMs = (hb: BotHeartbeat) => Math.max(BOT_OFFLINE_ALERT_MS, (hb.pollSeconds ?? 60) * 2500);

/** Bot mất liên lạc đủ lâu để báo (chưa báo cho đợt này). Bot TẮT bằng nút nguồn cũng tính (chủ động tắt thì vẫn nên biết). */
export function offlineAlert(state: BotState, now: Date): BotAlert | null {
  const hb = state.heartbeat;
  if (!hb) return null;
  const silentMs = now.getTime() - new Date(hb.at).getTime();
  if (hb.status !== 'stopped' && silentMs <= offlineAfterMs(hb)) return null;
  if (state.alerts?.offlineHbAt === hb.at) return null;
  return {
    kind: 'offline',
    key: `offline:${hb.at}`,
    params: { minutes: Math.max(0, Math.round(silentMs / 60000)), ...(hb.status === 'stopped' ? { stopped: 1 } : {}), ...hostParam(hb) },
  };
}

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
  const hb = state.heartbeat;
  if (!hb || !online || !hb.schedule?.enabled || BAD_FB.has(hb.facebook?.status ?? '')) return [];
  // Bot đang bận lượt khác -> lượt lịch sẽ chạy ngay sau đó (bot tự chạy bù trong ngày), chưa phải lỡ.
  if (hb.status === 'running' || state.runs.some((r) => r.status === 'running')) return [];
  const vn = new Date(now.getTime() + VN_OFFSET_MS);
  const date = vn.toISOString().slice(0, 10);
  const dayStartUtc = Date.UTC(vn.getUTCFullYear(), vn.getUTCMonth(), vn.getUTCDate()) - VN_OFFSET_MS;
  const out: BotAlert[] = [];
  for (const slot of ['morning', 'evening'] as const) {
    const min = hhmmMinutes(hb.schedule[slot]);
    if (min == null) continue;
    const at = dayStartUtc + min * 60000;
    if (now.getTime() < at + BOT_SLOT_GRACE_MS) continue;
    const key = `${date}:${slot}`;
    if (state.alerts?.missedSlots?.includes(key)) continue;
    const ran = state.runs.some((r) => r.mode === SLOT_MODE[slot] && new Date(r.startedAt).getTime() >= at - 5 * 60000);
    if (ran) continue;
    out.push({ kind: 'missed_slot', key: `missed:${key}`, params: { slot, time: hb.schedule[slot]!, ...hostParam(hb) } });
  }
  return out;
}

/** Bot gửi kết quả 1 lượt: lỗi -> run_failed; thành công mà >= N Page lỗi -> pages_failed. Lỗi do tài khoản Facebook hỏng: đã có báo riêng. */
export function runResultAlert(run: BotRun, hb: BotHeartbeat | null, failedPagesThreshold = DEFAULT_ALERT_FAILED_PAGES): BotAlert | null {
  const failedPages = run.pagesFailed?.length ?? 0;
  const base = { mode: run.mode, ...(run.message ? { message: run.message.slice(0, 200) } : {}), ...hostParam(hb) };
  if (run.status === 'failed') {
    if (BAD_FB.has(hb?.facebook?.status ?? '')) return null;
    return { kind: 'run_failed', key: `run:${run.id}`, params: base };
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

function hostParam(hb: BotHeartbeat | null | undefined): { host?: string } {
  return hb?.host ? { host: String(hb.host).slice(0, 60) } : {};
}

/** Ghi nhớ đã báo (để lần kiểm tra sau không tính lại). Giữ tối đa 10 khoá lượt lịch gần nhất. */
export function rememberAlerts(state: BotState, alerts: BotAlert[]): void {
  if (!alerts.length) return;
  const mem = { ...(state.alerts ?? {}) };
  for (const a of alerts) {
    if (a.kind === 'offline' && state.heartbeat) mem.offlineHbAt = state.heartbeat.at;
    if (a.kind === 'missed_slot') mem.missedSlots = [...(mem.missedSlots ?? []), a.key.replace(/^missed:/, '')].slice(-10);
  }
  state.alerts = mem;
}
