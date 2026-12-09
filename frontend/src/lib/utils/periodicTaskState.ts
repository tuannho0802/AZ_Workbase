import dayjs from 'dayjs';
import type { PeriodicTask } from '@/lib/api/periodic-tasks.api';
import { getOverdueDays, isManualOverdueActive, isPastPeriodEnd, isTaskOverdue } from './periodicTaskOverdue';

export interface TaskStateView {
    /** Chữ hiển thị ở cột "Tình trạng". */
    label: string;
    /** Màu Tag: hex (cấu hình) hoặc preset antd (success/error/warning/processing). */
    color: string;
    /** true = lấy từ cấu hình của trạng thái; false = tự động theo deadline. */
    configured: boolean;
    /** Giờ hoàn thành (chỉ khi trạng thái "Tính là hoàn thành"). */
    doneAt?: dayjs.Dayjs;
}

/**
 * Ô "Tình trạng" của Task - NGUỒN DUY NHẤT cho bảng sheet + thẻ mobile.
 * 0. Trạng thái bật `isOverdueTracked` + chưa xong + đã qua deadline -> LUÔN hiện tự động (Quá deadline / Quá hạn N ngày),
 *    kể cả khi trạng thái có `stateLabel` (vd "Đang làm" quá hạn không còn hiện "Đã nhận Task").
 * 1. Trạng thái có cấu hình `stateLabel` (trang Quản lý trạng thái) -> dùng đúng nhãn + màu đó
 *    (vd "Xem xét" -> "Đang xem xét" thay vì "Quá deadline"). Đổi nhãn/màu không cần sửa giao diện.
 * 2. `stateLabel` trống = tình trạng TỰ ĐỘNG: trạng thái hoàn thành -> "Đã xong"; còn lại theo deadline
 *    (Quá hạn N ngày / Quá deadline / Trong hạn).
 * Trạng thái "Tính là hoàn thành" luôn kèm giờ hoàn thành (`completedAt`, thiếu thì `updatedAt`).
 */
export function resolveTaskState(
    task: Pick<PeriodicTask, 'status' | 'completedAt' | 'updatedAt' | 'periodEndDate' | 'overdueMarkedAt'>,
): TaskStateView {
    const st = task.status;
    let doneAt: dayjs.Dayjs | undefined;
    if (st?.isDoneState) {
        const raw = task.completedAt ?? task.updatedAt;
        const d = raw ? dayjs(raw) : null;
        if (d?.isValid()) doneAt = d;
    }
    // Trạng thái BẬT "Tính là hết hạn nếu quá Deadline" (mặc định in_progress/not_started) mà đã QUÁ deadline kỳ
    // -> BỎ QUA nhãn cấu hình (vd "Đã nhận Task"), hiện tình trạng tự động Quá deadline / Quá hạn N ngày bên dưới.
    // `=== true` (tường minh): status thiếu cột thì giữ nhãn cấu hình như cũ.
    const expired = st?.isOverdueTracked === true && !st?.isDoneState && isPastPeriodEnd(task);
    const label = st?.stateLabel?.trim();
    if (label && !expired) return { label, color: st?.stateColor || st?.color || 'default', configured: true, doneAt };
    if (st?.isDoneState) return { label: 'Đã xong', color: 'success', configured: false, doneAt };
    if (isTaskOverdue(task) || isManualOverdueActive(task)) {
        return { label: `Quá hạn ${getOverdueDays(task)} ngày`, color: 'error', configured: false };
    }
    if (isPastPeriodEnd(task)) return { label: 'Quá deadline', color: 'warning', configured: false };
    return { label: 'Trong hạn', color: 'processing', configured: false };
}

/** "HH:mm" nếu hôm nay, ngược lại "HH:mm DD/MM". */
export const formatDoneAt = (d: dayjs.Dayjs): string => (d.isSame(dayjs(), 'day') ? d.format('HH:mm') : d.format('HH:mm DD/MM'));
