/**
 * Giờ yên lặng (PLAN_PUSH_NOTIFICATIONS mục 7) - thuần, test được, KHÔNG phụ thuộc múi giờ máy chủ.
 *   - `quietStart`/`quietEnd` "HH:mm" theo `timezone` của người dùng; end ≤ start = qua nửa đêm (22:00-07:00).
 *   - `quietDays` = các thứ BẮT ĐẦU khoảng yên lặng (0 = CN … 6 = T7, như Date.getDay). Rỗng/null = mọi ngày.
 *     Vd chọn T2-T6 với 22:00-07:00: tối T6 22:00 -> sáng T7 07:00 vẫn yên lặng; tối T7 thì không.
 */
export interface QuietConfig {
  quietEnabled: boolean;
  quietStart: string;
  quietEnd: string;
  quietDays: number[] | null;
  timezone: string;
}

export interface QuietWindow {
  start: number;
  end: number;
}

const DAY = 24 * 3600 * 1000;
export const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

export function isValidTimezone(tz: unknown): tz is string {
  if (typeof tz !== 'string' || !tz || tz.length > 40) return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

const fmtCache = new Map<string, Intl.DateTimeFormat>();
function fmt(tz: string): Intl.DateTimeFormat {
  let f = fmtCache.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      hourCycle: 'h23',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
      second: 'numeric',
    });
    fmtCache.set(tz, f);
  }
  return f;
}

/** Ngày-giờ địa phương của 1 thời điểm theo múi giờ. */
export function localParts(
  ms: number,
  tz: string,
): { y: number; m: number; d: number; hh: number; mm: number; ss: number } {
  const p: Record<string, number> = {};
  for (const part of fmt(tz).formatToParts(new Date(ms)))
    if (part.type !== 'literal') p[part.type] = Number(part.value);
  return {
    y: p.year,
    m: p.month,
    d: p.day,
    hh: p.hour % 24,
    mm: p.minute,
    ss: p.second,
  };
}

/** Lệch giờ (ms) của múi giờ tại thời điểm `ms`. */
function offsetAt(ms: number, tz: string): number {
  const l = localParts(ms, tz);
  return (
    Date.UTC(l.y, l.m - 1, l.d, l.hh, l.mm, l.ss) - Math.floor(ms / 1000) * 1000
  );
}

/** Giờ địa phương (y-m-d hh:mm ở `tz`) -> thời điểm UTC (ms). Tính 2 lần để đúng cả quanh lúc đổi giờ mùa hè. */
export function zonedToUtc(
  y: number,
  m: number,
  d: number,
  hh: number,
  mm: number,
  tz: string,
): number {
  const guess = Date.UTC(y, m - 1, d, hh, mm);
  const first = guess - offsetAt(guess, tz);
  return guess - offsetAt(first, tz);
}

const toMin = (hhmm: string) =>
  Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

/** Các khoảng yên lặng bắt đầu trong 3 ngày quanh `nowMs` (hôm kia, hôm qua, hôm nay, ngày mai). */
export function quietWindowsAround(
  cfg: QuietConfig,
  nowMs: number,
): QuietWindow[] {
  if (
    !cfg.quietEnabled ||
    !HHMM.test(cfg.quietStart) ||
    !HHMM.test(cfg.quietEnd) ||
    cfg.quietStart === cfg.quietEnd
  )
    return [];
  const tz = isValidTimezone(cfg.timezone) ? cfg.timezone : 'Asia/Ho_Chi_Minh';
  const days = cfg.quietDays?.length ? new Set(cfg.quietDays) : null;
  const today = localParts(nowMs, tz);
  const s = toMin(cfg.quietStart);
  const e = toMin(cfg.quietEnd);
  const out: QuietWindow[] = [];
  for (let k = -2; k <= 1; k++) {
    const base = new Date(Date.UTC(today.y, today.m - 1, today.d + k));
    if (days && !days.has(base.getUTCDay())) continue;
    const [y, m, d] = [
      base.getUTCFullYear(),
      base.getUTCMonth() + 1,
      base.getUTCDate(),
    ];
    const start = zonedToUtc(y, m, d, Math.floor(s / 60), s % 60, tz);
    const endBase = new Date(Date.UTC(y, m - 1, d + (e <= s ? 1 : 0)));
    const end = zonedToUtc(
      endBase.getUTCFullYear(),
      endBase.getUTCMonth() + 1,
      endBase.getUTCDate(),
      Math.floor(e / 60),
      e % 60,
      tz,
    );
    out.push({ start, end });
  }
  return out;
}

/** Khoảng yên lặng ĐANG diễn ra (null = không). */
export function activeQuietWindow(
  cfg: QuietConfig,
  nowMs: number,
): QuietWindow | null {
  return (
    quietWindowsAround(cfg, nowMs).find(
      (w) => w.start <= nowMs && nowMs < w.end,
    ) ?? null
  );
}

/** Khoảng yên lặng GẦN NHẤT đã kết thúc (end ≤ now) - để gửi bù. */
export function lastEndedQuietWindow(
  cfg: QuietConfig,
  nowMs: number,
): QuietWindow | null {
  let best: QuietWindow | null = null;
  for (const w of quietWindowsAround(cfg, nowMs))
    if (w.end <= nowMs && (!best || w.end > best.end)) best = w;
  return best;
}

/** Chỉ gửi bù khoảng yên lặng kết thúc trong 12 giờ gần đây (tránh gửi bù chuyện cũ khi vừa bật lại). */
export const CATCHUP_MAX_AGE_MS = 12 * 3600 * 1000;

export function catchupDueWindow(
  cfg: QuietConfig & { lastCatchupAt: Date | null },
  nowMs: number,
): QuietWindow | null {
  const w = lastEndedQuietWindow(cfg, nowMs);
  if (!w || nowMs - w.end > CATCHUP_MAX_AGE_MS) return null;
  if (cfg.lastCatchupAt && cfg.lastCatchupAt.getTime() >= w.end) return null;
  return w;
}

export { DAY as ONE_DAY_MS };
