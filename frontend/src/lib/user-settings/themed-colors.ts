import type { GlobalToken } from 'antd';
import { HEX_TO_TOKEN, tokenForHex, type ColorTokenName } from './theme-tokens';

/**
 * MÀU THEO THEME dùng được Ở BẤT KỲ ĐÂU (style inline, hàm render cột bảng, hằng số ngoài component) - không cần hook
 * (PLAN_USER_SETTINGS_V2 GĐ B). Trả về CHUỖI CSS dựa trên biến CSS do AppThemeProvider gắn lên `<html>`:
 *
 *   themeBg('#fafafa')       -> 'var(--az-c-fill-quaternary, #fafafa)'      (nền trung tính: đổi hẳn sang token)
 *   themeBg('#f9f0ff')       -> 'color-mix(in srgb, #f9f0ff var(--az-tint-mix, 100%), var(--az-c-bg-container, #fff))'
 *                               (nền NHẤN có màu: Sáng = giữ nguyên; Tối = chỉ giữ ~14% sắc màu trên nền tối)
 *   themeText('#595959')     -> 'var(--az-c-text-secondary, #595959)'       (chữ xám: token)
 *   themeText('#722ed1')     -> 'color-mix(in srgb, #722ed1 var(--az-ink-mix, 100%), #ffffff)'
 *                               (chữ có màu đậm: Tối pha sáng lên để đủ tương phản)
 *   themeBorder('#f0f0f0')   -> 'var(--az-c-border-secondary, #f0f0f0)'
 *
 * Giá trị dự phòng trong var() = mã cũ -> nếu biến chưa có (SSR, test) vẫn hiện đúng như trước. Chế độ Sáng: mọi hàm
 * cho ra ĐÚNG màu cũ (tint-mix/ink-mix = 100%, token Sáng của antd ≈ mã cũ) -> không đổi gì với người dùng Sáng.
 * Script `scripts/find-hardcoded-colors.mjs` bỏ qua mã hex nằm trong 3 hàm này.
 */

/** Tên biến CSS cho 1 token: colorFillQuaternary -> --az-c-fill-quaternary. */
export const cssVarName = (t: ColorTokenName) => `--az-c-${t.replace(/^color/, '').replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase()}`;

/** Các token được xuất thành biến CSS (mọi token có trong bảng quy đổi + vài token hay dùng). */
export const EXPORTED_TOKENS: readonly ColorTokenName[] = Array.from(
  new Set<ColorTokenName>([...(Object.values(HEX_TO_TOKEN) as ColorTokenName[]), 'colorBgContainer', 'colorBgElevated', 'colorBgLayout', 'colorText', 'colorTextQuaternary']),
);

/** Tỷ lệ giữ sắc màu nền nhấn / chữ có màu theo chế độ. */
export const MIX = { light: { tint: '100%', ink: '100%' }, dark: { tint: '14%', ink: '55%' } } as const;

function parseColor(c: string): [number, number, number, number] | null {
  const m = /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*(?:,\s*([\d.]+)\s*)?\)$/i.exec(c.trim());
  if (m) return [+m[1], +m[2], +m[3], m[4] === undefined ? 1 : +m[4]];
  let h = c.trim().replace('#', '');
  if (!/^[0-9a-f]{3,8}$/i.test(h)) return null;
  if (h.length === 3) h = h.split('').map((x) => x + x).join('');
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16), h.length === 8 ? parseInt(h.slice(6, 8), 16) / 255 : 1];
}
const hex2 = (n: number) => Math.round(Math.max(0, Math.min(255, n))).toString(16).padStart(2, '0');

/**
 * Trộn màu (có thể trong suốt) lên nền đặc -> mã #rrggbb ĐẶC. Token antd như colorFillQuaternary = rgba(0,0,0,0.02)
 * nếu dùng thẳng làm nền phần tử dính (sticky) sẽ lộ nội dung bên dưới; trộn sẵn lên colorBgContainer thì ra đúng mã
 * cũ ở chế độ Sáng (#fafafa, #595959, #8c8c8c...) và màu đặc tương ứng ở chế độ Tối.
 */
export function flattenColor(color: string, onto: string): string {
  const c = parseColor(color);
  const b = parseColor(onto);
  if (!c || !b) return color;
  const a = c[3];
  return `#${hex2(c[0] * a + b[0] * (1 - a))}${hex2(c[1] * a + b[1] * (1 - a))}${hex2(c[2] * a + b[2] * (1 - a))}`;
}

/** Biến CSS cần gắn lên `<html>` cho 1 bộ token (gọi ở AppThemeProvider). Mọi giá trị là màu ĐẶC. */
export function themeCssVars(token: GlobalToken, dark: boolean): Record<string, string> {
  const vars: Record<string, string> = {};
  const base = String(token.colorBgContainer);
  for (const t of EXPORTED_TOKENS) vars[cssVarName(t)] = flattenColor(String(token[t]), base);
  vars['--az-tint-mix'] = dark ? MIX.dark.tint : MIX.light.tint;
  vars['--az-ink-mix'] = dark ? MIX.dark.ink : MIX.light.ink;
  return vars;
}

const v = (t: ColorTokenName, fallback: string) => `var(${cssVarName(t)}, ${fallback})`;

/** Nền: trung tính -> token; có màu -> giữ sắc nhẹ trên nền theo theme. */
export function themeBg(hex: string): string {
  const t = tokenForHex(hex);
  if (t) return v(t, hex);
  return `color-mix(in srgb, ${hex} var(--az-tint-mix, 100%), ${v('colorBgContainer', '#fff')})`;
}

/** Chữ: xám/đen -> token; có màu đậm -> pha sáng ở chế độ Tối. */
export function themeText(hex: string): string {
  const t = tokenForHex(hex);
  if (t) return v(t, hex);
  return `color-mix(in srgb, ${hex} var(--az-ink-mix, 100%), #ffffff)`;
}

/** Viền: trung tính -> token; có màu nhạt -> giữ sắc nhẹ trên viền theo theme. */
export function themeBorder(hex: string): string {
  const t = tokenForHex(hex);
  if (t) return v(t, hex);
  return `color-mix(in srgb, ${hex} var(--az-tint-mix, 100%), ${v('colorBorderSecondary', '#f0f0f0')})`;
}
