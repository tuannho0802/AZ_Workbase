'use client';

import { useEffect } from 'react';
import { startHorizontalScrollHints } from '@/lib/ui/horizontal-scroll-hint';

/**
 * Gắn 1 lần ở layout: mọi bảng bị tràn ngang tự hiện chỉ dẫn "Shift + lăn chuột để cuộn ngang" ở góc phải trên.
 * Bảng tự dựng (không phải antd Table): bọc bằng `<div data-hscroll-hint><div data-hscroll-body style={{ overflowX: 'auto' }}>…`.
 * Không render gì - chỉ theo dõi DOM (xem lib/ui/horizontal-scroll-hint.ts).
 */
export function HorizontalScrollHint() {
    useEffect(() => startHorizontalScrollHints(), []);
    return null;
}
