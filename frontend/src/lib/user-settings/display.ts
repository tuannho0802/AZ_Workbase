import { theme as antdTheme, type ThemeConfig } from 'antd';

/**
 * Cỡ chữ + mật độ hiển thị (PLAN_USER_SETTINGS_V2 - GĐ C, #4). Khớp BE `FONT_SIZES` / `DENSITIES`
 * (backend/src/modules/user-preferences/user-preferences.constants.ts).
 */
export type Density = 'comfortable' | 'compact';

export const DEFAULT_FONT_SIZE = 14;

export const FONT_SIZE_OPTIONS: { value: number; label: string }[] = [
  { value: 13, label: 'Nhỏ' },
  { value: 14, label: 'Vừa (mặc định)' },
  { value: 15, label: 'Lớn' },
  { value: 16, label: 'Rất lớn' },
  { value: 18, label: 'Cực lớn' },
];

export const DENSITY_OPTIONS: { value: Density; label: string; note: string }[] = [
  { value: 'comfortable', label: 'Thoải mái', note: 'Như hiện tại - khoảng cách rộng, dễ bấm' },
  { value: 'compact', label: 'Gọn', note: 'Ô nhập, nút, dòng bảng thấp hơn - xem được nhiều dữ liệu hơn' },
];

export const normalizeFontSize = (v: unknown): number =>
  typeof v === 'number' && FONT_SIZE_OPTIONS.some((o) => o.value === v) ? v : DEFAULT_FONT_SIZE;

const KEEP_FONT_TOKEN = /^(fontSize|lineHeight|fontHeight)/;

/**
 * "Gọn" = `compactAlgorithm` của antd NHƯNG giữ nguyên các token cỡ chữ/dòng: bản gốc của antd còn giảm chữ 2px
 * (chọn 18px + Gọn sẽ ra 14px) -> 2 lựa chọn "cỡ chữ" và "mật độ" dẫm lên nhau. Ở đây chỉ thu gọn chiều cao ô/nút,
 * padding, margin.
 */
type MappingAlgorithm = typeof antdTheme.compactAlgorithm;

export const compactKeepFontAlgorithm: MappingAlgorithm = (seed, map) => {
  const compact = antdTheme.compactAlgorithm(seed, map);
  if (!map) return compact;
  const keep = Object.fromEntries(Object.entries(map).filter(([k]) => KEEP_FONT_TOKEN.test(k)));
  return { ...compact, ...keep };
};

/** Mảng thuật toán antd theo Sáng/Tối + mật độ. */
export function themeAlgorithms(dark: boolean, density: Density) {
  const base = dark ? antdTheme.darkAlgorithm : antdTheme.defaultAlgorithm;
  return density === 'compact' ? [base, compactKeepFontAlgorithm] : [base];
}

/** Token cỡ chữ: chữ phụ (SM) không nhỏ hơn 12px (cỡ 13 mặc định của antd cho SM = 10px - quá nhỏ). */
export function fontSizeTokens(fontSize: number | null | undefined) {
  const fs = normalizeFontSize(fontSize);
  return { fontSize: fs, fontSizeSM: Math.max(12, fs - 2) };
}
