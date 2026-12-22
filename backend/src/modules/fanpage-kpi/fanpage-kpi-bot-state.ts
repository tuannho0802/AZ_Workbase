/**
 * Trạng thái "cầu nối" giữa web AZWorkbase và bot quét Facebook (bot chạy trên máy văn phòng / máy có Chromium).
 *
 * Vì sao cần: backend chạy trên Vercel (serverless) KHÔNG thể mở trình duyệt đã đăng nhập Facebook, còn bot chạy ở
 * máy khác không có cổng nào để web gọi vào. Nên bot chủ động gọi ra (heartbeat) theo chu kỳ:
 *   - web biết bot đang Online/Offline, đang quét hay rảnh, lần chạy gần nhất thành công hay lỗi;
 *   - Admin bấm "Quét ngay" trên web -> tạo 1 yêu cầu chờ; lần heartbeat kế tiếp bot nhận yêu cầu và chạy.
 *
 * Lưu trong bảng `settings` có sẵn (key `fanpage_kpi.bot_state`, JSON) -> KHÔNG cần migration.
 * File này chỉ có hàm THUẦN (không DB) để test dễ; service lo khoá dòng + đọc/ghi.
 */
import { randomUUID } from 'crypto';
import { kpiDateOf, weekDates } from './fanpage-kpi-window';
import { LEGACY_AGENT, isAgentActive, sortAgents } from './fanpage-kpi-bot-agents';

export const BOT_STATE_KEY = 'fanpage_kpi.bot_state';
export const BOT_RUNS_KEEP = 30;
/** Lượt chạy "running" quá lâu không báo kết thúc (bot tắt giữa chừng) -> hiển thị là lỗi. */
export const BOT_RUN_STALE_MS = 3 * 60 * 60 * 1000;
/**
 * Bot v1.0.7+ gửi kèm mã lượt đang chạy (`activeRunId`) trong heartbeat. Lượt "running" mà bot báo KHÔNG còn chạy -> đánh dấu
 * lỗi ngay (bot tắt / khởi động lại giữa lượt). Chừa 2 phút cho lượt vừa tạo (bot chưa kịp gửi mã).
 */
export const BOT_RUN_GRACE_MS = 2 * 60 * 1000;
/** Đang có lượt chạy mà bot mất liên lạc quá 10 phút (hoặc 2.5 chu kỳ liên lạc nếu dài hơn) -> coi lượt đó đã dừng. */
export const BOT_RUN_LOST_MS = 10 * 60 * 1000;
export const RUN_STOPPED_MSG = 'Bot ngừng giữa chừng: bot báo không còn chạy lượt này (bot bị tắt / khởi động lại giữa lượt).';
export const RUN_LOST_MSG = 'Mất liên lạc với bot giữa lượt quét (máy bot tắt / mất mạng / bot bị treo).';
/** Yêu cầu "Quét ngay" không có bot nào nhận sau 24 giờ -> tự huỷ. */
export const BOT_REQUEST_EXPIRE_MS = 24 * 60 * 60 * 1000;
const MIN_ONLINE_MS = 3 * 60 * 1000;

/** newpages = kéo số liệu các ngày gần nhất cho Page mới thêm / còn thiếu ngày (web bấm được, bot v1.0.5+). */
/** weekly = TỔNG KẾT TUẦN (bot v1.2.0+): quét lại T2-T7 của tuần, chế độ cập nhật không ghi đè. */
export type BotScanMode = 'catchup' | 'today' | 'date' | 'backfill' | 'newpages' | 'page' | 'weekly';
/**
 * Chế độ của 1 lượt chạy: như BotScanMode + `range` (quét lại khoảng ngày - bấm ở giao diện bot, `date` = ngày đầu, `dates` =
 * các ngày) + `newpages` (bot tự kéo số liệu những ngày gần nhất cho Page mới thêm). Hai chế độ sau chỉ bot tạo.
 */
export type BotRunMode = BotScanMode | 'range';
export type BotRunSource = 'web' | 'schedule' | 'manual';
export type BotRunStatus = 'running' | 'success' | 'failed';

export interface BotUserRef {
  id: number;
  name: string;
}

export interface BotScanRequest {
  id: string;
  mode: BotScanMode;
  date?: string;
  /** mode = weekly: các ngày KPI cần quét (T2-T7 của tuần, chỉ ngày đã bắt đầu). */
  dates?: string[];
  /** mode = page: Page cần quét riêng (bot v1.0.9+). */
  fanpageId?: number;
  pageName?: string;
  /** mode = page: quét lại + XÁC MINH follower, ghi đè số đúng, gỡ cờ Nghi ngờ (bot v1.1.0+). */
  verify?: boolean;
  /** v1.1.9 nhiều máy: yêu cầu dành cho máy này (thiếu = máy nào rảnh trước nhận). */
  agentId?: string;
  /** v1.2.1 (mode date): replace = ghi đè (mặc định) | merge = bổ sung | missing = chỉ Page chưa có số liệu chốt. */
  write?: 'replace' | 'merge' | 'missing';
  requestedAt: string;
  requestedBy: BotUserRef | null;
}

export interface BotRun {
  id: string;
  source: BotRunSource;
  mode: BotRunMode;
  date?: string;
  requestedBy?: BotUserRef | null;
  startedAt: string;
  finishedAt?: string;
  status: BotRunStatus;
  dates?: string[];
  pagesOk?: number;
  pagesFailed?: string[];
  message?: string;
  /** v1.1.9: máy chạy lượt này (thiếu = bot cũ / 1 máy). */
  agentId?: string;
  /** Mã bot tự sinh cho lần bắt đầu lượt: bot gửi lại (timeout -> thử lại) cùng mã -> trả lại lượt cũ, không tạo lượt thứ 2. */
  requestKey?: string;
  /** Lúc web nhận báo kết thúc của bot (chống xử lý 2 lần khi bot gửi lại báo kết thúc). */
  reportedAt?: string;
}

/** Trạng thái tài khoản Facebook của bot (bot v1.0.3+, từ lần KIỂM TRA THẬT gần nhất). */
export const BOT_FB_STATUSES = ['ok', 'logged_out', 'checkpoint', 'error', 'missing', 'unknown'] as const;
export type BotFbStatus = (typeof BOT_FB_STATUSES)[number];
/** Trạng thái làm bot KHÔNG quét được (cần người đăng nhập / xác minh lại). */
export const BOT_FB_BAD: ReadonlySet<string> = new Set(['logged_out', 'checkpoint', 'missing']);
export interface BotFacebookStatus {
  status: BotFbStatus;
  checkedAt?: string;
  detail?: string;
  /** 4 số cuối id tài khoản Facebook đang dùng ("…1234"). */
  account?: string;
  label?: string;
  backups?: number;
  healthyBackups?: number;
}

/**
 * Trạng thái tài khoản Facebook của bot vừa ĐỔI theo hướng cần báo người quản lý: tốt/chưa rõ -> hỏng (trả trạng thái
 * hỏng), hoặc hỏng -> tốt lại (trả 'ok'). Lần đầu nhận trạng thái (bot vừa nâng cấp) mà đã hỏng cũng báo. Còn lại: null.
 */
export function fbStatusChange(prev: string | null, next: string | null): string | null {
  if (!next || next === prev) return null;
  if (BOT_FB_BAD.has(next)) return prev && BOT_FB_BAD.has(prev) ? null : next;
  if (next === 'ok' && prev && BOT_FB_BAD.has(prev)) return 'ok';
  return null;
}

export interface BotHeartbeat {
  at: string;
  /** stopped = bot đã TẮT bằng nút nguồn trên máy bot (không tự chạy lại) -> web hiện "Đã tắt" ngay, không chờ hết hạn. */
  status: 'idle' | 'running' | 'stopped';
  host?: string;
  version?: string;
  message?: string;
  pollSeconds?: number;
  nextScheduledAt?: string;
  facebook?: BotFacebookStatus;
  /** Số Page bot đang biết (đồng bộ từ web qua heartbeat) - so với số Page trên web. */
  pageCount?: number;
  /** Lịch quét chính của bot (v1.0.6): sáng = chốt ngày hôm qua, tối = tạm tính hôm nay ('HH:MM', thiếu = tắt). */
  schedule?: { enabled: boolean; morning?: string; evening?: string; weekly?: string; weeklyDay?: number };
  /** v1.0.7+: true = bot gửi `activeRunId` (lượt đang chạy, null = rảnh) -> web phát hiện lượt treo ngay. */
  runTracking?: boolean;
  activeRunId?: string | null;
  /** v1.0.7+: có lượt quét đang chạy ở TIẾN TRÌNH KHÁC trên máy bot (chạy tay bằng lệnh) -> không kết luận lượt treo. */
  lockedElsewhere?: boolean;
  /** v1.0.7+: tiến độ lượt đang chạy (vd 12/42 Page). */
  progress?: { done: number; total: number };
  /** v1.1.9: mã máy (Tool tự sinh, cố định theo máy) - chạy nhiều VPS thì mỗi máy 1 mã. */
  agentId?: string;
  /** v1.1.9: tên máy đặt ở Tool (vd "A4") + lúc đặt - bên đổi sau (web / Tool) thắng. */
  agentName?: string | null;
  agentNameAt?: string;
  /** Tên máy đang dùng (đã đồng bộ web <-> Tool) + lúc đổi. */
  name?: string | null;
  nameAt?: string;
  /** v1.1.9: số tab quét song song Tool đang dùng / bỏ giới hạn theo RAM. */
  tabs?: number;
  ignoreRam?: boolean;
}

/** Bộ nhớ chống báo trùng của "Báo sự cố bot" (xem fanpage-kpi-bot-watch.ts). */
export interface BotAlertMemory {
  /** `at` của heartbeat cuối cùng khi đã báo "bot offline" (bot online lại -> báo đã hoạt động lại rồi xoá). */
  offlineHbAt?: string;
  /** v1.1.9 nhiều máy: như `offlineHbAt` cho từng máy (khoá = mã máy). */
  offlineAgents?: Record<string, string>;
  /** Khoá lượt lịch đã báo lỡ ('YYYY-MM-DD:morning'). */
  missedSlots?: string[];
  /**
   * Gom sự cố lượt quét (lỗi / nhiều Page lỗi / dừng giữa chừng) trong 1 khung 10 phút thành 1 thông báo duy nhất
   * (vd bot bù 10 Page mới, mỗi Page 1 lượt -> 1 thông báo thay vì 10). Xem fanpage-kpi-bot-watch.ts.
   */
  runDigest?: {
    since: string;
    count: number;
    items: Array<{ kind: string; key: string; params: Record<string, string | number> }>;
  };
}

export interface BotState {
  /** Heartbeat gần nhất của BẤT KỲ máy nào (giữ cho web / code cũ). Từng máy: `agents`. */
  heartbeat: BotHeartbeat | null;
  /** v1.1.9: heartbeat gần nhất của TỪNG máy (khoá = mã máy, bot cũ = 'default'). */
  agents: Record<string, BotHeartbeat>;
  /** Yêu cầu "Quét" đang chờ (nhiều máy: mỗi máy 1 yêu cầu). */
  requests: BotScanRequest[];
  runs: BotRun[];
  alerts?: BotAlertMemory;
}

/** Máy bot cũ (không gửi mã máy) không liên lạc quá 7 ngày -> bỏ khỏi danh sách. */
export const BOT_AGENT_FORGET_MS = 7 * 24 * 60 * 60 * 1000;

export const emptyBotState = (): BotState => ({
  heartbeat: null,
  agents: {},
  requests: [],
  runs: [],
});

/** Khoá máy của 1 heartbeat / lượt / yêu cầu (bot cũ không gửi mã -> 'default'). */
export const agentKey = (x?: { agentId?: string | null } | null): string => x?.agentId || LEGACY_AGENT;
/** Heartbeat của máy chạy lượt / yêu cầu này. */
export const hbOf = (state: BotState, key: string): BotHeartbeat | null => {
  const a = state.agents?.[key];
  if (a) return a;
  // Trạng thái cũ (chưa có `agents`): heartbeat chung là của máy đó.
  const hb = state.heartbeat;
  return hb && !Object.keys(state.agents ?? {}).length && agentKey(hb) === key ? hb : null;
};

export function parseBotState(raw: string | null | undefined): BotState {
  if (!raw) return emptyBotState();
  try {
    const v = JSON.parse(raw) as Partial<BotState> & { request?: BotScanRequest | null };
    const hb = v.heartbeat ?? null;
    const agents = v.agents && typeof v.agents === 'object' ? v.agents : hb ? { [agentKey(hb)]: hb } : {};
    const requests = Array.isArray(v.requests) ? v.requests : v.request ? [v.request] : [];
    return {
      heartbeat: hb,
      agents,
      requests,
      runs: Array.isArray(v.runs) ? v.runs.slice(0, BOT_RUNS_KEEP) : [],
      ...(v.alerts && typeof v.alerts === 'object' ? { alerts: v.alerts } : {}),
    };
  } catch {
    return emptyBotState();
  }
}

const newId = () => randomUUID().slice(0, 8);

function pushRun(state: BotState, run: BotRun): void {
  const all = [run, ...state.runs.filter((r) => r.id !== run.id)];
  // Lượt ĐANG CHẠY không bị đẩy khỏi danh sách (nhiều máy / bù từng Page tạo > 30 lượt trong lúc 1 lượt dài còn chạy):
  // bị đẩy ra -> bot báo kết thúc nhận 404, lượt kẹt "đang chạy" rồi bị coi là "ngừng giữa chừng" dù đã xong.
  // Trần cứng 2 x BOT_RUNS_KEEP: lượt treo thật được watchdog đóng sau tối đa 3 giờ rồi rơi khỏi danh sách.
  state.runs = [
    ...all.slice(0, BOT_RUNS_KEEP),
    ...all
      .slice(BOT_RUNS_KEEP)
      .filter((r) => r.status === 'running')
      .slice(0, BOT_RUNS_KEEP),
  ];
}

/** Bỏ yêu cầu quá hạn (không bot nào nhận sau 24h). */
function expireRequest(state: BotState, now: Date): void {
  state.requests ??= [];
  state.requests = state.requests.filter((r) => now.getTime() - new Date(r.requestedAt).getTime() <= BOT_REQUEST_EXPIRE_MS);
}

/**
 * Yêu cầu máy `key` được nhận: yêu cầu dành riêng cho máy đó, yêu cầu chung (không chỉ định máy), hoặc yêu cầu của máy ĐÃ
 * NGỪNG (tắt / mất liên lạc) - máy còn sống nhận thay; lúc đó web đã chia phần Page của máy ngừng cho máy còn sống.
 */
export function claimableBy(r: BotScanRequest, key: string, state?: BotState, now?: Date): boolean {
  if (!r.agentId || r.agentId === key) return true;
  if (!state || !now) return false;
  return !isAgentActive(state.agents?.[r.agentId], now);
}

/** Tên máy sau khi đồng bộ: Tool gửi tên MỚI hơn tên đang lưu (đổi ở web) -> lấy tên của Tool; ngược lại giữ tên đang lưu. */
function resolveName(prev: BotHeartbeat | null, hb: Omit<BotHeartbeat, 'at'>, now: Date): { name: string | null; nameAt?: string } {
  const sent = hb.agentName === undefined ? undefined : (String(hb.agentName ?? '').trim().slice(0, 40) || null);
  if (sent === undefined) return { name: prev?.name ?? null, ...(prev?.nameAt ? { nameAt: prev.nameAt } : {}) };
  const sentAt = hb.agentNameAt && !Number.isNaN(Date.parse(hb.agentNameAt)) ? new Date(hb.agentNameAt).toISOString() : null;
  if (prev?.nameAt && (!sentAt || sentAt <= prev.nameAt)) return { name: prev.name ?? null, nameAt: prev.nameAt };
  // Tool chưa từng đặt tên (gửi rỗng, không mốc) -> không xoá tên đã đặt ở web.
  if (!sent && !sentAt && prev?.name) return { name: prev.name, ...(prev.nameAt ? { nameAt: prev.nameAt } : {}) };
  return { name: sent, ...(sentAt || sent ? { nameAt: sentAt ?? now.toISOString() } : {}) };
}

/**
 * Bot báo "còn sống". Nếu bot đang RẢNH và có yêu cầu chờ cho máy này -> giao việc (chuyển yêu cầu thành 1 lượt "running").
 * Nhiều máy (v1.1.9): mỗi máy 1 heartbeat riêng trong `agents`, lượt / yêu cầu theo máy.
 */
export function applyHeartbeat(
  state: BotState,
  hb: Omit<BotHeartbeat, 'at'>,
  now: Date,
  claim = true,
): { state: BotState; job: BotScanRequest | null; stopped: BotRun[]; agent: { id: string; name: string | null; nameAt?: string } } {
  state.agents ??= {};
  state.requests ??= [];
  expireRequest(state, now);
  const resolved = resolveAgentKey(state, hb);
  if (resolved !== LEGACY_AGENT && !hb.agentId) hb = { ...hb, agentId: resolved };
  const key = resolved;
  const prev = hbOf(state, key);
  const { agentName: _n, agentNameAt: _a, name: _x, nameAt: _y, ...rest } = hb;
  const entry: BotHeartbeat = { ...rest, ...resolveName(prev, hb, now), at: now.toISOString() };
  // Bot trên máy này vừa nâng cấp lên bản có mã máy: bỏ dòng "bot cũ" của cùng máy, lượt đang chạy của nó thuộc mã mới.
  const legacy = state.agents[LEGACY_AGENT];
  if (key !== LEGACY_AGENT && legacy && (!legacy.host || legacy.host === hb.host)) {
    delete state.agents[LEGACY_AGENT];
    for (const r of state.runs) if (r.status === 'running' && !r.agentId) r.agentId = key;
    for (const r of state.requests) if (r.agentId === LEGACY_AGENT) r.agentId = key;
  }
  for (const [k, a] of Object.entries(state.agents))
    if (k !== key && now.getTime() - new Date(a.at).getTime() > BOT_AGENT_FORGET_MS) delete state.agents[k];
  state.agents[key] = entry;
  state.heartbeat = entry;
  const stopped = reconcileRuns(state, hb, now);
  let job: BotScanRequest | null = null;
  // Ưu tiên yêu cầu của chính máy này, rồi yêu cầu chung, rồi yêu cầu của máy đã ngừng.
  const order = (r: BotScanRequest) => (r.agentId === key ? 0 : !r.agentId ? 1 : 2);
  const pick = claim && hb.status === 'idle' ? state.requests.filter((r) => claimableBy(r, key, state, now)).sort((a, b) => order(a) - order(b))[0] : undefined;
  const idx = pick ? state.requests.indexOf(pick) : -1;
  if (idx >= 0) {
    job = state.requests.splice(idx, 1)[0];
    pushRun(state, {
      id: job.id,
      source: 'web',
      mode: job.mode,
      ...(job.date ? { date: job.date } : {}),
      requestedBy: job.requestedBy,
      startedAt: now.toISOString(),
      status: 'running',
      ...(hb.agentId ? { agentId: hb.agentId } : {}),
    });
    entry.status = 'running';
  }
  return { state, job, stopped, agent: { id: key, name: entry.name ?? null, ...(entry.nameAt ? { nameAt: entry.nameAt } : {}) } };
}

/**
 * Máy của 1 heartbeat. Không gửi mã máy (vd lệnh báo "đã tắt" của bot v1.1.9, hoặc bot từng bỏ trường mới khi backend còn cũ)
 * mà đúng 1 máy có mã đang chạy trên cùng tên máy Windows -> chính là máy đó (không tạo dòng "bot cũ" ma).
 */
export function resolveAgentKey(state: BotState, hb: Pick<BotHeartbeat, 'agentId' | 'host'>): string {
  if (hb.agentId) return hb.agentId;
  if (hb.host) {
    const same = Object.entries(state.agents ?? {}).filter(([k, a]) => k !== LEGACY_AGENT && a.host === hb.host);
    if (same.length === 1) return same[0][0];
  }
  return LEGACY_AGENT;
}

/** Đổi tên máy từ web (mốc thời gian = lúc đổi -> lần liên lạc kế tiếp Tool nhận tên mới). false = không có máy này. */
export function renameAgent(state: BotState, key: string, name: string | null, now: Date): boolean {
  const a = state.agents?.[key];
  if (!a) return false;
  a.name = name;
  a.nameAt = now.toISOString();
  if (state.heartbeat && agentKey(state.heartbeat) === key) Object.assign(state.heartbeat, { name, nameAt: a.nameAt });
  return true;
}

/** Bỏ 1 máy khỏi danh sách (VPS đã thôi dùng). Lượt đang chạy của máy đó giữ nguyên để tự kết thúc / hết hạn. */
export function forgetAgent(state: BotState, key: string): boolean {
  if (!state.agents?.[key]) return false;
  delete state.agents[key];
  state.requests = state.requests.filter((r) => r.agentId !== key);
  if (state.heartbeat && agentKey(state.heartbeat) === key)
    state.heartbeat = Object.values(state.agents).sort((a, b) => b.at.localeCompare(a.at))[0] ?? null;
  return true;
}

/** Máy đang làm việc (liên lạc trong 30 phút, chưa tắt) - dùng để chia Page / gửi yêu cầu quét. */
export function activeAgents(state: BotState, now: Date): Array<{ id: string; name: string | null; hb: BotHeartbeat }> {
  return sortAgents(
    Object.entries(state.agents ?? {})
      .filter(([, hb]) => isAgentActive(hb, now))
      .map(([id, hb]) => ({ id, name: hb.name ?? null, hb })),
  );
}

/**
 * Bot v1.0.7+ báo lượt đang chạy (`activeRunId`): lượt "running" khác (tạo quá 2 phút) mà bot không còn chạy -> lỗi ngay.
 * Bot cũ (không `runTracking`) hoặc đang có lượt ở tiến trình khác trên máy -> không kết luận. Trả các lượt vừa đổi.
 */
export function reconcileRuns(state: BotState, hb: Partial<BotHeartbeat>, now: Date): BotRun[] {
  if (!hb.runTracking || hb.lockedElsewhere) return [];
  const key = agentKey(hb);
  const changed: BotRun[] = [];
  for (const r of state.runs) {
    // Nhiều máy: chỉ xét lượt của CHÍNH máy này (máy khác đang chạy lượt của nó).
    if (r.status !== 'running' || r.id === hb.activeRunId || agentKey(r) !== key) continue;
    if (now.getTime() - new Date(r.startedAt).getTime() <= BOT_RUN_GRACE_MS) continue;
    Object.assign(r, { status: 'failed' as const, finishedAt: now.toISOString(), message: r.message ?? RUN_STOPPED_MSG });
    changed.push(r);
  }
  return changed;
}

/** Ngưỡng mất liên lạc khi đang có lượt chạy: 10 phút, hoặc 2.5 chu kỳ liên lạc bot báo nếu dài hơn. */
export const lostAfterMs = (hb: BotHeartbeat | null) => Math.max(BOT_RUN_LOST_MS, (hb?.pollSeconds ?? 60) * 2500);

/** Lượt "running" coi như đã dừng: quá 3 giờ, hoặc bot mất liên lạc quá ngưỡng. null = vẫn đang chạy. */
export function runStopReason(run: BotRun, hb: BotHeartbeat | null, now: Date): string | null {
  if (run.status !== 'running') return null;
  const age = now.getTime() - new Date(run.startedAt).getTime();
  if (age > BOT_RUN_STALE_MS) return 'Bot ngừng giữa chừng (không báo kết thúc).';
  if (!hb || hb.status === 'stopped') return hb ? RUN_STOPPED_MSG : null;
  const silent = now.getTime() - new Date(hb.at).getTime();
  return silent > lostAfterMs(hb) && age > lostAfterMs(hb) ? RUN_LOST_MSG : null;
}

/** Đánh dấu lỗi (ghi vào state) mọi lượt "running" đã dừng theo `runStopReason`. Trả các lượt vừa đổi. */
export function closeStoppedRuns(state: BotState, now: Date): BotRun[] {
  const changed: BotRun[] = [];
  for (const r of state.runs) {
    const why = runStopReason(r, hbOf(state, agentKey(r)), now);
    if (!why) continue;
    Object.assign(r, { status: 'failed' as const, finishedAt: now.toISOString(), message: r.message ?? why });
    changed.push(r);
  }
  return changed;
}

/** Bot tự chạy (lịch 9:00 / chạy tay trên máy) -> ghi 1 lượt "running" để web thấy. */
export function startRun(
  state: BotState,
  input: {
    source: BotRunSource;
    mode: BotRunMode;
    date?: string;
    agentId?: string;
    requestKey?: string;
  },
  now: Date,
): string {
  // Bot gửi lại lần bắt đầu (lần đầu đã ghi nhưng bot không nhận được trả lời) -> cùng 1 lượt.
  const again = input.requestKey
    ? state.runs.find((r) => r.requestKey === input.requestKey)
    : undefined;
  if (again) return again.id;
  const id = newId();
  pushRun(state, {
    id,
    source: input.source,
    mode: input.mode,
    ...(input.date ? { date: input.date } : {}),
    startedAt: now.toISOString(),
    status: 'running',
    ...(input.agentId ? { agentId: input.agentId } : {}),
    ...(input.requestKey ? { requestKey: input.requestKey } : {}),
  });
  setAgentStatus(state, agentKey(input), 'running');
  return id;
}

/** Báo kết thúc đang được xử lý quá lâu (tiến trình bị ngắt giữa chừng) -> cho bot báo lại. */
export const FINISH_CLAIM_MS = 10 * 60 * 1000;

/**
 * Nhận báo kết thúc của bot (gọi trong `mutate`, TRƯỚC khi xử lý): 'duplicate' = lần báo này đã / đang được xử lý (bot gửi lại sau
 * timeout) -> bỏ qua, không đếm lại "Page không thấy video" (2 lần = gắn nhầm "Nghi bị ẩn"), không báo sự cố 2 lần.
 * Lượt bị web tự đóng (mất liên lạc / ngừng giữa chừng) chưa có `reportedAt` -> vẫn nhận kết quả thật của bot.
 */
export function claimFinish(
  state: BotState,
  id: string,
  now: Date,
): 'ok' | 'duplicate' | 'missing' {
  const run = state.runs.find((r) => r.id === id);
  if (!run) return 'missing';
  const claimedAgo = run.reportedAt
    ? now.getTime() - new Date(run.reportedAt).getTime()
    : null;
  if (
    claimedAgo != null &&
    (run.status !== 'running' || claimedAgo < FINISH_CLAIM_MS)
  )
    return 'duplicate';
  run.reportedAt = now.toISOString();
  return 'ok';
}

/** Xử lý báo kết thúc lỗi giữa chừng -> bỏ dấu đã nhận để bot gửi lại được ngay. */
export function releaseFinish(state: BotState, id: string): void {
  const run = state.runs.find((r) => r.id === id);
  if (run && run.status === 'running') delete run.reportedAt;
}

export function finishRun(
  state: BotState,
  id: string,
  result: {
    status: 'success' | 'failed';
    message?: string;
    dates?: string[];
    pagesOk?: number;
    pagesFailed?: string[];
  },
  now: Date,
): boolean {
  const run = state.runs.find((r) => r.id === id);
  if (!run) return false;
  // Lượt từng bị coi là dừng (mất liên lạc) mà bot vẫn báo kết thúc -> lấy kết quả thật của bot.
  if (run.message === RUN_LOST_MSG || run.message === RUN_STOPPED_MSG) delete run.message;
  Object.assign(run, result, { finishedAt: now.toISOString() });
  setAgentStatus(state, agentKey(run), 'idle');
  return true;
}

function setAgentStatus(state: BotState, key: string, status: 'idle' | 'running'): void {
  const a = state.agents?.[key];
  if (a && a.status !== 'stopped') a.status = status;
  if (state.heartbeat && agentKey(state.heartbeat) === key && state.heartbeat !== a && state.heartbeat.status !== 'stopped')
    state.heartbeat.status = status;
}

export class BotRequestConflictError extends Error {}

/** Bot v1.0.9+ quét riêng được 1 Page. */
export function supportsPageScan(version: string | undefined): boolean {
  const [a, b, c] = (version ?? '').split('.').map(Number);
  return [a, b, c].every(Number.isInteger) && (a > 1 || (a === 1 && (b > 0 || c >= 9)));
}

/**
 * Bot chạy được Tổng kết tuần (mode = weekly). Tính năng này phát hành ở bản **1.1.4** (code ghi "v1.2.0" là tên lúc phát triển) ->
 * chặn ở 1.2.0 làm web từ chối Tổng kết tuần với chính bản 1.1.4 / 1.1.5 đã có tính năng. Bot cũ (< 1.1.4) sẽ hiểu nhầm thành
 * "quét các ngày còn thiếu".
 */
export function supportsWeeklyScan(version: string | undefined): boolean {
  const [a, b, c] = (version ?? '').split('.').map(Number);
  return [a, b, c].every(Number.isInteger) && (a > 1 || (a === 1 && (b > 1 || (b === 1 && c >= 4))));
}

/** Bot v1.2.1+ hiểu lựa chọn Ghi đè / Bổ sung / Chỉ Page thiếu khi quét lại 1 ngày. */
export function supportsWriteOption(version: string | undefined): boolean {
  const [a, b, c] = (version ?? '').split('.').map(Number);
  return [a, b, c].every(Number.isInteger) && (a > 1 || (a === 1 && (b > 2 || (b === 2 && c >= 1))));
}

/** Bot v1.1.0+ xác minh được cờ Nghi ngờ (quét lại + ghi đè). */
export function supportsVerifyScan(version: string | undefined): boolean {
  const [a, b] = (version ?? '').split('.').map(Number);
  return [a, b].every(Number.isInteger) && (a > 1 || (a === 1 && b >= 1));
}

/**
 * Tạo yêu cầu "Quét" từ web. `targets` (v1.1.9 nhiều máy): các máy nhận yêu cầu - mỗi máy 1 yêu cầu riêng (mỗi máy quét phần
 * Page của mình); không truyền / rỗng -> 1 yêu cầu chung, máy nào rảnh trước nhận (1 máy như trước). Trả các yêu cầu đã tạo.
 */
export function queueScan(
  state: BotState,
  input: {
    mode: BotScanMode;
    date?: string;
    fanpageId?: number;
    pageName?: string;
    verify?: boolean;
    write?: 'replace' | 'merge' | 'missing';
    requestedBy: BotUserRef | null;
    targets?: string[];
  },
  now: Date,
): BotScanRequest[] {
  expireRequest(state, now);
  const targets = [...new Set(input.targets ?? [])];
  const versions = targets.length ? targets.map((k) => hbOf(state, k)?.version) : [state.heartbeat?.version];
  const all = (ok: (v: string | undefined) => boolean) => versions.every(ok);
  // Bot cũ không hiểu "quét 1 Page" (sẽ hiểu nhầm thành quét tất cả) -> không giao việc.
  if (input.mode === 'page' && !all(supportsPageScan))
    throw new BotRequestConflictError('Cần bot v1.0.9 trở lên để quét riêng 1 Page. Cập nhật bot rồi thử lại.');
  // Bot cũ (< 1.1.0) bỏ qua `verify` -> chỉ quét thường, cờ không được giải quyết: báo rõ thay vì làm im lặng.
  if (input.mode === 'page' && input.verify && !all(supportsVerifyScan))
    throw new BotRequestConflictError('Cần bot v1.1.0 trở lên để xác minh cờ Nghi ngờ và quét đè số liệu. Cập nhật bot rồi thử lại.');
  // Bot cũ bỏ qua `write` -> sẽ GHI ĐÈ thay vì bổ sung / chỉ quét Page thiếu: báo rõ.
  const write = input.mode === 'date' && input.write && input.write !== 'replace' ? input.write : undefined;
  if (write && !all(supportsWriteOption))
    throw new BotRequestConflictError('Cần bot v1.2.1 trở lên để Bổ sung / chỉ quét Page còn thiếu. Cập nhật bot (hoặc chọn Ghi đè) rồi thử lại.');
  if (input.mode === 'weekly' && !all(supportsWeeklyScan))
    throw new BotRequestConflictError('Cần bot v1.1.4 trở lên để chạy Tổng kết tuần. Cập nhật bot rồi thử lại.');
  if (state.requests.length)
    throw new BotRequestConflictError(
      'Đã có 1 yêu cầu quét đang chờ bot nhận. Huỷ yêu cầu đó trước nếu muốn đổi.',
    );
  const base = (): BotScanRequest => ({
    id: newId(),
    mode: input.mode,
    ...((input.mode === 'date' || input.mode === 'backfill' || input.mode === 'weekly') && input.date ? { date: input.date } : {}),
    // Tổng kết tuần: gửi sẵn các ngày T2-T7 cần quét (bot không phải tự tính lại).
    ...(input.mode === 'weekly' ? { dates: weekDates(input.date ?? kpiDateOf(now)).filter((d) => d < kpiDateOf(now)) } : {}),
    ...(input.mode === 'page' ? { fanpageId: input.fanpageId, pageName: input.pageName, ...(input.verify ? { verify: true } : {}) } : {}),
    ...(write ? { write } : {}),
    requestedAt: now.toISOString(),
    requestedBy: input.requestedBy,
  });
  const list = targets.length ? targets.map((agentId) => ({ ...base(), agentId })) : [base()];
  state.requests = list;
  return list;
}

export function cancelScan(state: BotState): boolean {
  const had = (state.requests ?? []).length > 0;
  state.requests = [];
  return had;
}

const onlineOf = (hb: BotHeartbeat | null, now: Date) => {
  if (!hb || hb.status === 'stopped') return false;
  const ageMs = now.getTime() - new Date(hb.at).getTime();
  return ageMs <= Math.max(MIN_ONLINE_MS, (hb.pollSeconds ?? 60) * 2500);
};
const statusOf = (hb: BotHeartbeat | null, now: Date) =>
  hb?.status === 'stopped' ? 'stopped' : !onlineOf(hb, now) ? 'offline' : (hb?.status ?? 'idle');

/**
 * Dữ liệu cho web: Online khi heartbeat gần nhất còn trong ~2.5 chu kỳ poll (tối thiểu 3 phút).
 * Nhiều máy (v1.1.9): Online khi có ÍT NHẤT 1 máy online; "đang quét" khi có máy đang quét; `agents` = từng máy.
 */
export function viewBotState(state: BotState, now: Date) {
  const list = sortAgents(Object.entries(state.agents ?? {}).map(([id, hb]) => ({ id, name: hb.name ?? null, hb })));
  const agents = list.map(({ id, name, hb }) => ({
    id,
    name,
    host: hb.host ?? null,
    version: hb.version ?? null,
    online: onlineOf(hb, now),
    status: statusOf(hb, now),
    active: isAgentActive(hb, now),
    heartbeat: hb,
  }));
  const onlineAgents = agents.filter((a) => a.online);
  const online = onlineAgents.length > 0 || (!agents.length && onlineOf(state.heartbeat, now));
  // Heartbeat hiển thị chính: máy đang quét (nếu có), không thì máy liên lạc gần nhất.
  const hb = onlineAgents.find((a) => a.status === 'running')?.heartbeat ?? state.heartbeat;
  const allStopped = !online && agents.length > 0 && agents.every((a) => a.status === 'stopped');
  const stopped = agents.length ? allStopped : state.heartbeat?.status === 'stopped';
  const status = stopped ? 'stopped' : !online ? 'offline' : onlineAgents.some((a) => a.status === 'running') ? 'running' : (hb?.status === 'stopped' ? 'idle' : (hb?.status ?? 'idle'));
  const runs = state.runs.map((r) => {
    const why = runStopReason(r, hbOf(state, agentKey(r)), now);
    return why ? { ...r, status: 'failed' as const, message: r.message ?? why } : r;
  });
  const requests = (state.requests ?? []).filter((r) => now.getTime() - new Date(r.requestedAt).getTime() <= BOT_REQUEST_EXPIRE_MS);
  return {
    online,
    status,
    heartbeat: hb,
    request: requests[0] ?? null,
    requests,
    runs,
    agents,
    serverTime: now.toISOString(),
  };
}
