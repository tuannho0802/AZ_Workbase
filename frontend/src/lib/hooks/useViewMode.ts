'use client';

import { useSyncExternalStore } from 'react';
import { useIsMobile } from './useIsMobile';

/** Điện thoại < 576px; tablet 576-991px (còn dưới ngưỡng mobile của FE); desktop >= 992px. */
export type ViewMode = 'mobile' | 'tablet' | 'desktop';
const TABLET_QUERY = '(min-width: 576px) and (max-width: 991.98px)';

const subscribe = (onChange: () => void) => {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return () => {};
  const mql = window.matchMedia(TABLET_QUERY);
  mql.addEventListener('change', onChange);
  return () => mql.removeEventListener('change', onChange);
};
const getSnapshot = () => typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia(TABLET_QUERY).matches;

/** 3 chế độ xem như bộ chọn thiết bị của TradingView (desktop / tablet / mobile). */
export function useViewMode(): ViewMode {
  const isMobile = useIsMobile();
  const isTablet = useSyncExternalStore(subscribe, getSnapshot, () => false);
  if (!isMobile) return 'desktop';
  return isTablet ? 'tablet' : 'mobile';
}
