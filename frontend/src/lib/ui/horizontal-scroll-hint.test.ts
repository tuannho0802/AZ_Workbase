import { afterEach, describe, expect, it, vi } from 'vitest';
import { hscrollState, scrollElementOf, startHorizontalScrollHints } from './horizontal-scroll-hint';

/** Đặt kích thước giả cho khung cuộn (jsdom không tính layout). */
function size(el: HTMLElement, scrollWidth: number, clientWidth: number, scrollLeft = 0) {
    Object.defineProperty(el, 'scrollWidth', { configurable: true, value: scrollWidth });
    Object.defineProperty(el, 'clientWidth', { configurable: true, value: clientWidth });
    el.scrollLeft = scrollLeft;
}

/** Bảng antd tối giản: wrapper > ... > .ant-table-content > table. */
function antdTable(nested = false) {
    const wrap = document.createElement('div');
    wrap.className = 'ant-table-wrapper';
    wrap.innerHTML = `<div class="ant-table"><div class="ant-table-container"><div class="ant-table-content"><table><tbody><tr><td>
        ${nested ? '<div class="ant-table-wrapper inner"><div class="ant-table-content"><table></table></div></div>' : ''}
    </td></tr></tbody></table></div></div></div>`;
    return wrap;
}

describe('hscrollState', () => {
    it('không tràn / còn bên phải / đã tới cuối; bỏ qua lệch làm tròn 2px', () => {
        expect(hscrollState(1000, 1000, 0)).toBeNull();
        expect(hscrollState(1001, 1000, 0)).toBeNull();
        expect(hscrollState(1400, 1000, 0)).toBe('more');
        expect(hscrollState(1400, 1000, 399)).toBe('end');
        expect(hscrollState(1400, 0, 0)).toBeNull(); // bảng đang ẩn (tab chưa mở)
    });
});

describe('startHorizontalScrollHints', () => {
    let stop: (() => void) | undefined;
    afterEach(() => {
        stop?.();
        document.body.innerHTML = '';
        vi.useRealTimers();
    });

    it('bảng antd tràn ngang -> data-hscroll="more"; cuộn tới cuối -> "end"; bảng vừa khung -> không có chỉ dẫn', () => {
        const wide = antdTable();
        const fit = antdTable();
        document.body.append(wide, fit);
        size(scrollElementOf(wide)!, 1600, 900);
        size(scrollElementOf(fit)!, 800, 900);
        stop = startHorizontalScrollHints();
        expect(wide.dataset.hscroll).toBe('more');
        expect(fit.dataset.hscroll).toBeUndefined();

        const el = scrollElementOf(wide)!;
        el.scrollLeft = 700;
        el.dispatchEvent(new Event('scroll'));
        expect(wide.dataset.hscroll).toBe('end');
    });

    it('bảng lồng (dòng mở rộng): mỗi bảng dùng đúng khung cuộn của mình', () => {
        const outer = antdTable(true);
        document.body.append(outer);
        const inner = outer.querySelector<HTMLElement>('.inner')!;
        expect(scrollElementOf(outer)).not.toBe(scrollElementOf(inner));
        size(scrollElementOf(outer)!, 900, 900);
        size(scrollElementOf(inner)!, 1200, 600);
        stop = startHorizontalScrollHints();
        expect(outer.dataset.hscroll).toBeUndefined();
        expect(inner.dataset.hscroll).toBe('more');
    });

    it('bảng tự dựng (data-hscroll-hint + data-hscroll-body) và bảng thêm vào sau (MutationObserver)', async () => {
        vi.useFakeTimers();
        stop = startHorizontalScrollHints();
        const box = document.createElement('div');
        box.setAttribute('data-hscroll-hint', '');
        box.innerHTML = '<div data-hscroll-body><table></table></div>';
        document.body.append(box);
        size(box.querySelector<HTMLElement>('[data-hscroll-body]')!, 1300, 1000);
        await vi.advanceTimersByTimeAsync(200);
        expect(box.dataset.hscroll).toBe('more');
    });

    it('dừng theo dõi -> gỡ chỉ dẫn', () => {
        const wide = antdTable();
        document.body.append(wide);
        size(scrollElementOf(wide)!, 1600, 900);
        stop = startHorizontalScrollHints();
        expect(wide.dataset.hscroll).toBe('more');
        stop();
        stop = undefined;
        expect(wide.dataset.hscroll).toBeUndefined();
    });
});
