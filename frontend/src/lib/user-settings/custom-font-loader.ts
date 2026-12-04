import { userPreferencesApi } from '@/lib/api/user-preferences.api';
import { sharedFontsApi } from '@/lib/api/shared-fonts.api';
import { uploadedFontFamilyName, type UploadedFontRef } from './fonts';

/**
 * Nạp font upload (cá nhân hoặc font dùng chung của công ty) vào trang bằng FontFace API từ dữ liệu nhị phân
 * (ArrayBuffer) - KHÔNG tạo URL blob/data, nên không vướng CSP `font-src 'self' data:`. Mỗi font chỉ nạp 1 lần / phiên
 * (font chung còn được trình duyệt cache theo ETag phía BE).
 */
const loaded = new Map<string, Promise<boolean>>();

export function loadFont(ref: UploadedFontRef): Promise<boolean> {
  if (typeof window === 'undefined' || typeof FontFace === 'undefined') return Promise.resolve(false);
  const cacheKey = `${ref.kind}:${ref.id}`;
  const existing = loaded.get(cacheKey);
  if (existing) return existing;
  const p = (async () => {
    try {
      const buf = ref.kind === 'shared' ? await sharedFontsApi.getFile(ref.id) : await userPreferencesApi.getFontFile(ref.id);
      const face = new FontFace(uploadedFontFamilyName(ref), buf);
      await face.load();
      document.fonts.add(face);
      return true;
    } catch {
      loaded.delete(cacheKey);
      return false;
    }
  })();
  loaded.set(cacheKey, p);
  return p;
}

/** Font tự upload của chính mình (giữ API cũ). */
export const loadCustomFont = (id: number) => loadFont({ kind: 'custom', id });
