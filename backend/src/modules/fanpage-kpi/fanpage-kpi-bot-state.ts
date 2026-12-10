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
}

/** Bộ nhớ chống báo trùng của "Báo sự cố bot" (xem fanpage-kpi-bot-watch.ts). */
export interface BotAlertMemory {
  /** `at` của heartbeat cuối cùng khi đã báo "bot offline" (bot online lại -> báo đã hoạt động lại rồi xoá). */
  offlineHbAt?: string;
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
  heartbeat: BotHeartbeat | null;
  request: BotScanRequest | null;
  runs: BotRun[];
  alerts?: BotAlertMemory;
}

export const emptyBotState = (): BotState => ({
  heartbeat: null,
  request: null,
  runs: [],
});

export function parseBotState(raw: string | null | undefined): BotState {
  if (!raw) return emptyBotState();
  try {
    const v = JSON.parse(raw) as Partial<BotState>;
    return {
      heartbeat: v.heartbeat ?? null,
      request: v.request ?? null,
      runs: Array.isArray(v.runs) ? v.runs.slice(0, BOT_RUNS_KEEP) : [],
      ...(v.alerts && typeof v.alerts === 'object' ? { alerts: v.alerts } : {}),
    };
  } catch {
    return emptyBotState();
  }
}

const newId = () => randomUUID().slice(0, 8);

function pushRun(state: BotState, run: BotRun): void {
  state.runs = [run, ...state.runs.filter((r) => r.id !== run.id)].slice(
    0,
    BOT_RUNS_KEEP,
  );
}

/** Bỏ yêu cầu quá hạn (không bot nào nhận sau 24h). */
function expireRequest(state: BotState, now: Date): void {
  if (
    state.request &&
    now.getTime() - new Date(state.request.requestedAt).getTime() >
      BOT_REQUEST_EXPIRE_MS
  ) {
    state.request = null;
  }
}

/**
 * Bot báo "còn sống". Nếu bot đang RẢNH và có yêu cầu chờ -> giao việc (chuyển yêu cầu thành 1 lượt chạy "running").
 */
export function applyHeartbeat(
  state: BotState,
  hb: Omit<BotHeartbeat, 'at'>,
  now: Date,
  claim = true,
): { state: BotState; job: BotScanRequest | null; stopped: BotRun[] } {
  expireRequest(state, now);
  state.heartbeat = { ...hb, at: now.toISOString() };
  const stopped = reconcileRuns(state, hb, now);
  let job: BotScanRequest | null = null;
  if (claim && hb.status === 'idle' && state.request) {
    job = state.request;
    state.request = null;
    pushRun(state, {
      id: job.id,
      source: 'web',
      mode: job.mode,
      ...(job.date ? { date: job.date } : {}),
      requestedBy: job.requestedBy,
      startedAt: now.toISOString(),
      status: 'running',
    });
    state.heartbeat.status = 'running';
  }
  return { state, job, stopped };
}

/**
 * Bot v1.0.7+ báo lượt đang chạy (`activeRunId`): lượt "running" khác (tạo quá 2 phút) mà bot không còn chạy -> lỗi ngay.
 * Bot cũ (không `runTracking`) hoặc đang có lượt ở tiến trình khác trên máy -> không kết luận. Trả các lượt vừa đổi.
 */
export function reconcileRuns(state: BotState, hb: Partial<BotHeartbeat>, now: Date): BotRun[] {
  if (!hb.runTracking || hb.lockedElsewhere) return [];
  const changed: BotRun[] = [];
  for (const r of state.runs) {
    if (r.status !== 'running' || r.id === hb.activeRunId) continue;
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
    const why = runStopReason(r, state.heartbeat, now);
    if (!why) continue;
    Object.assign(r, { status: 'failed' as const, finishedAt: now.toISOString(), message: r.message ?? why });
    changed.push(r);
  }
  return changed;
}

/** Bot tự chạy (lịch 9:00 / chạy tay trên máy) -> ghi 1 lượt "running" để web thấy. */
export function startRun(
  state: BotState,
  input: { source: BotRunSource; mode: BotRunMode; date?: string },
  now: Date,
): string {
  const id = newId();
  pushRun(state, {
    id,
    source: input.source,
    mode: input.mode,
    ...(input.date ? { date: input.date } : {}),
    startedAt: now.toISOString(),
    status: 'running',
  });
  if (state.heartbeat) state.heartbeat.status = 'running';
  return id;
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
  if (state.heartbeat) state.heartbeat.status = 'idle';
  return true;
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

/** Bot v1.1.0+ xác minh được cờ Nghi ngờ (quét lại + ghi đè). */
export function supportsVerifyScan(version: string | undefined): boolean {
  const [a, b] = (version ?? '').split('.').map(Number);
  return [a, b].every(Number.isInteger) && (a > 1 || (a === 1 && b >= 1));
}

export function queueScan(
  state: BotState,
  input: { mode: BotScanMode; date?: string; fanpageId?: number; pageName?: string; verify?: boolean; requestedBy: BotUserRef | null },
  now: Date,
): BotScanRequest {
  expireRequest(state, now);
  // Bot cũ không hiểu "quét 1 Page" (sẽ hiểu nhầm thành quét tất cả) -> không giao việc.
  if (input.mode === 'page' && !supportsPageScan(state.heartbeat?.version))
    throw new BotRequestConflictError('Cần bot v1.0.9 trở lên để quét riêng 1 Page. Cập nhật bot rồi thử lại.');
  // Bot cũ (< 1.1.0) bỏ qua `verify` -> chỉ quét thường, cờ không được giải quyết: báo rõ thay vì làm im lặng.
  if (input.mode === 'page' && input.verify && !supportsVerifyScan(state.heartbeat?.version))
    throw new BotRequestConflictError('Cần bot v1.1.0 trở lên để xác minh cờ Nghi ngờ và quét đè số liệu. Cập nhật bot rồi thử lại.');
  if (input.mode === 'weekly' && !supportsWeeklyScan(state.heartbeat?.version))
    throw new BotRequestConflictError('Cần bot v1.1.4 trở lên để chạy Tổng kết tuần. Cập nhật bot rồi thử lại.');
  if (state.request)
    throw new BotRequestConflictError(
      'Đã có 1 yêu cầu quét đang chờ bot nhận. Huỷ yêu cầu đó trước nếu muốn đổi.',
    );
  const req: BotScanRequest = {
    id: newId(),
    mode: input.mode,
    ...((input.mode === 'date' || input.mode === 'backfill' || input.mode === 'weekly') && input.date ? { date: input.date } : {}),
    // Tổng kết tuần: gửi sẵn các ngày T2-T7 cần quét (bot không phải tự tính lại).
    ...(input.mode === 'weekly' ? { dates: weekDates(input.date ?? kpiDateOf(now)).filter((d) => d < kpiDateOf(now)) } : {}),
    ...(input.mode === 'page' ? { fanpageId: input.fanpageId, pageName: input.pageName, ...(input.verify ? { verify: true } : {}) } : {}),
    requestedAt: now.toISOString(),
    requestedBy: input.requestedBy,
  };
  state.request = req;
  return req;
}

export function cancelScan(state: BotState): boolean {
  const had = !!state.request;
  state.request = null;
  return had;
}

/** Dữ liệu cho web: Online khi heartbeat gần nhất còn trong ~2.5 chu kỳ poll (tối thiểu 3 phút). */
export function viewBotState(state: BotState, now: Date) {
  const hb = state.heartbeat;
  const ageMs = hb ? now.getTime() - new Date(hb.at).getTime() : null;
  const onlineWindow = Math.max(
    MIN_ONLINE_MS,
    (hb?.pollSeconds ?? 60) * 2500,
  );
  const stopped = hb?.status === 'stopped';
  const online = !stopped && ageMs != null && ageMs <= onlineWindow;
  const runs = state.runs.map((r) => {
    const why = runStopReason(r, hb, now);
    return why ? { ...r, status: 'failed' as const, message: r.message ?? why } : r;
  });
  const request =
    state.request &&
    now.getTime() - new Date(state.request.requestedAt).getTime() <=
      BOT_REQUEST_EXPIRE_MS
      ? state.request
      : null;
  return {
    online,
    status: stopped ? 'stopped' : !online ? 'offline' : (hb?.status ?? 'idle'),
    heartbeat: hb,
    request,
    runs,
    serverTime: now.toISOString(),
  };
}
