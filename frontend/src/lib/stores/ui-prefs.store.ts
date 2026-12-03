import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import type { CustomFont, ThemeMode, UserPreferences } from '@/lib/api/user-preferences.api';
import type { SidebarConfig } from '@/lib/user-settings/sidebar';

/**
 * Cài đặt hiển thị đang áp dụng (màu, font, sáng/tối, sidebar). Nguồn thật ở BE (`/me/preferences`); store này
 * giữ bản sao trong localStorage để lần mở sau áp ngay giao diện đã chọn, không chờ API.
 * Đăng xuất -> `reset()` (máy dùng chung không lộ/giữ giao diện người trước).
 */
interface UiPrefsState {
  themeMode: ThemeMode;
  primaryColor: string | null;
  fontFamily: string;
  sidebarConfig: SidebarConfig | null;
  customFonts: CustomFont[];
  /** User đã đồng bộ cài đặt từ BE - khác user hiện tại -> bỏ bản cũ. */
  userId: number | null;
  setFromServer: (userId: number, p: UserPreferences) => void;
  patch: (p: Partial<Pick<UiPrefsState, 'themeMode' | 'primaryColor' | 'fontFamily' | 'sidebarConfig' | 'customFonts'>>) => void;
  reset: () => void;
}

const DEFAULTS = {
  themeMode: 'light' as ThemeMode,
  primaryColor: null,
  fontFamily: 'default',
  sidebarConfig: null,
  customFonts: [] as CustomFont[],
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
          sidebarConfig: p.sidebarConfig,
          customFonts: p.customFonts,
        }),
      patch: (p) => set(p),
      reset: () => set({ ...DEFAULTS }),
    }),
    {
      name: 'az-ui-prefs',
      storage: createJSONStorage(() => localStorage),
      partialize: (s) => ({
        themeMode: s.themeMode,
        primaryColor: s.primaryColor,
        fontFamily: s.fontFamily,
        sidebarConfig: s.sidebarConfig,
        customFonts: s.customFonts,
        userId: s.userId,
      }),
    },
  ),
);
