import { App } from 'antd';
import type { PeriodicTask, UpdatePeriodicTaskPayload } from '../api/periodic-tasks.api';
import { useUpdatePeriodicTask } from './usePeriodicTasks';
import { getChecklistGuardPrompt, parseChecklistGuardError } from '../utils/statusChecklistGuard';
import { getApiErrorMessage } from '../utils/error-message.util';

/** Lưu 1 phần Task từ ô sửa nhanh. Trả `true` = đã lưu, `false` = lỗi/người dùng huỷ (ô giữ nguyên chế độ sửa). */
export type InlineTaskSave = (task: PeriodicTask, patch: UpdatePeriodicTaskPayload) => Promise<boolean>;

/**
 * useInlineTaskSave - sửa nhanh từng ô trên bảng "Xem theo Ngày" (PATCH /periodic-tasks/:id, chỉ field thay đổi).
 *
 * Dùng `mutateAsync` (promise riêng cho TỪNG lần gọi) thay vì `useGuardedUpdatePeriodicTask().mutate(cb)`: người dùng có thể
 * sửa 2 ô liên tiếp, và callback per-call của react-query chỉ chạy cho lần `mutate` CUỐI -> ô trước sẽ treo loading.
 * Vẫn giữ Guard checklist y hệt `useGuardedUpdatePeriodicTask` (BE trả 409 `CHECKLIST_GUARD` -> hỏi xác nhận -> gửi lại kèm `checklistSync`).
 */
export function useInlineTaskSave(): InlineTaskSave {
    const { message, modal } = App.useApp();
    const mutation = useUpdatePeriodicTask();

    return async function save(task, patch) {
        const run = async (data: UpdatePeriodicTaskPayload): Promise<boolean> => {
            try {
                await mutation.mutateAsync({ id: task.id, data });
                message.success('Đã lưu');
                return true;
            } catch (err) {
                const guard = parseChecklistGuardError(err);
                if (!guard) {
                    message.error(getApiErrorMessage(err, 'Lưu thất bại'));
                    return false;
                }
                const prompt = getChecklistGuardPrompt(guard, task.title);
                const confirmed = await new Promise<boolean>((resolve) =>
                    modal.confirm({
                        title: prompt.title,
                        content: prompt.content,
                        okText: prompt.okText,
                        cancelText: prompt.cancelText,
                        onOk: () => resolve(true),
                        onCancel: () => resolve(false),
                    }),
                );
                return confirmed ? run({ ...data, checklistSync: guard.sync }) : false;
            }
        };
        return run(patch);
    };
}
