import type { GlobalToken } from 'antd';

/**
 * Bảng quy đổi MÀU GHI CỨNG -> TOKEN antd (PLAN_USER_SETTINGS_V2 - GĐ 0), dùng khi sửa Dark mode từng trang (GĐ B).
 * Token antd tự đổi theo Sáng/Tối + màu chủ đạo, nên thay `'#fafafa'` bằng `token.colorFillQuaternary`... là đủ - KHÔNG
 * viết `isDark ? '#…' : '#…'` rải rác.
 *
 * Cách dùng trong component:
 *   const { token } = theme.useToken();
 *   style={{ background: token[HEX_TO_TOKEN['#fafafa']] }}   // hoặc viết thẳng token.colorFillQuaternary
 *
 * Màu TRẠNG THÁI (xanh lá/đỏ/vàng đậm, màu Role/Phòng ban do người dùng chọn) GIỮ NGUYÊN - đọc được trên cả 2 nền.
 * Muốn cố ý giữ 1 màu sáng/tối cố định: thêm chú thích `dark-ok: <lý do>` trên cùng dòng (script đếm sẽ bỏ qua).
 */
export type ColorTokenName = keyof Pick<
  GlobalToken,
  | 'colorBgContainer'
  | 'colorBgLayout'
  | 'colorBgElevated'
  | 'colorFillQuaternary'
  | 'colorFillTertiary'
  | 'colorBorder'
  | 'colorBorderSecondary'
  | 'colorText'
  | 'colorTextSecondary'
  | 'colorTextTertiary'
  | 'colorTextQuaternary'
  | 'colorPrimaryBg'
  | 'colorSuccessBg'
  | 'colorWarningBg'
  | 'colorErrorBg'
  | 'colorInfoBg'
>;

export const HEX_TO_TOKEN: Readonly<Record<string, ColorTokenName>> = {
  // Nền khung / thẻ
  '#fff': 'colorBgContainer',
  '#ffffff': 'colorBgContainer',
  // Nền phụ nhạt (ô, dải, hàng xen kẽ)
  '#fafafa': 'colorFillQuaternary',
  '#fafbfc': 'colorFillQuaternary',
  '#f8fafc': 'colorFillQuaternary',
  '#f5f5f5': 'colorFillTertiary',
  '#f1f5f9': 'colorFillTertiary',
  // Viền (dùng làm NỀN thì `themeBg` vẫn trả token này - đủ nhạt ở cả 2 chế độ)
  '#f0f0f0': 'colorBorderSecondary',
  '#eef2f7': 'colorBorderSecondary',
  '#c9ced6': 'colorBorder',
  '#eef0f2': 'colorBorderSecondary',
  '#e8e8e8': 'colorBorderSecondary',
  '#e5e7eb': 'colorBorderSecondary',
  '#d9d9d9': 'colorBorder',
  '#e2e8f0': 'colorBorder',
  // Chữ
  '#000': 'colorText',
  '#000000': 'colorText',
  '#1f1f1f': 'colorText',
  '#262626': 'colorText',
  '#0f172a': 'colorText',
  '#333': 'colorText',
  '#333333': 'colorText',
  '#595959': 'colorTextSecondary',
  '#334155': 'colorTextSecondary',
  '#475569': 'colorTextSecondary',
  '#555': 'colorTextSecondary',
  '#555555': 'colorTextSecondary',
  '#666': 'colorTextSecondary',
  '#8c8c8c': 'colorTextTertiary',
  '#94a3b8': 'colorTextTertiary',
  '#999': 'colorTextTertiary',
  '#bfbfbf': 'colorTextQuaternary',
  // Chữ đen bán trong suốt (kiểu chữ mặc định của antd Sáng) - ở Tối thành chữ đen trên nền đen nếu để nguyên.
  'rgba(0,0,0,0.88)': 'colorText',
  'rgba(0,0,0,0.85)': 'colorText',
  'rgba(0,0,0,0.75)': 'colorText',
  'rgba(0,0,0,0.65)': 'colorTextSecondary',
  'rgba(0,0,0,0.6)': 'colorTextSecondary',
  'rgba(0,0,0,0.45)': 'colorTextTertiary',
  'rgba(0,0,0,0.25)': 'colorTextQuaternary',
  '#cbd5e1': 'colorTextQuaternary',
  // Nền nhấn nhạt theo ý nghĩa
  '#e6f4ff': 'colorPrimaryBg',
  '#e6f7ff': 'colorPrimaryBg',
  '#f0f7ff': 'colorPrimaryBg',
  '#f0f5ff': 'colorPrimaryBg',
  '#f0f9ff': 'colorPrimaryBg',
  '#f6ffed': 'colorSuccessBg',
  '#fff7e6': 'colorWarningBg',
  '#fffbe6': 'colorWarningBg',
  '#fff1f0': 'colorErrorBg',
  '#fff2f0': 'colorErrorBg',
};

/** Token tương ứng 1 mã hex (không phân biệt hoa thường), `undefined` nếu chưa có trong bảng. */
export function tokenForHex(hex: string): ColorTokenName | undefined {
  return HEX_TO_TOKEN[hex.trim().toLowerCase().replace(/\s+/g, '')];
}

/** Lấy giá trị màu theo token hiện tại cho 1 mã hex cũ; mã chưa có trong bảng -> trả lại nguyên mã. */
export function themedColor(token: GlobalToken, hex: string): string {
  const name = tokenForHex(hex);
  return name ? (token[name] as string) : hex;
}
