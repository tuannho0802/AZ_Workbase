import axiosInstance from './axios-instance';

/** Font dùng chung của công ty (Cài đặt V2 GĐ E) - BE: SharedFontsController (`/fonts/shared`). */
export interface SharedFont {
  id: number;
  name: string;
  fileName: string;
  format: string;
  sizeBytes: number;
  viCoverage: number | null;
  viMissing: string | null;
  createdAt: string;
}

export const SHARED_FONT_MAX = 10;
export const SHARED_FONTS_QUERY_KEY = ['fonts', 'shared'] as const;

export const sharedFontsApi = {
  list: async () => (await axiosInstance.get<SharedFont[]>('/fonts/shared')).data,
  getFile: async (id: number) => (await axiosInstance.get<ArrayBuffer>(`/fonts/shared/${id}/file`, { responseType: 'arraybuffer' })).data,
  // ---- cần quyền shared_fonts.manage ----
  upload: async (file: File, name?: string) => {
    const fd = new FormData();
    fd.append('file', file);
    if (name) fd.append('name', name);
    return (await axiosInstance.post<SharedFont>('/fonts/shared', fd, { headers: { 'Content-Type': 'multipart/form-data' } })).data;
  },
  rename: async (id: number, name: string) => (await axiosInstance.patch<SharedFont>(`/fonts/shared/${id}`, { name })).data,
  usage: async (id: number) => (await axiosInstance.get<{ users: number }>(`/fonts/shared/${id}/usage`)).data,
  remove: async (id: number) => (await axiosInstance.delete<{ success: true; affectedUsers: number }>(`/fonts/shared/${id}`)).data,
};
