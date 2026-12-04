/**
 * Kiểu Sidebar (PLAN_USER_SETTINGS_V2 GĐ D - #5): Tối (mặc định, như cũ) / Sáng / Theo màu chủ đạo.
 * Trả về màu nền + theme của antd Menu + token Menu (cho kiểu "Theo màu chủ đạo") để Sider, Drawer mobile và khung
 * xem trước ở trang Cài đặt dùng CHUNG 1 nguồn.
 */
export type SidebarThemeKind = 'dark' | 'light' | 'primary';

export const SIDEBAR_THEME_OPTIONS: { value: SidebarThemeKind; label: string; note: string }[] = [
  { value: 'dark', label: 'Tối', note: 'Như hiện tại - nền xanh đen' },
  { value: 'light', label: 'Sáng', note: 'Cùng màu nền với nội dung, có viền ngăn cách' },
  { value: 'primary', label: 'Theo màu chủ đạo', note: 'Nền đậm theo màu bạn chọn ở tab Giao diện & màu' },
];

/** Nền Sidebar Tối mặc định của antd (giữ đúng màu cũ). */
export const SIDEBAR_DARK_BG = '#001529';

export interface SidebarColors {
  menuTheme: 'dark' | 'light';
  /** Nền Sider / Drawer. */
  bg: string;
  /** Màu chữ tiêu đề "AZWorkbase" + nút thu gọn. */
  text: string;
  /** Viền phải (chỉ kiểu Sáng). */
  border?: string;
  /** Token `components.Menu` cho ConfigProvider (chỉ kiểu "Theo màu chủ đạo"). */
  menuTokens?: Record<string, string>;
}

const parseHex = (hex: string): [number, number, number] | null => {
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6})([0-9a-f]{2})?$/i.exec(hex.trim());
  if (!m) return null;
  const h = m[1].length === 3 ? m[1].replace(/./g, (c) => c + c) : m[1];
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)) as [number, number, number];
};

/** Trộn 2 màu hex: t = tỉ lệ màu `b` (0..1). Màu sai định dạng -> coi như màu xanh mặc định. */
export function mixHex(a: string, b: string, t: number): string {
  const ca = parseHex(a) ?? [22, 119, 255];
  const cb = parseHex(b) ?? [0, 0, 0];
  return '#' + ca.map((v, i) => Math.round(v + (cb[i] - v) * t).toString(16).padStart(2, '0')).join('');
}

export function sidebarColors(
  kind: SidebarThemeKind | null | undefined,
  t: { colorPrimary: string; colorBgContainer: string; colorText: string; colorBorderSecondary: string },
): SidebarColors {
  if (kind === 'light') {
    return { menuTheme: 'light', bg: t.colorBgContainer, text: t.colorText, border: t.colorBorderSecondary };
  }
  if (kind === 'primary') {
    // Đậm hơn màu chủ đạo (chữ trắng đọc rõ), mục đang chọn sáng hơn nền 1 bậc.
    const bg = mixHex(t.colorPrimary, '#000000', 0.6);
    const sub = mixHex(t.colorPrimary, '#000000', 0.7);
    const selected = mixHex(t.colorPrimary, '#ffffff', 0.12);
    return {
      menuTheme: 'dark',
      bg,
      text: '#ffffff',
      menuTokens: { darkItemBg: bg, darkSubMenuItemBg: sub, darkPopupBg: bg, darkItemSelectedBg: selected, darkItemHoverBg: mixHex(bg, '#ffffff', 0.1) },
    };
  }
  return { menuTheme: 'dark', bg: SIDEBAR_DARK_BG, text: '#ffffff' };
}
