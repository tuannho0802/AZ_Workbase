/**
 * LỊCH SỬ lượt bot quét (bảng `fanpage_kpi_bot_runs`): phân trang, số ngày giữ, cron dọn log.
 * Hàm THUẦN (không DB) để test dễ; service lo đọc/ghi.
 *
 * Cài đặt lưu ở `settings` key `fanpage_kpi.run_log` (JSON, không cần migration):
 *  - cleanupEnabled: cron tự xoá log cũ (MẶC ĐỊNH TẮT).
 *  - keepDays: giữ lịch sử bao nhiêu ngày gần nhất (MẶC ĐỊNH 30 = 1 tháng). Dùng cho cron và nút "Xoá log cũ".
 */
import type {
  BotRun,
  BotRunSource,
  BotRunMode,
} from './fanpage-kpi-bot-state';
import { BOT_RUN_STALE_MS } from './fanpage-kpi-bot-state';
import type { FanpageKpiBotRun } from '../../database/entities/fanpage-kpi-bot-run.entity';

export const RUN_LOG_SETTINGS_KEY = 'fanpage_kpi.run_log';
export const RUN_LOG_PAGE_SIZE = 20;
export const RUN_LOG_MAX_PAGE_SIZE = 100;
export const RUN_LOG_KEEP_DAYS_DEFAULT = 30;
export const RUN_LOG_KEEP_DAYS_MIN = 1;
export const RUN_LOG_KEEP_DAYS_MAX = 365;
const DAY_MS = 86_400_000;

export interface RunLogSettings {
  cleanupEnabled: boolean;
  keepDays: number;
}

export const DEFAULT_RUN_LOG_SETTINGS: RunLogSettings = {
  cleanupEnabled: false,
  keepDays: RUN_LOG_KEEP_DAYS_DEFAULT,
};

const validDays = (n: unknown): n is number =>
  Number.isInteger(n) &&
  (n as number) >= RUN_LOG_KEEP_DAYS_MIN &&
  (n as number) <= RUN_LOG_KEEP_DAYS_MAX;

/** Đọc JSON trong settings an toàn: hỏng/thiếu/ngoài khoảng -> mặc định (không để cấu hình xấu làm xoá quá tay). */
export function parseRunLogSettings(
  raw: string | null | undefined,
): RunLogSettings {
  if (!raw) return { ...DEFAULT_RUN_LOG_SETTINGS };
  try {
    const v = JSON.parse(raw) as Partial<RunLogSettings>;
    return {
      cleanupEnabled: v.cleanupEnabled === true,
      keepDays: validDays(v.keepDays) ? v.keepDays : RUN_LOG_KEEP_DAYS_DEFAULT,
    };
  } catch {
    return { ...DEFAULT_RUN_LOG_SETTINGS };
  }
}

/** Mốc "cũ hơn N ngày" (lượt bắt đầu trước mốc này bị xoá). */
export const cutoffOf = (days: number, now = new Date()): Date =>
  new Date(now.getTime() - days * DAY_MS);

/** Trang + kích thước trang hợp lệ. */
export function normalizePaging(page?: number, limit?: number) {
  const l = Math.min(
    RUN_LOG_MAX_PAGE_SIZE,
    Math.max(
      1,
      Number.isInteger(limit) ? (limit as number) : RUN_LOG_PAGE_SIZE,
    ),
  );
  const p = Math.max(1, Number.isInteger(page) ? (page as number) : 1);
  return { page: p, limit: l, skip: (p - 1) * l };
}

const parseList = (raw: string | null): string[] | undefined => {
  if (!raw) return undefined;
  try {
    const v = JSON.parse(raw) as unknown;
    return Array.isArray(v) ? v.map(String) : undefined;
  } catch {
    return undefined;
  }
};

/** Lượt chạy (dạng trong bot_state) -> dòng bảng. */
export function runToRow(run: BotRun): Partial<FanpageKpiBotRun> {
  return {
    id: run.id,
    source: run.source,
    mode: run.mode,
    reportDate: run.date ?? null,
    status: run.status,
    requestedById: run.requestedBy?.id ?? null,
    requestedByName: run.requestedBy?.name?.slice(0, 100) ?? null,
    startedAt: new Date(run.startedAt),
    finishedAt: run.finishedAt ? new Date(run.finishedAt) : null,
    dates: run.dates ? JSON.stringify(run.dates) : null,
    pagesOk: run.pagesOk ?? null,
    pagesFailed: run.pagesFailed ? JSON.stringify(run.pagesFailed) : null,
    message: run.message ?? null,
    agentId: run.agentId ?? null,
  };
}

/** Dòng bảng -> lượt chạy cho web. Lượt "running" quá lâu không báo kết thúc (bot tắt giữa chừng) -> hiện là lỗi. */
export function rowToRun(row: FanpageKpiBotRun, now = new Date()): BotRun {
  const run: BotRun = {
    id: row.id,
    source: row.source as BotRunSource,
    mode: row.mode as BotRunMode,
    ...(row.reportDate ? { date: row.reportDate } : {}),
    requestedBy:
      row.requestedById != null
        ? { id: row.requestedById, name: row.requestedByName ?? '' }
        : null,
    startedAt: new Date(row.startedAt).toISOString(),
    ...(row.finishedAt
      ? { finishedAt: new Date(row.finishedAt).toISOString() }
      : {}),
    status: row.status as BotRun['status'],
    ...(parseList(row.dates) ? { dates: parseList(row.dates) } : {}),
    ...(row.pagesOk != null ? { pagesOk: row.pagesOk } : {}),
    ...(parseList(row.pagesFailed)
      ? { pagesFailed: parseList(row.pagesFailed) }
      : {}),
    ...(row.message ? { message: row.message } : {}),
    ...(row.agentId ? { agentId: row.agentId } : {}),
  };
  if (
    run.status === 'running' &&
    now.getTime() - new Date(run.startedAt).getTime() > BOT_RUN_STALE_MS
  ) {
    run.status = 'failed';
    run.message = run.message ?? 'Bot ngừng giữa chừng (không báo kết thúc).';
  }
  return run;
}
