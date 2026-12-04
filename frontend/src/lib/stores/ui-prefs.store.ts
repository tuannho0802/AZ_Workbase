import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import type { CustomFont, ThemeMode, UserPreferences } from '@/lib/api/user-preferences.api';
import type { SidebarConfig } from '@/lib/user-settings/sidebar';
import { clearSidebarOpenState } from '@/lib/user-settings/sidebar-open';

/**
 * Cài đặt hiển thị đang áp dụng (màu, font, sáng/tối, sidebar). Nguồn thật ở BE (`/me/preferences`); store này
 * giữ bản sao trong localStorage để lần mở sau áp ngay giao diện đã chọn, không chờ API.
 * Đăng xuất -> `reset()` (máy dùng chung không lộ/giữ giao diện người trước).
 *
 * `preview` = BẢN NHÁP ở trang Cài đặt: đổi màu/font/cỡ chữ... là áp NGAY lên giao diện để xem thử nhưng KHÔNG gửi
 * request; chỉ khi bấm "Lưu thay đổi" mới gửi 1 lần `PUT /me/preferences`. KHÔNG lưu localStorage (F5 / rời trang
 * Cài đặt = bỏ nháp). Nơi áp giao diện đọc giá trị hiệu lực qua `useEffectivePref`.
 */
export type PreviewablePrefs = Pick<UiPrefsState, 'themeMode' | 'primaryColor' | 'fontFamily' | 'fontSize' | 'density' | 'sidebarTheme'>;
export const PREVIEWABLE_KEYS: (keyof PreviewablePrefs)[] = ['themeMode', 'primaryColor', 'fontFamily', 'fontSize', 'density', 'sidebarTheme'];

interface UiPrefsState {
  themeMode: ThemeMode;
  primaryColor: string | null;
  fontFamily: string;
  fontSize: number | null;
  density: 'comfortable' | 'compact';
  sidebarTheme: 'dark' | 'light' | 'primary';
  sidebarConfig: SidebarConfig | null;
  customFonts: CustomFont[];
  /** Bản nháp xem trước (chưa lưu) - xem mô tả ở đầu file. */
  preview: Partial<PreviewablePrefs> | null;
  /** Gộp vào bản nháp; trường trùng giá trị đã lưu thì bỏ khỏi nháp (không còn là "thay đổi"). */
  setPreview: (p: Partial<PreviewablePrefs>) => void;
  clearPreview: () => void;
  /** GĐ D #8: "Chỉ mở 1 nhóm một lúc" - CHỈ lưu trên máy này (không gửi BE). */
  sidebarAccordion: boolean;
  setSidebarAccordion: (v: boolean) => void;
  /** User đã đồng bộ cài đặt từ BE - khác user hiện tại -> bỏ bản cũ. */
  userId: number | null;
  setFromServer: (userId: number, p: UserPreferences) => void;
  patch: (
    p: Partial<Pick<UiPrefsState, 'themeMode' | 'primaryColor' | 'fontFamily' | 'fontSize' | 'density' | 'sidebarTheme' | 'sidebarConfig' | 'customFonts'>>,
  ) => void;
  reset: () => void;
}

const DEFAULTS = {
  themeMode: 'light' as ThemeMode,
  primaryColor: null,
  fontFamily: 'default',
  fontSize: null as number | null,
  density: 'comfortable' as const,
  sidebarTheme: 'dark' as const,
  sidebarConfig: null,
  customFonts: [] as CustomFont[],
  sidebarAccordion: false,
  preview: null as Partial<PreviewablePrefs> | null,
  userId: null,
};

export const useUiPrefsStore = create<UiPrefsState>()(
  persist(
    (set) => ({
      ...DEFAULTS,
      setFromServer: (userId, p) =>
        set({
          userId,
          themeMode: p.themeMode,
          primaryColor: p.primaryColor,
          fontFamily: p.fontFamily,
          // BE cũ (chưa chạy migration GĐ C) không trả các trường này -> giữ mặc định.
          fontSize: p.fontSize ?? null,
          density: p.density === 'compact' ? 'compact' : 'comfortable',
          sidebarTheme: p.sidebarTheme ?? 'dark',
          sidebarConfig: p.sidebarConfig,
          customFonts: p.customFonts,
        }),
      patch: (p) => set(p),
      setPreview: (p) =>
        set((s) => {
          const next: Record<string, unknown> = { ...(s.preview ?? {}) };
          for (const [k, v] of Object.entries(p)) {
            if (JSON.stringify(v ?? null) === JSON.stringify((s as unknown as Record<string, unknown>)[k] ?? null)) delete next[k];
            else next[k] = v;
          }
          return { preview: Object.keys(next).length ? (next as Partial<PreviewablePrefs>) : null };
        }),
      clearPreview: () => set({ preview: null }),
      setSidebarAccordion: (v) => set({ sidebarAccordion: v }),
      reset: () => {
        clearSidebarOpenState(); // nhóm Sidebar đang mở (#8) của người trước
        set({ ...DEFAULTS });
      },
    }),
    {
      name: 'az-ui-prefs',
      storage: createJSONStorage(() => localStorage),
      partialize: (s) => ({
        themeMode: s.themeMode,
        primaryColor: s.primaryColor,
        fontFamily: s.fontFamily,
        fontSize: s.fontSize,
        density: s.density,
        sidebarTheme: s.sidebarTheme,
        sidebarConfig: s.sidebarConfig,
        customFonts: s.customFonts,
        sidebarAccordion: s.sidebarAccordion,
        userId: s.userId,
      }),
    },
  ),
);

/** Giá trị ĐANG HIỂN THỊ (bản nháp ở trang Cài đặt nếu có, không thì giá trị đã lưu). */
export function useEffectivePref<K extends keyof PreviewablePrefs>(key: K): PreviewablePrefs[K] {
  return useUiPrefsStore((s) => (s.preview && key in s.preview ? (s.preview[key] as PreviewablePrefs[K]) : s[key]));
}
