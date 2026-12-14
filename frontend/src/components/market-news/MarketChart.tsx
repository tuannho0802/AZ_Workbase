'use client';

import { useEffect, useRef, useState } from 'react';
import { Segmented, Select, Space, Typography } from 'antd';
import { useResolvedThemeMode } from '@/lib/hooks/useResolvedThemeMode';
import { useIsMobile } from '@/lib/hooks/useIsMobile';
import { CHART_INTERVALS, CHART_SYMBOLS, TRADINGVIEW_WIDGET_SRC, tradingViewWidgetConfig } from '@/lib/market-news/market-news.util';

/**
 * Biểu đồ TradingView - nhúng đúng cách tài liệu widget chính thức hướng dẫn (thẻ script + JSON cấu hình, script tự
 * tạo iframe). Đổi mã / khung / sáng-tối -> dựng lại widget.
 */
export function MarketChart() {
  const theme = useResolvedThemeMode();
  const isMobile = useIsMobile();
  const [symbol, setSymbol] = useState('XAUUSD');
  const [interval, setIntervalValue] = useState('60');
  const hostRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    host.replaceChildren();
    const widget = document.createElement('div');
    widget.className = 'tradingview-widget-container__widget';
    widget.style.height = '100%';
    widget.style.width = '100%';
    const script = document.createElement('script');
    script.src = TRADINGVIEW_WIDGET_SRC;
    script.type = 'text/javascript';
    script.async = true;
    script.textContent = JSON.stringify(tradingViewWidgetConfig(symbol, interval, theme));
    host.append(widget, script);
    return () => host.replaceChildren();
  }, [symbol, interval, theme]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12, width: '100%' }}>
      <Space wrap>
        <Select
          value={symbol}
          onChange={setSymbol}
          style={{ width: 220 }}
          options={CHART_SYMBOLS.map((s) => ({ value: s.value, label: s.label }))}
          aria-label="Mã giao dịch"
        />
        <Segmented value={interval} onChange={(v) => setIntervalValue(String(v))} options={CHART_INTERVALS.map((i) => ({ value: i.value, label: i.label }))} />
      </Space>
      {/* Lớp NGOÀI giữ chiều cao cố định: script TradingView tự đặt lại style của `.tradingview-widget-container`
          (height 100% của cha) -> nếu cha không có chiều cao thật, biểu đồ bị ép còn ~100px (lỗi báo 14/12). */}
      <div data-testid="tradingview-frame" style={{ width: '100%', height: isMobile ? 420 : 'max(520px, calc(100vh - 320px))', borderRadius: 8, overflow: 'hidden' }}>
        <div ref={hostRef} className="tradingview-widget-container" data-testid="tradingview-chart" style={{ width: '100%', height: '100%' }} />
      </div>
      <Typography.Text type="secondary" style={{ fontSize: 12 }}>
        Biểu đồ do TradingView cung cấp (dữ liệu trực tiếp từ TradingView, không lưu ở hệ thống).
      </Typography.Text>
    </div>
  );
}
