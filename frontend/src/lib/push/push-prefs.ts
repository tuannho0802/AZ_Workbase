import type { PushModule, PushSettings, PushSettingsPatch } from '@/lib/api/push.api';

/**
 * Bật/tắt loại thông báo đẩy (PLAN_PUSH GĐ 3) - thuần, test được. Lưu "cái TẮT": khoá sự kiện, hoặc `module:<key>`
 * để tắt cả Module (giữ nguyên lựa chọn từng khoá bên trong để bật lại Module là như cũ).
 */
export const moduleToken = (m: PushModule['key']) => `module:${m}`;

export const isModuleOn = (disabled: readonly string[], m: PushModule['key']) => !disabled.includes(moduleToken(m));
export const isKeyOn = (disabled: readonly string[], key: string) => !disabled.includes(key);

export function moduleKeys(m: PushModule): string[] {
  return m.groups.flatMap((g) => g.keys.map((k) => k.key));
}

/** Số khoá đang bật / tổng của Module (Module tắt -> 0). */
export function moduleCount(disabled: readonly string[], m: PushModule): { on: number; total: number } {
  const keys = moduleKeys(m);
  return { on: isModuleOn(disabled, m.key) ? keys.filter((k) => isKeyOn(disabled, k)).length : 0, total: keys.length };
}

const toggle = (disabled: readonly string[], token: string, on: boolean) =>
  on ? disabled.filter((x) => x !== token) : disabled.includes(token) ? [...disabled] : [...disabled, token];

/** Bật Module mà mọi khoá bên trong đang tắt -> bật lại hết (tránh "bật mà không nhận gì"). */
export function setModule(disabled: readonly string[], m: PushModule, on: boolean): string[] {
  let next = toggle(disabled, moduleToken(m.key), on);
  if (on && moduleKeys(m).every((k) => !isKeyOn(next, k))) next = next.filter((k) => !moduleKeys(m).includes(k));
  return next;
}

export const setKey = (disabled: readonly string[], key: string, on: boolean) => toggle(disabled, key, on);

/** Bật/tắt cả 1 nhóm (vd cả Checklist). */
export function setGroup(disabled: readonly string[], keys: readonly string[], on: boolean): string[] {
  return keys.reduce<string[]>((acc, k) => setKey(acc, k, on), [...disabled]);
}

/** Các trường người dùng chỉnh trong bản nháp (lưu bằng nút Lưu). */
export const DRAFT_FIELDS = [
  'contentMode',
  'disabledKeys',
  'quietEnabled',
  'quietStart',
  'quietEnd',
  'quietDays',
  'quietAllowManual',
  'timezone',
  'catchupMode',
] as const satisfies readonly (keyof PushSettingsPatch)[];

const same = (a: unknown, b: unknown) => {
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && [...a].sort().join('|') === [...b].sort().join('|');
  return a === b;
};

/** Chỉ các trường thật sự khác bản đã lưu. */
export function diffSettings(saved: PushSettings, draft: PushSettingsPatch): PushSettingsPatch {
  const out: PushSettingsPatch = {};
  for (const f of DRAFT_FIELDS) {
    if (draft[f] !== undefined && !same(draft[f], saved[f])) (out as Record<string, unknown>)[f] = draft[f];
  }
  return out;
}

/** Thứ trong tuần: hiển thị T2 → CN, giá trị theo Date.getDay (0 = CN). */
export const QUIET_DAY_OPTIONS = [
  { value: 1, label: 'T2' },
  { value: 2, label: 'T3' },
  { value: 3, label: 'T4' },
  { value: 4, label: 'T5' },
  { value: 5, label: 'T6' },
  { value: 6, label: 'T7' },
  { value: 0, label: 'CN' },
];

const BASE_TIMEZONES = [
  ['Asia/Ho_Chi_Minh', 'Việt Nam (GMT+7)'],
  ['Asia/Bangkok', 'Bangkok (GMT+7)'],
  ['Asia/Singapore', 'Singapore (GMT+8)'],
  ['Asia/Shanghai', 'Trung Quốc (GMT+8)'],
  ['Asia/Tokyo', 'Tokyo (GMT+9)'],
  ['Asia/Seoul', 'Seoul (GMT+9)'],
  ['Australia/Sydney', 'Sydney'],
  ['Europe/London', 'London'],
  ['Europe/Paris', 'Paris / Berlin'],
  ['America/New_York', 'New York'],
  ['America/Los_Angeles', 'Los Angeles'],
] as const;

/** Danh sách múi giờ (+ múi giờ hiện tại / của máy nếu không có sẵn). */
export function timezoneOptions(current?: string, device?: string): { value: string; label: string }[] {
  const out: { value: string; label: string }[] = BASE_TIMEZONES.map(([value, label]) => ({ value, label }));
  for (const tz of [current, device]) if (tz && !out.some((o) => o.value === tz)) out.push({ value: tz, label: tz });
  return out;
}

/** "22:00 → 07:00 hôm sau, T2-T6" để hiển thị. */
export function describeQuiet(s: Pick<PushSettings, 'quietStart' | 'quietEnd' | 'quietDays'>): string {
  const overnight = s.quietEnd <= s.quietStart;
  const days = s.quietDays.length
    ? s.quietDays.length === 5 && [1, 2, 3, 4, 5].every((d) => s.quietDays.includes(d))
      ? 'T2 - T6'
      : QUIET_DAY_OPTIONS.filter((o) => s.quietDays.includes(o.value))
          .map((o) => o.label)
          .join(', ')
    : 'mọi ngày';
  return `${s.quietStart} → ${s.quietEnd}${overnight ? ' hôm sau' : ''}, ${days}`;
}

/** 2 múi giờ đang cùng giờ (vd `Asia/Saigon` ≡ `Asia/Ho_Chi_Minh`) -> không cần gợi ý đổi. Tên sai -> coi như khác. */
export function sameClock(a: string, b: string, nowMs = Date.now()): boolean {
  if (a === b) return true;
  try {
    const f = (tz: string) => new Intl.DateTimeFormat('en-GB', { timeZone: tz, dateStyle: 'short', timeStyle: 'short' }).format(nowMs);
    return f(a) === f(b);
  } catch {
    return false;
  }
}

/**
 * Mẫu xem trước nội dung trên màn hình khoá - KHỚP định dạng BE `push-payload.ts` (`buildPushPayload`):
 *   Chi tiết: "AZWorkbase · <Module>" + đúng câu thông báo; Tóm gọn: "AZWorkbase" + "<Module>: bạn có 1 thông báo mới".
 */
export function previewNotification(mode: PushSettings['contentMode']): { title: string; body: string } {
  if (mode === 'compact') return { title: 'AZWorkbase', body: 'Công việc: bạn có 1 thông báo mới' };
  return { title: 'AZWorkbase · Công việc', body: 'Nguyễn Văn An đã đổi trạng thái công việc "Báo cáo tuần" sang Đang làm.' };
}
