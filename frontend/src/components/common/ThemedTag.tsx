'use client';

import { forwardRef, type CSSProperties } from 'react';
import { Tag as AntTag, type TagProps } from 'antd';
import { useResolvedThemeMode } from '@/lib/hooks/useResolvedThemeMode';

/**
 * `Tag` dùng chung thay cho `Tag` của antd (import từ đây thay vì 'antd').
 *
 * Lý do: antd 6 tô Tag có màu dạng MÃ HEX (`color="#faad14"`, màu phòng ban / trạng thái / vai trò / tiêu đề Task...)
 * bằng nền NHẠT tính sẵn và gắn thẳng vào style (vd `rgb(254,246,230)`) - KHÔNG đổi theo chế độ Tối -> ở Tối thành
 * mảng sáng chói, chữ khó đọc. Màu preset của antd (`gold`, `blue`, `success`...) thì đã tự đúng ở Tối.
 *
 * Ở chế độ Tối, với màu hex/rgb: nền = màu đó trong suốt ~18% (hoà vào nền tối bên dưới), viền ~45%, chữ = màu đó
 * pha sáng tới khi đủ tương phản. Chế độ Sáng / màu preset / `variant="solid"` -> y hệt antd (không đổi gì).
 */
const CUSTOM_COLOR = /^(#|rgb)/i;

function parse(color: string): [number, number, number] | null {
  const c = color.trim();
  const m = /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)/i.exec(c);
  if (m) return [+m[1], +m[2], +m[3]];
  let h = c.replace('#', '');
  if (!/^[0-9a-f]{3,8}$/i.test(h)) return null;
  if (h.length === 3 || h.length === 4) h = h.slice(0, 3).split('').map((x) => x + x).join('');
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}

const lum = ([r, g, b]: [number, number, number]) => {
  const f = (v: number) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
};
const mixWhite = ([r, g, b]: [number, number, number], t: number): [number, number, number] => [r + (255 - r) * t, g + (255 - g) * t, b + (255 - b) * t];
const rgb = (c: [number, number, number]) => `rgb(${c.map((v) => Math.round(v)).join(', ')})`;

/** Màu nền / chữ / viền cho Tag màu tuỳ chỉnh ở chế độ Tối. `null` = không xử lý (màu preset hoặc không đọc được). */
export function darkTagColors(color: string | undefined): { background: string; color: string; borderColor: string } | null {
  if (!color || !CUSTOM_COLOR.test(color)) return null;
  const c = parse(color);
  if (!c) return null;
  // Chữ: pha trắng dần tới khi đủ sáng trên nền tối (độ sáng ≥ 0.35 ~ tương phản ≥ 7:1 với #141414).
  let text = c;
  for (let t = 0.15; lum(text) < 0.35 && t <= 0.9; t += 0.15) text = mixWhite(c, t);
  const [r, g, b] = c.map(Math.round);
  return { background: `rgba(${r}, ${g}, ${b}, 0.18)`, color: rgb(text), borderColor: `rgba(${r}, ${g}, ${b}, 0.45)` };
}

const ThemedTagBase = forwardRef<HTMLSpanElement, TagProps>(function ThemedTag(props, ref) {
  const dark = useResolvedThemeMode() === 'dark';
  const { color, variant, style, ...rest } = props;
  const dc = dark && variant !== 'solid' && typeof color === 'string' ? darkTagColors(color) : null;
  if (!dc) return <AntTag ref={ref} color={color} variant={variant} style={style} {...rest} />;
  const s: CSSProperties = {
    backgroundColor: variant === 'outlined' ? 'transparent' : dc.background,
    color: dc.color,
    borderColor: dc.borderColor,
    ...style,
  };
  return <AntTag ref={ref} variant={variant} style={s} {...rest} />;
});

type ThemedTagType = typeof ThemedTagBase & { CheckableTag: typeof AntTag.CheckableTag; CheckableTagGroup?: unknown };

/** Dùng y hệt `Tag` của antd (cả `Tag.CheckableTag`). */
export const Tag = ThemedTagBase as ThemedTagType;
Tag.CheckableTag = AntTag.CheckableTag;
export type { TagProps };
