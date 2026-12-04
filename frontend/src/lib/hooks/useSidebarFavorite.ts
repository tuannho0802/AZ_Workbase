'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { userPreferencesApi } from '@/lib/api/user-preferences.api';
import { useAuthStore } from '@/lib/stores/auth.store';
import { useUiPrefsStore } from '@/lib/stores/ui-prefs.store';
import { USER_PREFERENCES_QUERY_KEY } from '@/lib/hooks/useUserPreferencesSync';
import { normalizeSidebarConfig, toggleFavorite } from '@/lib/user-settings/sidebar';

/**
 * Ghim / bỏ ghim nhanh 1 trang vào "Yêu thích" của Sidebar (GĐ D #7) - dùng ở Ctrl+K. Áp ngay vào store (Sidebar đổi
 * liền), lưu BE `PUT /me/preferences`; lỗi thì hoàn tác.
 */
export function useSidebarFavorite() {
  const qc = useQueryClient();
  const userId = useAuthStore((s) => s.user?.id);
  const config = useUiPrefsStore((s) => s.sidebarConfig);
  const favorites = normalizeSidebarConfig(config).favorites;

  const m = useMutation({
    mutationFn: (cfg: NonNullable<typeof config>) => userPreferencesApi.update({ sidebarConfig: cfg }),
    onMutate: (cfg) => {
      const prev = useUiPrefsStore.getState().sidebarConfig;
      useUiPrefsStore.getState().patch({ sidebarConfig: cfg });
      return prev;
    },
    onSuccess: (data) => {
      if (!userId) return;
      useUiPrefsStore.getState().setFromServer(userId, data);
      qc.setQueryData([...USER_PREFERENCES_QUERY_KEY, userId], data);
    },
    onError: (_e, _cfg, prev) => useUiPrefsStore.getState().patch({ sidebarConfig: prev ?? null }),
  });

  /** 'added' | 'removed' | 'full' (đã đủ 8 trang ghim). */
  const toggle = async (key: string): Promise<'added' | 'removed' | 'full'> => {
    const was = favorites.includes(key);
    const next = toggleFavorite(config, key);
    if (!next) return 'full';
    await m.mutateAsync(next);
    return was ? 'removed' : 'added';
  };

  return { favorites, isFavorite: (key: string) => favorites.includes(key), toggle, pending: m.isPending };
}
