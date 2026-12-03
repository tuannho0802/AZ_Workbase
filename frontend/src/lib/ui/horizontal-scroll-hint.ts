/**
 * Chỉ dẫn cuộn ngang cho bảng bị tràn (bảng rộng hơn khung, phải cuộn ngang mới thấy hết cột).
 *
 * Cơ chế CHUNG cho toàn app, không phải sửa từng bảng:
 *  - Tự tìm mọi bảng antd (`.ant-table-wrapper`) và mọi khung tự dựng có `data-hscroll-hint`
 *    (khung cuộn bên trong đánh dấu `data-hscroll-body`).
 *  - Theo dõi kích thước (ResizeObserver) + DOM thay đổi (MutationObserver) + vị trí cuộn.
 *  - Khi khung bị tràn ngang: gắn `data-hscroll="more" | "end"` lên phần tử bọc ngoài -> CSS trong globals.css hiện
 *    chỉ dẫn nhỏ ở GÓC PHẢI TRÊN của bảng: "Shift + lăn chuột để cuộn ngang" (máy cảm ứng: "Vuốt ngang để xem thêm").
 *    Hết tràn -> bỏ thuộc tính, chỉ dẫn biến mất.
 * Không chèn phần tử vào cây React (chỉ đặt thuộc tính + CSS ::before) nên không xung đột khi React render lại.
 */

/** Ngưỡng (px) bỏ qua lệch làm tròn của trình duyệt. */
const EPS = 2;

export type HScrollState = 'more' | 'end' | null;

/** Trạng thái tràn ngang: null = không tràn; 'more' = còn nội dung bên phải; 'end' = đã cuộn tới cuối. */
export function hscrollState(scrollWidth: number, clientWidth: number, scrollLeft: number): HScrollState {
    if (clientWidth <= 0 || scrollWidth - clientWidth <= EPS) return null;
    return scrollLeft + clientWidth >= scrollWidth - EPS ? 'end' : 'more';
}

export const HSCROLL_TARGETS = '.ant-table-wrapper, [data-hscroll-hint]';

/** Khung cuộn thật của 1 mục tiêu. Bảng antd: `.ant-table-content` (không cố định header) hoặc `.ant-table-body`. */
export function scrollElementOf(target: Element): HTMLElement | null {
    if (target.matches('[data-hscroll-hint]')) return target.querySelector<HTMLElement>('[data-hscroll-body]');
    // querySelector trả phần tử ĐẦU theo thứ tự DOM -> luôn là khung của chính bảng này, không phải bảng con (dòng mở rộng).
    return target.querySelector<HTMLElement>('.ant-table-content, .ant-table-body');
}

export function applyState(target: HTMLElement, state: HScrollState): void {
    if (state) {
        if (target.dataset.hscroll !== state) target.dataset.hscroll = state;
    } else if (target.dataset.hscroll) {
        delete target.dataset.hscroll;
    }
}

interface Tracked {
    scrollEl: HTMLElement;
    onScroll: () => void;
}

/**
 * Bắt đầu theo dõi trong `root` (mặc định document.body). Trả hàm dừng (gỡ hết observer / listener, xoá thuộc tính).
 */
export function startHorizontalScrollHints(root: HTMLElement = document.body): () => void {
    const tracked = new Map<HTMLElement, Tracked>();
    const measure = (target: HTMLElement) => {
        const t = tracked.get(target);
        if (!t) return;
        applyState(target, hscrollState(t.scrollEl.scrollWidth, t.scrollEl.clientWidth, t.scrollEl.scrollLeft));
    };
    const targetOf = new Map<Element, HTMLElement>();
    const ro =
        typeof ResizeObserver !== 'undefined'
            ? new ResizeObserver((entries) => {
                  for (const e of entries) {
                      const target = targetOf.get(e.target);
                      if (target) measure(target);
                  }
              })
            : null;

    const untrack = (target: HTMLElement) => {
        const t = tracked.get(target);
        if (!t) return;
        t.scrollEl.removeEventListener('scroll', t.onScroll);
        ro?.unobserve(t.scrollEl);
        const inner = t.scrollEl.firstElementChild;
        if (inner) {
            ro?.unobserve(inner);
            targetOf.delete(inner);
        }
        targetOf.delete(t.scrollEl);
        tracked.delete(target);
        applyState(target, null);
    };

    const scan = () => {
        // Bỏ mục tiêu đã rời DOM hoặc đổi khung cuộn (antd đổi giữa .ant-table-content và .ant-table-body).
        for (const [target, t] of tracked) {
            if (!target.isConnected || !t.scrollEl.isConnected || scrollElementOf(target) !== t.scrollEl) untrack(target);
        }
        root.querySelectorAll<HTMLElement>(HSCROLL_TARGETS).forEach((target) => {
            if (tracked.has(target)) return measure(target);
            const scrollEl = scrollElementOf(target);
            if (!scrollEl) return;
            const onScroll = () => measure(target);
            scrollEl.addEventListener('scroll', onScroll, { passive: true });
            tracked.set(target, { scrollEl, onScroll });
            targetOf.set(scrollEl, target);
            ro?.observe(scrollEl);
            // Bảng bên trong đổi bề rộng (thêm cột, dữ liệu dài hơn) mà khung không đổi -> theo dõi cả con trực tiếp.
            const inner = scrollEl.firstElementChild;
            if (inner) {
                targetOf.set(inner, target);
                ro?.observe(inner);
            }
            measure(target);
        });
    };

    // Gộp các đợt thay đổi DOM liên tiếp (antd animation, phân trang...) thành 1 lần quét.
    let timer: ReturnType<typeof setTimeout> | null = null;
    const schedule = () => {
        if (timer) return;
        timer = setTimeout(() => {
            timer = null;
            scan();
        }, 120);
    };
    const mo = new MutationObserver(schedule);
    mo.observe(root, { childList: true, subtree: true });
    const onResize = () => schedule();
    window.addEventListener('resize', onResize);
    scan();

    return () => {
        mo.disconnect();
        window.removeEventListener('resize', onResize);
        if (timer) clearTimeout(timer);
        for (const target of [...tracked.keys()]) untrack(target);
        ro?.disconnect();
    };
}
