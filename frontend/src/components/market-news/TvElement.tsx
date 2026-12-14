'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Widget TradingView dạng WEB COMPONENT (thẻ `tv-*`, không iframe) - định dạng mới từ 10/2026
 * (https://www.tradingview.com/widget-docs/tutorials/web-components/layout-and-sizing): "widget luôn lấp đầy vùng CSS
 * cho phép" -> trang chỉ cần cho khung chứa chiều cao + `display:block; width/height:100%` cho thẻ, KHÔNG đo / truyền
 * kích thước px, không script JSON, không iframe tự đoán cỡ (nguyên nhân widget chỉ ~285x215 trong khung 588x460).
 */
export type TvAttrValue = string | number | boolean | readonly string[] | undefined;
export type TvAttrs = Record<string, TvAttrValue>;

/** `allowSymbolChange` -> `allow-symbol-change`. */
export const kebab = (key: string) => key.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);

/** true -> thuộc tính rỗng (có mặt), false/undefined -> gỡ, mảng -> nối bằng dấu phẩy (đúng cách docs mô tả). */
export function applyAttrs(el: Element, attrs: TvAttrs) {
  for (const [key, value] of Object.entries(attrs)) {
    const name = kebab(key);
    if (value === undefined || value === false) el.removeAttribute(name);
    else if (value === true) el.setAttribute(name, '');
    else el.setAttribute(name, Array.isArray(value) ? value.join(',') : String(value));
  }
}

/** Mỗi script module chỉ nạp 1 lần cho mọi widget cùng loại trên trang; nạp lỗi thì không nhớ để còn thử lại. */
const loads = new Map<string, Promise<void>>();
export function loadTvModule(src: string): Promise<void> {
  const cached = loads.get(src);
  if (cached) return cached;
  const p = new Promise<void>((resolve, reject) => {
    const s = document.createElement('script');
    s.type = 'module';
    s.src = src;
    s.async = true;
    s.addEventListener('load', () => resolve(), { once: true });
    s.addEventListener('error', () => reject(new Error(`Không nạp được ${src}`)), { once: true });
    document.head.appendChild(s);
  }).catch((e) => {
    loads.delete(src);
    throw e;
  });
  loads.set(src, p);
  return p;
}

/** Khung đổi cỡ >= ngưỡng này (px) mới dựng lại thẻ - bỏ qua rung 1-2px (thanh cuộn). */
export const RESIZE_STEP = 24;

export function TvElement({ tag, src, attrs, height, testId, label }: { tag: string; src: string; attrs: TvAttrs; height: number | string; testId?: string; label: string }) {
  const boxRef = useRef<HTMLDivElement>(null);
  const hostRef = useRef<HTMLDivElement>(null);
  const attrsRef = useRef(attrs);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  // Luôn giữ thuộc tính mới nhất cho effect dựng thẻ bên dưới (effect chạy theo thứ tự khai báo).
  useEffect(() => {
    attrsRef.current = attrs;
  });

  // Dựng thẻ 1 lần; sau đó chỉ đổi thuộc tính tại chỗ (đổi mã / khung giờ / theme không dựng lại, không nhấp nháy).
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let cancelled = false;
    setFailed(false);
    const el = document.createElement(tag);
    el.setAttribute('style', 'display:block;width:100%;height:100%;min-width:0;border:0;');
    applyAttrs(el, attrsRef.current);
    host.replaceChildren(el);
    loadTvModule(src).catch(() => !cancelled && setFailed(true));
    return () => {
      cancelled = true;
      el.remove();
    };
  }, [tag, src, attempt]);

  const attrsKey = JSON.stringify(attrs);
  useEffect(() => {
    const el = hostRef.current?.firstElementChild;
    if (el) applyAttrs(el, JSON.parse(attrsKey) as TvAttrs);
  }, [attrsKey]);

  // Thẻ tv-* chốt kích thước lúc được dựng; kéo rộng/hẹp viewport (hoặc đổi mobile <-> tablet <-> desktop) thì nó giữ cỡ cũ
  // (lỗi trong ảnh: khung đã rộng 700px nhưng widget vẫn ~350px). Khung đổi cỡ đáng kể -> dựng thẻ mới, đo lại từ đầu.
  useEffect(() => {
    const box = boxRef.current;
    if (!box || typeof ResizeObserver === 'undefined') return;
    const read = () => {
      const r = box.getBoundingClientRect();
      return { w: Math.round(r.width), h: Math.round(r.height) };
    };
    let last = read();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const ro = new ResizeObserver(() => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        const now = read();
        if (now.w <= 0 || now.h <= 0) return;
        if (Math.abs(now.w - last.w) >= RESIZE_STEP || Math.abs(now.h - last.h) >= RESIZE_STEP) {
          last = now;
          setAttempt((n) => n + 1);
        }
      }, 250);
    });
    ro.observe(box);
    return () => {
      clearTimeout(timer);
      ro.disconnect();
    };
  }, []);

  const retry = useCallback(() => setAttempt((n) => n + 1), []);

  return (
    <div ref={boxRef} data-testid={testId} className="azw-tvwc" style={{ position: 'relative', width: '100%', minWidth: 0, height }}>
      <div ref={hostRef} style={{ width: '100%', height: '100%' }} />
      {failed && (
        <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 8, textAlign: 'center', padding: 12 }}>
          <span>Không tải được {label} (TradingView bị chặn bởi trình chặn quảng cáo / mạng).</span>
          <button type="button" onClick={retry}>Thử lại</button>
        </div>
      )}
    </div>
  );
}
