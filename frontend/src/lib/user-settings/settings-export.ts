import type { ThemeMode, UpdateUserPreferencesPayload } from '@/lib/api/user-preferences.api';
import { isHexColor } from './colors';
import { DENSITY_OPTIONS, FONT_SIZE_OPTIONS, type Density } from './display';
import { FONT_OPTIONS, parseUploadedFontKey } from './fonts';
import { normalizeSidebarConfig, type SidebarConfig } from './sidebar';
import { SIDEBAR_THEME_OPTIONS, type SidebarThemeKind } from './sidebar-theme';
import { THEME_MODE_SETTINGS } from './theme-mode';

/**
 * Xuất / nhập cài đặt giao diện (PLAN_USER_SETTINGS_V2 GĐ F - #11). Logic THUẦN (không gọi API, không đụng DOM):
 * - Xuất: file JSON `{ app, type, v, exportedAt, data }` hoặc "mã" base64 (UTF-8 an toàn) để dán qua Zalo/Slack.
 * - Nhập: `parseSettingsExport` kiểm `app`/`type`/`v`/kiểu từng trường; trường sai -> bỏ qua kèm cảnh báo (không làm hỏng
 *   cả file). Không thêm API: áp bằng `PUT /me/preferences` (BE vẫn validate lại mọi trường).
 * Font tự upload (`custom:<id>`) thuộc tài khoản nên không mang theo được -> ghi 'default' + `customFontName` để báo.
 */
export const EXPORT_APP = 'azworkbase';
export const EXPORT_TYPE = 'ui-settings';
export const EXPORT_VERSION = 2;

export interface SettingsData {
  themeMode: ThemeMode;
  primaryColor: string | null;
  fontFamily: string;
  fontSize: number | null;
  density: Density;
  sidebarTheme: SidebarThemeKind;
  sidebarConfig: SidebarConfig | null;
}

export interface SettingsExportFile {
  app: typeof EXPORT_APP;
  type: typeof EXPORT_TYPE;
  v: number;
  exportedAt: string;
  data: SettingsData;
  /** Tên font tự upload đang dùng lúc xuất (không mang theo được). */
  customFontName?: string;
}

export function buildSettingsExport(
  s: SettingsData,
  opts: { customFonts?: { id: number; name: string }[]; now?: Date } = {},
): SettingsExportFile {
  const ref = parseUploadedFontKey(s.fontFamily);
  const isCustom = ref?.kind === 'custom';
  const out: SettingsExportFile = {
    app: EXPORT_APP,
    type: EXPORT_TYPE,
    v: EXPORT_VERSION,
    exportedAt: (opts.now ?? new Date()).toISOString(),
    data: {
      themeMode: s.themeMode,
      primaryColor: s.primaryColor,
      fontFamily: isCustom ? 'default' : s.fontFamily,
      fontSize: s.fontSize,
      density: s.density,
      sidebarTheme: s.sidebarTheme,
      sidebarConfig: s.sidebarConfig,
    },
  };
  if (isCustom) out.customFontName = opts.customFonts?.find((f) => f.id === ref!.id)?.name ?? 'Font tự upload';
  return out;
}

/** Base64 an toàn cho tiếng Việt (UTF-8) - không dùng thẳng btoa(chuỗi Unicode). */
export function encodeSettingsCode(file: SettingsExportFile): string {
  const bytes = new TextEncoder().encode(JSON.stringify(file));
  let bin = '';
  bytes.forEach((b) => (bin += String.fromCharCode(b)));
  return btoa(bin);
}

function decodeBase64Utf8(code: string): string {
  const bin = atob(code.replace(/\s+/g, ''));
  return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
}

/** Tên file: azworkbase-giao-dien-<ten-khong-dau>-<yyyyMMdd>.json */
export function exportFileName(userName: string | null | undefined, now = new Date()): string {
  const slug =
    (userName ?? '')
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/đ/g, 'd')
      .replace(/Đ/g, 'D')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40) || 'tai-khoan';
  const p = (n: number) => String(n).padStart(2, '0');
  return `azworkbase-giao-dien-${slug}-${now.getFullYear()}${p(now.getMonth() + 1)}${p(now.getDate())}.json`;
}

export type ParseResult =
  | { ok: true; data: Partial<SettingsData>; warnings: string[]; customFontName?: string; exportedAt?: string }
  | { ok: false; error: string };

const FONT_KEYS = new Set(FONT_OPTIONS.map((f) => f.key));

/**
 * Đọc nội dung file JSON HOẶC mã base64. Sai `app`/`type`, `v` cao hơn bản hiện tại, JSON hỏng -> lỗi (không áp gì).
 * Trường lẻ sai kiểu -> bỏ trường đó + cảnh báo.
 */
export function parseSettingsExport(input: string): ParseResult {
  const text = (input ?? '').trim();
  if (!text) return { ok: false, error: 'Chưa có nội dung để nhập' };
  let raw: unknown;
  try {
    raw = JSON.parse(text.startsWith('{') ? text : decodeBase64Utf8(text));
  } catch {
    return { ok: false, error: 'File/mã không đọc được - hãy dùng đúng file hoặc mã "Xuất cài đặt" của AZWorkbase' };
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, error: 'Nội dung không đúng định dạng cài đặt' };
  const r = raw as Record<string, unknown>;
  if (r.app !== EXPORT_APP || r.type !== EXPORT_TYPE) return { ok: false, error: 'Đây không phải file cài đặt giao diện của AZWorkbase' };
  if (typeof r.v !== 'number' || !Number.isInteger(r.v) || r.v < 1) return { ok: false, error: 'File cài đặt thiếu phiên bản (v)' };
  if (r.v > EXPORT_VERSION) return { ok: false, error: `File được xuất từ bản mới hơn (v${r.v}) - hãy cập nhật trang rồi thử lại` };
  const d = r.data;
  if (!d || typeof d !== 'object' || Array.isArray(d)) return { ok: false, error: 'File cài đặt không có phần dữ liệu (data)' };
  const src = d as Record<string, unknown>;
  const data: Partial<SettingsData> = {};
  const warnings: string[] = [];
  const bad = (label: string) => warnings.push(`Bỏ qua "${label}" vì giá trị không hợp lệ`);

  if ('themeMode' in src) {
    if ((THEME_MODE_SETTINGS as readonly unknown[]).includes(src.themeMode)) data.themeMode = src.themeMode as ThemeMode;
    else bad('Chế độ hiển thị');
  }
  if ('primaryColor' in src) {
    if (src.primaryColor === null || isHexColor(src.primaryColor)) data.primaryColor = (src.primaryColor as string | null)?.toLowerCase() ?? null;
    else bad('Màu chủ đạo');
  }
  if ('fontFamily' in src) {
    const f = src.fontFamily;
    const ref = typeof f === 'string' ? parseUploadedFontKey(f) : null;
    if (typeof f === 'string' && FONT_KEYS.has(f)) data.fontFamily = f;
    else if (ref?.kind === 'shared') data.fontFamily = f as string; // kiểm còn tồn tại ở bước áp dụng
    else if (ref?.kind === 'custom') data.fontFamily = 'default';
    else bad('Font chữ');
  }
  if ('fontSize' in src) {
    if (src.fontSize === null || FONT_SIZE_OPTIONS.some((o) => o.value === src.fontSize)) data.fontSize = src.fontSize as number | null;
    else bad('Cỡ chữ');
  }
  if ('density' in src) {
    if (DENSITY_OPTIONS.some((o) => o.value === src.density)) data.density = src.density as Density;
    else bad('Mật độ');
  }
  if ('sidebarTheme' in src) {
    if (SIDEBAR_THEME_OPTIONS.some((o) => o.value === src.sidebarTheme)) data.sidebarTheme = src.sidebarTheme as SidebarThemeKind;
    else bad('Kiểu Sidebar');
  }
  if ('sidebarConfig' in src) {
    const c = src.sidebarConfig;
    if (c === null) data.sidebarConfig = null;
    else if (typeof c === 'object' && !Array.isArray(c)) data.sidebarConfig = { v: 2, ...normalizeSidebarConfig(c as Partial<SidebarConfig>) };
    else bad('Sidebar');
  }
  if (!Object.keys(data).length) return { ok: false, error: 'File cài đặt không có mục nào dùng được' };
  return {
    ok: true,
    data,
    warnings,
    customFontName: typeof r.customFontName === 'string' ? r.customFontName.slice(0, 100) : undefined,
    exportedAt: typeof r.exportedAt === 'string' ? r.exportedAt : undefined,
  };
}

// ---------------------------------------------------------------- chọn phần + xem trước thay đổi

export type SettingsSection = 'appearance' | 'display' | 'font' | 'sidebar';

export const SECTION_FIELDS: Record<SettingsSection, (keyof SettingsData)[]> = {
  appearance: ['themeMode', 'primaryColor'],
  display: ['fontSize', 'density'],
  font: ['fontFamily'],
  sidebar: ['sidebarTheme', 'sidebarConfig'],
};

export const SECTION_LABELS: Record<SettingsSection, string> = {
  appearance: 'Giao diện & màu',
  display: 'Chữ & mật độ',
  font: 'Font chữ',
  sidebar: 'Sidebar',
};

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** So sánh cài đặt sau khi chuẩn hoá (cấu hình Sidebar v1/v2 tương đương coi như giống nhau). */
function fieldEqual(k: keyof SettingsData, a: unknown, b: unknown): boolean {
  if (k === 'sidebarConfig') {
    if (a == null || b == null) return a == null && b == null;
    return same(normalizeSidebarConfig(a as SidebarConfig), normalizeSidebarConfig(b as SidebarConfig));
  }
  return same(a, b);
}

/** Các phần có trong file VÀ khác cài đặt hiện tại. */
export function changedSections(current: SettingsData, incoming: Partial<SettingsData>): SettingsSection[] {
  return (Object.keys(SECTION_FIELDS) as SettingsSection[]).filter((sec) =>
    SECTION_FIELDS[sec].some((k) => k in incoming && !fieldEqual(k, current[k], incoming[k])),
  );
}

/** Payload `PUT /me/preferences` chỉ gồm các phần được chọn. */
export function buildImportPayload(incoming: Partial<SettingsData>, sections: SettingsSection[]): UpdateUserPreferencesPayload {
  const out: Record<string, unknown> = {};
  for (const sec of sections) for (const k of SECTION_FIELDS[sec]) if (k in incoming) out[k] = incoming[k];
  return out as UpdateUserPreferencesPayload;
}

/**
 * Số mục Sidebar (ghim / ẩn / thứ tự / nhóm) trong file mà tài khoản này KHÔNG có quyền xem -> báo "N mục không áp dụng".
 * Vẫn lưu nguyên cấu hình (resolveSidebar luôn lọc theo quyền nên các mục này không bao giờ hiện).
 */
export function countUnavailableSidebarKeys(config: SidebarConfig | null | undefined, visibleKeys: Iterable<string>): number {
  if (!config) return 0;
  const c = normalizeSidebarConfig(config);
  const visible = new Set(visibleKeys);
  const all = new Set([...c.order, ...c.favorites, ...c.hidden, ...(c.groups ?? []).flatMap((g) => g.keys)]);
  return [...all].filter((k) => !visible.has(k)).length;
}
