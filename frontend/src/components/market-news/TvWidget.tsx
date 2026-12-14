'use client';

import { useEffect, useRef } from 'react';

/**
 * 1 widget nhúng TradingView (script + JSON - https://www.tradingview.com/widget-docs/). Script tự tạo iframe trong
 * `.tradingview-widget-container__widget`. Đổi cấu hình -> dựng lại.
 *
 * KÍCH THƯỚC (lỗi báo 14/12: desktop bị ép ~100px, mobile còn ~120x150 = cỡ mặc định của iframe): script đặt lại style
 * khung chứa / iframe theo kích thước đo lúc khởi tạo. Khung NGOÀI (`.azw-tv`) giữ kích thước cố định do trang quyết định
 * và CSS `!important` (MarketBoard) ép khung chứa + iframe luôn lấp đầy khung ngoài.
 */
export function TvWidget({ src, config, height, testId }: { src: string; config: object; height: number | string; testId?: string }) {
  const hostRef = useRef<HTMLDivElement>(null);
  const json = JSON.stringify(config);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    host.replaceChildren();
    const widget = document.createElement('div');
    widget.className = 'tradingview-widget-container__widget';
    const script = document.createElement('script');
    script.src = src;
    script.type = 'text/javascript';
    script.async = true;
    script.textContent = json;
    host.append(widget, script);
    return () => host.replaceChildren();
  }, [src, json]);

  return (
    <div className="azw-tv" data-testid={testId} style={{ width: '100%', minWidth: 0, height }}>
      <div ref={hostRef} className="tradingview-widget-container" />
    </div>
  );
}

/** CSS dùng chung cho mọi `.azw-tv` (render 1 lần ở MarketBoard). */
export const TV_FILL_CSS =
  '.azw-tv{position:relative}' +
  '.azw-tv .tradingview-widget-container,.azw-tv .tradingview-widget-container__widget,.azw-tv iframe' +
  '{display:block;width:100%!important;height:100%!important;max-width:100%!important;min-width:0!important;border:0}';
