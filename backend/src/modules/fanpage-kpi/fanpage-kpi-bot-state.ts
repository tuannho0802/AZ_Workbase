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

export const BOT_STATE_KEY = 'fanpage_kpi.bot_state';
export const BOT_RUNS_KEEP = 30;
/** Lượt chạy "running" quá lâu không báo kết thúc (bot tắt giữa chừng) -> hiển thị là lỗi. */
export const BOT_RUN_STALE_MS = 3 * 60 * 60 * 1000;
/** Yêu cầu "Quét ngay" không có bot nào nhận sau 24 giờ -> tự huỷ. */
export const BOT_REQUEST_EXPIRE_MS = 24 * 60 * 60 * 1000;
const MIN_ONLINE_MS = 3 * 60 * 1000;

/** newpages = kéo số liệu các ngày gần nhất cho Page mới thêm / còn thiếu ngày (web bấm được, bot v1.0.5+). */
export type BotScanMode = 'catchup' | 'today' | 'date' | 'backfill' | 'newpages';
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
  schedule?: { enabled: boolean; morning?: string; evening?: string };
}

export interface BotState {
  heartbeat: BotHeartbeat | null;
  request: BotScanRequest | null;
  runs: BotRun[];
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
): { state: BotState; job: BotScanRequest | null } {
  expireRequest(state, now);
  state.heartbeat = { ...hb, at: now.toISOString() };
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
  return { state, job };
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
  Object.assign(run, result, { finishedAt: now.toISOString() });
  if (state.heartbeat) state.heartbeat.status = 'idle';
  return true;
}

export class BotRequestConflictError extends Error {}

export function queueScan(
  state: BotState,
  input: { mode: BotScanMode; date?: string; requestedBy: BotUserRef | null },
  now: Date,
): BotScanRequest {
  expireRequest(state, now);
  if (state.request)
    throw new BotRequestConflictError(
      'Đã có 1 yêu cầu quét đang chờ bot nhận. Huỷ yêu cầu đó trước nếu muốn đổi.',
    );
  const req: BotScanRequest = {
    id: newId(),
    mode: input.mode,
    ...((input.mode === 'date' || input.mode === 'backfill') && input.date ? { date: input.date } : {}),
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
  const runs = state.runs.map((r) =>
    r.status === 'running' &&
    now.getTime() - new Date(r.startedAt).getTime() > BOT_RUN_STALE_MS
      ? {
          ...r,
          status: 'failed' as const,
          message: r.message ?? 'Bot ngừng giữa chừng (không báo kết thúc).',
        }
      : r,
  );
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
