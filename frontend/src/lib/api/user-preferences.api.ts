import axiosInstance from './axios-instance';
import type { SidebarConfig } from '@/lib/user-settings/sidebar';

/** 'system' = theo Sáng/Tối của hệ điều hành (PLAN_USER_SETTINGS_V2 GĐ A). */
export type ThemeMode = 'light' | 'dark' | 'system';

export interface CustomFont {
  id: number;
  name: string;
  fileName: string;
  format: string;
  sizeBytes: number;
  createdAt: string;
}

export interface UserPreferences {
  themeMode: ThemeMode;
  primaryColor: string | null;
  fontFamily: string;
  /** Cỡ chữ cơ sở 13/14/15/16/18 - null = 14 (GĐ C). */
  fontSize: number | null;
  density: 'comfortable' | 'compact';
  /** Kiểu Sidebar (GĐ D - BE đã có cột, FE dùng ở GĐ D). */
  sidebarTheme: 'dark' | 'light' | 'primary';
  sidebarConfig: SidebarConfig | null;
  customFonts: CustomFont[];
}

export type UpdateUserPreferencesPayload = Partial<
  Pick<UserPreferences, 'themeMode' | 'primaryColor' | 'fontFamily' | 'fontSize' | 'density' | 'sidebarTheme' | 'sidebarConfig'>
>;

/** Cài đặt hiển thị CÁ NHÂN - BE: UserPreferencesController (`/me/preferences`, `/me/fonts`). */
export const userPreferencesApi = {
  get: async () => (await axiosInstance.get<UserPreferences>('/me/preferences')).data,
  update: async (payload: UpdateUserPreferencesPayload) => (await axiosInstance.put<UserPreferences>('/me/preferences', payload)).data,
  reset: async () => (await axiosInstance.delete<UserPreferences>('/me/preferences')).data,
  uploadFont: async (file: File, name?: string) => {
    const fd = new FormData();
    fd.append('file', file);
    if (name) fd.append('name', name);
    return (await axiosInstance.post<CustomFont>('/me/fonts', fd, { headers: { 'Content-Type': 'multipart/form-data' } })).data;
  },
  getFontFile: async (id: number) => (await axiosInstance.get<ArrayBuffer>(`/me/fonts/${id}/file`, { responseType: 'arraybuffer' })).data,
  deleteFont: async (id: number) => (await axiosInstance.delete<{ success: true }>(`/me/fonts/${id}`)).data,
};
