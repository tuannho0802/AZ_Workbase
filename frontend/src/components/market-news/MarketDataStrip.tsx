'use client';

import { Button } from 'antd';
import { EyeInvisibleOutlined, EyeOutlined } from '@ant-design/icons';
import { useResolvedThemeMode } from '@/lib/hooks/useResolvedThemeMode';
import { useViewMode } from '@/lib/hooks/useViewMode';
import { TV_SCRIPTS, tvMarketDataConfig } from '@/lib/market-news/tradingview';
import { TV_FILL_CSS, TvWidget } from './TvWidget';

/**
 * Market Data ở tab Tin tức + Lịch kinh tế: 2 bảng giá đặt CẠNH NHAU (desktop / tablet ngang), xếp chồng trên mobile.
 * Trước đây 1 bảng trải hết bề ngang -> cột Tên rộng thừa, giá dồn sang phải, còn phải cuộn trong bảng (báo 14/12).
 * Mỗi bảng 2 nhóm, cao vừa đủ cho 6 mã (không cuộn trong bảng). Nút Ẩn / Hiện nhớ trong prefs (`marketStrip`).
 */
export const MARKET_DATA_HEIGHT = 352;

export function MarketDataStrip({ visible, onToggle }: { visible: boolean; onToggle: (next: boolean) => void }) {
  const theme = useResolvedThemeMode();
  const view = useViewMode();
  if (!visible) {
    return (
      <div style={{ marginBottom: 12 }}>
        <Button size="small" type="link" style={{ padding: 0 }} icon={<EyeOutlined />} onClick={() => onToggle(true)}>
          Hiện bảng giá Market Data
        </Button>
      </div>
    );
  }
  const stacked = view === 'mobile';
  return (
    <div style={{ marginBottom: 16, minWidth: 0 }}>
      <style>{TV_FILL_CSS}</style>
      <div
        data-testid="tv-market-strip"
        style={{ display: 'grid', gap: 12, gridTemplateColumns: stacked ? 'minmax(0, 1fr)' : 'repeat(2, minmax(0, 1fr))' }}
      >
        {([0, 1] as const).map((i) => (
          <TvWidget
            key={`strip-${i}-${view}`}
            testId={`tv-market-data-${i}`}
            src={TV_SCRIPTS.watchlist}
            config={tvMarketDataConfig(i, theme)}
            height={MARKET_DATA_HEIGHT}
          />
        ))}
      </div>
      <div style={{ textAlign: 'right', marginTop: 4 }}>
        <Button size="small" type="link" style={{ padding: 0, fontSize: 12 }} icon={<EyeInvisibleOutlined />} onClick={() => onToggle(false)}>
          Ẩn bảng giá Market Data
        </Button>
      </div>
    </div>
  );
}
