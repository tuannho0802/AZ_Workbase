/**
 * Khoá font chữ có sẵn (khớp `FONT_OPTIONS` ở FE: frontend/src/lib/user-settings/fonts.ts).
 * 'default' = font mặc định hiện tại của hệ thống. Font tự upload dùng dạng 'custom:<id>'.
 */
export const BUILTIN_FONT_KEYS = [
  'default',
  'system-ui',
  'be-vietnam-pro',
  'inter',
  'roboto',
  'open-sans',
  'nunito',
  'montserrat',
  'lexend',
  'noto-sans',
  'mulish',
  'quicksand',
  'merriweather',
  'times',
  'georgia',
] as const;

/** 'system' = theo chế độ Sáng/Tối của hệ điều hành (không cần migration - cột VARCHAR(10) sẵn có). */
export const THEME_MODES = ['light', 'dark', 'system'] as const;

/** Cỡ chữ cơ sở cho phép (px) - GĐ C. null = mặc định 14. */
export const FONT_SIZES = [13, 14, 15, 16, 18] as const;
export const DENSITIES = ['comfortable', 'compact'] as const;
export const SIDEBAR_THEMES = ['dark', 'light', 'primary'] as const;

/** Giới hạn font tự upload. */
export const CUSTOM_FONT_MAX_BYTES = 2 * 1024 * 1024;
export const CUSTOM_FONT_MAX_PER_USER = 5;

/** Giới hạn cấu hình Sidebar (chống payload rác). */
export const SIDEBAR_MAX_KEYS = 120;
export const SIDEBAR_MAX_GROUPS = 20;
/** GĐ D: tối đa 8 trang ghim; các mục KHÔNG được ẩn (luôn còn đường quay lại trang Cài đặt). */
export const SIDEBAR_MAX_FAVORITES = 8;
export const SIDEBAR_UNHIDEABLE_KEYS = ['cai-dat'] as const;
export const SIDEBAR_GROUP_NAME_MAX = 40;
export const NAV_KEY_PATTERN = /^[a-z0-9][a-z0-9-]{0,59}$/;
export const GROUP_ID_PATTERN = /^[A-Za-z0-9_-]{1,40}$/;

/**
 * Bộ ký tự tiếng Việt có dấu chuẩn (GĐ E - #12): 67 chữ thường (ă â ê ô ơ ư đ + 12 nguyên âm × 5 dấu thanh) + 67 chữ hoa
 * = 134 ký tự (dạng dựng sẵn NFC). Chữ a-z không dấu không tính (font nào cũng có).
 */
const VI_LOWER = [
  ...'àáảãạăằắẳẵặâầấẩẫậèéẻẽẹêềếểễệìíỉĩịòóỏõọôồốổỗộơờớởỡợùúủũụưừứửữựỳýỷỹỵđ'.normalize('NFC'),
];
export const VIETNAMESE_CHARS: readonly string[] = [...VI_LOWER, ...VI_LOWER.map((c) => c.toUpperCase())];

/** Font dùng chung của công ty (GĐ E - #10). */
export const SHARED_FONT_MAX = 10;

/** Màu #RGB / #RRGGBB / #RRGGBBAA. */
export const HEX_COLOR_PATTERN = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;
