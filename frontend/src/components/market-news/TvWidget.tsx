'use client';

import { useEffect, useRef, useState } from 'react';

/** Làm tròn kích thước đo được (px) để thay đổi lặt vặt (thanh cuộn, 1-2px) không dựng lại widget. */
export const roundSize = (n: number) => Math.max(0, Math.floor(n / 8) * 8);

/**
 * Cấu hình gửi cho script: `fixed` = ghi đè width/height bằng SỐ PX đo được (+ autosize false). Script embed của
 * TradingView đặt kích thước khung chứa theo width/height trong JSON và truyền chúng vào iframe -> widget bên trong biết
 * chính xác chỗ nó có, không phải tự đoán (lỗi báo 14/12: mobile còn ~120x150 dù khung ngoài đủ chỗ).
 */
export function sizedConfig(config: object, size: { w: number; h: number } | null): object {
  if (!size) return config;
  return { ...config, autosize: false, width: size.w, height: size.h };
}

/**
 * 1 widget nhúng TradingView (script `embed-widget-*.js` + JSON - https://www.tradingview.com/widget-docs/). Script đọc
 * `document.currentScript`, thay `.tradingview-widget-container__widget` bằng iframe trong khung `.tradingview-widget-container`.
 *
 * KÍCH THƯỚC: khung ngoài `.azw-tv` có kích thước do trang quyết định; `sizing="fixed"` đo khung bằng ResizeObserver
 * rồi dựng widget với đúng số px (chỉ dựng khi đã đo được bề ngang > 0; đổi cỡ -> dựng lại). `sizing="content"` (Ticker
 * Tape - tự quyết chiều cao) không truyền kích thước. CSS `TV_FILL_CSS` ép iframe lấp đầy khung làm lớp bảo vệ thêm.
 */
export function TvWidget({
  src,
  config,
  height,
  testId,
  sizing = 'fixed',
}: {
  src: string;
  config: object;
  height: number | string;
  testId?: string;
  sizing?: 'fixed' | 'content';
}) {
  const frameRef = useRef<HTMLDivElement>(null);
  const hostRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);

  useEffect(() => {
    const frame = frameRef.current;
    if (sizing !== 'fixed' || !frame) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const measure = () => {
      const r = frame.getBoundingClientRect();
      const next = { w: roundSize(r.width), h: roundSize(r.height) };
      setSize((prev) => (prev && prev.w === next.w && prev.h === next.h ? prev : next.w > 0 && next.h > 0 ? next : prev));
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => {
      clearTimeout(timer);
      timer = setTimeout(measure, 150); // xoay màn hình / kéo cửa sổ: chờ ổn định rồi mới dựng lại
    });
    ro.observe(frame);
    return () => {
      clearTimeout(timer);
      ro.disconnect();
    };
  }, [sizing]);

  const ready = sizing === 'content' || !!size;
  const json = JSON.stringify(sizing === 'fixed' ? sizedConfig(config, size) : config);

  useEffect(() => {
    const host = hostRef.current;
    if (!host || !ready) return;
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
  }, [src, json, ready]);

  return (
    <div ref={frameRef} className="azw-tv" data-testid={testId} data-size={size ? `${size.w}x${size.h}` : undefined} style={{ width: '100%', minWidth: 0, height }}>
      <div ref={hostRef} className="tradingview-widget-container" />
    </div>
  );
}

/** CSS dùng chung cho mọi `.azw-tv` (render 1 lần ở MarketBoard). */
export const TV_FILL_CSS =
  '.azw-tv{position:relative;overflow:hidden}' +
  '.azw-tv .tradingview-widget-container,.azw-tv .tradingview-widget-container__widget,.azw-tv iframe' +
  '{display:block;width:100%!important;height:100%!important;max-width:100%!important;min-width:0!important;border:0}';
