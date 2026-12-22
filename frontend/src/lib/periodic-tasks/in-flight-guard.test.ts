import { describe, expect, it } from 'vitest';
import { renderHook } from '@testing-library/react';
import { createInFlightGuard, useInFlightGuard } from './in-flight-guard';

describe('createInFlightGuard - chặn gửi trùng khi thao tác nhanh', () => {
    it('lượt thứ 2 khi lượt đầu chưa xong bị bỏ; xong rồi thì chạy lại được', () => {
        const g = createInFlightGuard();
        expect(g.tryStart()).toBe(true);
        expect(g.tryStart()).toBe(false);
        expect(g.isBusy()).toBe(true);
        g.finish();
        expect(g.isBusy()).toBe(false);
        expect(g.tryStart()).toBe(true);
    });

    it('mỗi key có cờ riêng (tick item 1 không chặn item 2); key số và chuỗi trùng giá trị là cùng 1 key', () => {
        const g = createInFlightGuard();
        expect(g.tryStart(1)).toBe(true);
        expect(g.tryStart(2)).toBe(true);
        expect(g.tryStart('1')).toBe(false);
        g.finish(1);
        expect(g.tryStart(1)).toBe(true);
        expect(g.isBusy(2)).toBe(true);
    });

    it('useInFlightGuard giữ CÙNG 1 guard qua các lần render', () => {
        const { result, rerender } = renderHook(() => useInFlightGuard());
        const first = result.current;
        expect(first.tryStart('save')).toBe(true);
        rerender();
        expect(result.current).toBe(first);
        expect(result.current.tryStart('save')).toBe(false);
    });
});
