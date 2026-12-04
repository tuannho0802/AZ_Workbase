export interface ColorCounts {
  lightBg: number;
  darkText: number;
  lightBorder: number;
}
export const FRONTEND_SRC: string;
export const SCAN_DIRS: string[];
export const THRESHOLDS: ColorCounts;
export function luminance(hex: string): number;
export function scanSource(text: string): ColorCounts;
export function scanProject(root?: string): { totals: ColorCounts; files: (ColorCounts & { file: string; sum: number })[] };
/** File metadata không phải giao diện - không quét (vd app/manifest.ts). */
export const NON_UI_FILES: ReadonlySet<string>;
