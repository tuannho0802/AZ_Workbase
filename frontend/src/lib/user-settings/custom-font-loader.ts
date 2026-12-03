import { userPreferencesApi } from '@/lib/api/user-preferences.api';
import { customFontFamilyName } from './fonts';

/**
 * Nạp font tự upload vào trang bằng FontFace API từ dữ liệu nhị phân (ArrayBuffer) - KHÔNG tạo URL blob/data, nên
 * không vướng CSP `font-src 'self' data:`. Mỗi font chỉ nạp 1 lần / phiên.
 */
const loaded = new Map<number, Promise<boolean>>();

export function loadCustomFont(id: number): Promise<boolean> {
  if (typeof window === 'undefined' || typeof FontFace === 'undefined') return Promise.resolve(false);
  const existing = loaded.get(id);
  if (existing) return existing;
  const p = (async () => {
    try {
      const buf = await userPreferencesApi.getFontFile(id);
      const face = new FontFace(customFontFamilyName(id), buf);
      await face.load();
      document.fonts.add(face);
      return true;
    } catch {
      loaded.delete(id);
      return false;
    }
  })();
  loaded.set(id, p);
  return p;
}
