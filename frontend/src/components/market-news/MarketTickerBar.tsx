'use client';

import { Button } from 'antd';
import { EyeInvisibleOutlined, EyeOutlined } from '@ant-design/icons';
import { useResolvedThemeMode } from '@/lib/hooks/useResolvedThemeMode';
import { useIsMobile } from '@/lib/hooks/useIsMobile';
import { TV_WC, tvTickerAttrs } from '@/lib/market-news/tradingview';
import { TvElement } from './TvElement';

/**
 * Dải giá chạy (Ticker Tape) dùng chung cho tab Tin tức + Lịch kinh tế (tab Biểu đồ có sẵn trong MarketBoard).
 * Dùng chung 1 cờ `widgets.ticker` với tab Biểu đồ: tắt ở đâu thì tắt ở mọi tab; lựa chọn được nhớ trong prefs.
 */
export function MarketTickerBar({ visible, onToggle }: { visible: boolean; onToggle: (next: boolean) => void }) {
  const theme = useResolvedThemeMode();
  const isMobile = useIsMobile();
  if (!visible) {
    return (
      <div style={{ marginBottom: 8 }}>
        <Button size="small" type="link" style={{ padding: 0 }} icon={<EyeOutlined />} onClick={() => onToggle(true)}>
          Hiện dải giá
        </Button>
      </div>
    );
  }
  return (
    <div style={{ marginBottom: 8, minWidth: 0 }}>
      <TvElement testId="tv-ticker-bar" label="dải giá" tag={TV_WC.ticker.tag} src={TV_WC.ticker.src} attrs={tvTickerAttrs(theme)} height={isMobile ? 56 : 72} />
      <div style={{ textAlign: 'right' }}>
        <Button size="small" type="link" style={{ padding: 0, fontSize: 12 }} icon={<EyeInvisibleOutlined />} onClick={() => onToggle(false)}>
          Ẩn dải giá
        </Button>
      </div>
    </div>
  );
}
