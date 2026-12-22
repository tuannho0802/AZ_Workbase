import type { Dayjs } from 'dayjs';

/**
 * Helper dùng chung cho form Tạo đơn (/nghi-phep) và Sửa đơn (/duyet-phep).
 * Audit 22/12/2026 (C-LEAVE-*): rule ở đây PHẢI khớp với BE
 * `LeaveRequestsService.assertDurationAndSpan()` - FE chỉ báo sớm, BE vẫn chặn.
 */

/** Khớp `LeaveRequestsService.MAX_LEAVE_SPAN_DAYS` ở BE. */
export const MAX_LEAVE_SPAN_DAYS = 366;

export type LeaveDurationValue = 'full_day' | 'half_day_am' | 'half_day_pm';

/**
 * C-LEAVE-4: chọn khoảng NHIỀU ngày + "Nửa ngày" trước đây vẫn gửi được -> BE
 * trừ đủ số ngày (cả ngày) còn bảng chấm công đánh X/2 cho từng ngày. Trả
 * chuỗi lỗi để hiện ngay dưới ô Thời lượng, hoặc null nếu hợp lệ.
 */
export function getLeaveDurationError(
    range: [Dayjs | null | undefined, Dayjs | null | undefined] | null | undefined,
    duration: LeaveDurationValue | string | null | undefined,
): string | null {
    const start = range?.[0];
    const end = range?.[1];
    if (!start || !end) return null;
    const days = end.startOf('day').diff(start.startOf('day'), 'day') + 1;
    if (days > MAX_LEAVE_SPAN_DAYS) {
        return `Mỗi đơn nghỉ tối đa ${MAX_LEAVE_SPAN_DAYS} ngày, vui lòng tách thành nhiều đơn`;
    }
    if (days > 1 && duration && duration !== 'full_day') {
        return 'Nghỉ nửa ngày chỉ áp dụng cho đơn trong đúng 1 ngày';
    }
    return null;
}

/**
 * Khoá chống gửi trùng (bấm đúp / Enter + click) cho handler async. Cờ
 * `loading` của nút chỉ bật SAU khi antd validate form xong và React render
 * lại - giữa 2 thời điểm đó cú bấm thứ 2 vẫn gọi lại onFinish (tạo 2 đơn
 * giống hệt nhau vì BE không chặn trùng lịch - bypass 22/9). Khoá đồng bộ
 * bằng biến (không phải state) nên chặn được ngay trong cùng tick.
 */
export function createSubmitLock() {
    let busy = false;
    return {
        get busy() {
            return busy;
        },
        /** Chạy `fn` nếu đang rảnh; đang bận -> bỏ qua, trả về undefined. */
        async run<T>(fn: () => Promise<T>): Promise<T | undefined> {
            if (busy) return undefined;
            busy = true;
            try {
                return await fn();
            } finally {
                busy = false;
            }
        },
    };
}

/**
 * Lỗi do đơn vừa bị người/tab khác xử lý (BE trả 409 khi UPDATE có điều kiện
 * không khớp, 404 khi đơn đã bị xoá vĩnh viễn). Khi đó danh sách trên màn hình
 * đã CŨ - phải tải lại, nếu không nút Duyệt/Từ chối/Huỷ của đơn đó vẫn hiện
 * và người dùng bấm lại lần nữa vẫn lỗi.
 */
export function isStaleLeaveError(err: unknown): boolean {
    const status = (err as { response?: { status?: number } } | null)?.response?.status;
    return status === 409 || status === 404;
}
