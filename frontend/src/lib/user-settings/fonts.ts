/**
 * Danh sách font chữ có sẵn ở trang Cài đặt. Khoá (`key`) khớp `BUILTIN_FONT_KEYS` ở BE
 * (backend/src/modules/user-preferences/user-preferences.constants.ts) - thêm font mới phải thêm cả 2 nơi.
 *
 * Font web (Be Vietnam Pro, Inter, ...) được đóng gói sẵn qua `@fontsource` (file nằm ngay trên server của mình -
 * hợp CSP `font-src 'self'`, không gọi Google Fonts); trình duyệt chỉ tải file khi font đó thật sự được dùng.
 * Font tự upload dùng khoá `custom:<id>`, nạp bằng FontFace API (xem `loadCustomFont`).
 */
export type FontCategory = 'web' | 'system' | 'serif';

export interface FontOption {
  key: string;
  label: string;
  /** Chuỗi CSS font-family đầy đủ (kèm font dự phòng). */
  stack: string;
  category: FontCategory;
  note?: string;
}

const SANS_FALLBACK = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif";

export const DEFAULT_FONT_STACK = 'Arial, Helvetica, sans-serif';

export const FONT_OPTIONS: FontOption[] = [
  { key: 'default', label: 'Mặc định hệ thống', stack: DEFAULT_FONT_STACK, category: 'system', note: 'Arial - font đang dùng trước đây' },
  { key: 'system-ui', label: 'Font của máy (System UI)', stack: `system-ui, ${SANS_FALLBACK}`, category: 'system', note: 'Segoe UI trên Windows, San Francisco trên Mac/iPhone' },
  { key: 'be-vietnam-pro', label: 'Be Vietnam Pro', stack: `'Be Vietnam Pro', ${SANS_FALLBACK}`, category: 'web', note: 'Thiết kế riêng cho tiếng Việt' },
  { key: 'inter', label: 'Inter', stack: `'Inter Variable', ${SANS_FALLBACK}`, category: 'web', note: 'Rõ nét ở cỡ chữ nhỏ, hợp bảng số liệu' },
  { key: 'roboto', label: 'Roboto', stack: `'Roboto Variable', ${SANS_FALLBACK}`, category: 'web', note: 'Font quen thuộc của Android/Google' },
  { key: 'open-sans', label: 'Open Sans', stack: `'Open Sans Variable', ${SANS_FALLBACK}`, category: 'web' },
  { key: 'nunito', label: 'Nunito', stack: `'Nunito Variable', ${SANS_FALLBACK}`, category: 'web', note: 'Bo tròn, thân thiện' },
  { key: 'montserrat', label: 'Montserrat', stack: `'Montserrat Variable', ${SANS_FALLBACK}`, category: 'web', note: 'Rộng, đậm nét' },
  { key: 'lexend', label: 'Lexend', stack: `'Lexend Variable', ${SANS_FALLBACK}`, category: 'web', note: 'Dễ đọc lâu' },
  { key: 'noto-sans', label: 'Noto Sans', stack: `'Noto Sans Variable', ${SANS_FALLBACK}`, category: 'web' },
  { key: 'mulish', label: 'Mulish', stack: `'Mulish Variable', ${SANS_FALLBACK}`, category: 'web' },
  { key: 'quicksand', label: 'Quicksand', stack: `'Quicksand Variable', ${SANS_FALLBACK}`, category: 'web', note: 'Mảnh, hiện đại' },
  { key: 'merriweather', label: 'Merriweather (có chân)', stack: "'Merriweather Variable', Georgia, serif", category: 'serif' },
  { key: 'times', label: 'Times New Roman (có chân)', stack: "'Times New Roman', Times, serif", category: 'serif' },
  { key: 'georgia', label: 'Georgia (có chân)', stack: 'Georgia, serif', category: 'serif' },
];

export const VIETNAMESE_PREVIEW = 'Chào bạn! Đây là bản xem trước: Tiếng Việt có dấu - ă â đ ê ô ơ ư, ỹ ữ ặ ẫ ợ. 0123456789';

export const customFontFamilyName = (id: number) => `AZ Custom Font ${id}`;
/** Font dùng chung của công ty (GĐ E) - khoá `shared:<id>`. */
export const sharedFontFamilyName = (id: number) => `AZ Shared Font ${id}`;

export const parseCustomFontKey = (key: string): number | null => {
  const m = /^custom:(\d+)$/.exec(key);
  return m ? Number(m[1]) : null;
};

export type UploadedFontRef = { kind: 'custom' | 'shared'; id: number };

/** Khoá font upload (cá nhân `custom:<id>` / công ty `shared:<id>`) -> loại + id; khoá khác -> null. */
export const parseUploadedFontKey = (key: string | null | undefined): UploadedFontRef | null => {
  const m = /^(custom|shared):(\d+)$/.exec(key ?? '');
  return m ? { kind: m[1] as UploadedFontRef['kind'], id: Number(m[2]) } : null;
};

export const uploadedFontFamilyName = (ref: UploadedFontRef) =>
  ref.kind === 'shared' ? sharedFontFamilyName(ref.id) : customFontFamilyName(ref.id);

/** Chuỗi font-family CSS cho 1 khoá font (khoá lạ -> mặc định). */
export function fontStackFor(key: string | null | undefined): string {
  if (!key) return DEFAULT_FONT_STACK;
  const ref = parseUploadedFontKey(key);
  if (ref) return `'${uploadedFontFamilyName(ref)}', ${DEFAULT_FONT_STACK}`;
  return FONT_OPTIONS.find((f) => f.key === key)?.stack ?? DEFAULT_FONT_STACK;
}
