import { useState } from 'react';

/**
 * Chặn gửi TRÙNG 1 thao tác ghi khi người dùng thao tác nhanh (double-click nút Lưu, Enter 2 lần, Enter rồi bấm nút,
 * tick checkbox liên tiếp...).
 *
 * ⚠️ VÌ SAO KHÔNG CHỈ DÙNG `mutation.isPending` / `loading` của nút: `isPending` chỉ đổi SAU lần render kế tiếp, còn 2 sự
 * kiện (2 phím Enter, Enter + click) có thể chạy trong cùng 1 khung render và cùng thấy `isPending = false`; phím Enter
 * trong ô nhập cũng không bị `loading` của nút chặn. Cờ ở đây đổi ĐỒNG BỘ ngay khi bắt đầu nên lần gọi thứ 2 bị bỏ.
 *
 * Mỗi `key` (vd id checklist item) có cờ riêng: tick item A không chặn tick item B.
 */
export interface InFlightGuard {
    /** true = được chạy (và đánh dấu đang chạy); false = đang có lượt cùng key chưa xong -> bỏ qua. */
    tryStart(key?: string | number): boolean;
    /** Gọi khi lượt đó kết thúc (thành công hay lỗi) - thường đặt ở `onSettled`. */
    finish(key?: string | number): void;
    isBusy(key?: string | number): boolean;
}

const DEFAULT_KEY = '__default__';

export function createInFlightGuard(): InFlightGuard {
    const busy = new Set<string>();
    const k = (key?: string | number) => (key === undefined ? DEFAULT_KEY : String(key));
    return {
        tryStart(key) {
            const id = k(key);
            if (busy.has(id)) return false;
            busy.add(id);
            return true;
        },
        finish(key) {
            busy.delete(k(key));
        },
        isBusy(key) {
            return busy.has(k(key));
        },
    };
}

/** Bản hook: 1 guard ổn định suốt vòng đời component. */
export function useInFlightGuard(): InFlightGuard {
    // useState(lazy init) giữ 1 instance ổn định mà không đọc/ghi ref trong lúc render (react-hooks/refs).
    const [guard] = useState<InFlightGuard>(createInFlightGuard);
    return guard;
}
