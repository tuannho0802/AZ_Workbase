'use client';

import { Button } from 'antd';
import { EyeInvisibleOutlined, EyeOutlined } from '@ant-design/icons';
import { useResolvedThemeMode } from '@/lib/hooks/useResolvedThemeMode';
import { useViewMode } from '@/lib/hooks/useViewMode';
import { TV_SCRIPTS, tvWatchlistConfig } from '@/lib/market-news/tradingview';
import { TV_FILL_CSS, TvWidget } from './TvWidget';

/**
 * Market Data (bảng giá theo nhóm) TRẢI NGANG toàn khung, thấp (không kéo dài trang): khung rộng thì widget tự hiện thêm
 * cột Open / High / Low; hết chỗ thì cuộn bên trong widget. Dùng ở tab Tin tức + Lịch kinh tế, có nút Ẩn / Hiện (nhớ trong prefs).
 * Dùng bản script `market-quotes` (đã chạy ổn trong app); docs Web Component chưa cho biết tên thẻ / thuộc tính của Market Data.
 */
export function MarketDataStrip({ visible, onToggle }: { visible: boolean; onToggle: (next: boolean) => void }) {
  const theme = useResolvedThemeMode();
  const view = useViewMode();
  if (!visible) {
    return (
      <div style={{ marginBottom: 8 }}>
        <Button size="small" type="link" style={{ padding: 0 }} icon={<EyeOutlined />} onClick={() => onToggle(true)}>
          Hiện bảng giá Market Data
        </Button>
      </div>
    );
  }
  return (
    <div style={{ marginBottom: 12, minWidth: 0 }}>
      <style>{TV_FILL_CSS}</style>
      <TvWidget key={`strip-${view}`} testId="tv-market-strip" src={TV_SCRIPTS.watchlist} config={tvWatchlistConfig(theme)} height={view === 'mobile' ? 340 : 300} />
      <div style={{ textAlign: 'right' }}>
        <Button size="small" type="link" style={{ padding: 0, fontSize: 12 }} icon={<EyeInvisibleOutlined />} onClick={() => onToggle(false)}>
          Ẩn bảng giá Market Data
        </Button>
      </div>
    </div>
  );
}
