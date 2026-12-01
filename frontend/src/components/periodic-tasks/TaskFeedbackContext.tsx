'use client';

import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import type { PeriodicTask } from '@/lib/api/periodic-tasks.api';
import { TaskFeedbackModal } from './TaskFeedbackModal';

/** Số feedback GẦN NHẤT hiện ở cột FEEDBACK (bộ lọc trên thanh công cụ trang Công việc). BE trả tối đa 5. */
export const FEEDBACK_LIMIT_OPTIONS = [1, 2, 3, 5] as const;
export const DEFAULT_FEEDBACK_LIMIT = 2;

export const TaskFeedbackLimitContext = createContext<number>(DEFAULT_FEEDBACK_LIMIT);

export const useTaskFeedbackLimit = () => useContext(TaskFeedbackLimitContext);

type FeedbackTask = Pick<PeriodicTask, 'id' | 'title'>;

/** Hàm mở Modal Feedback dùng chung của trang (null = không có Provider -> ô tự giữ Modal riêng). */
const TaskFeedbackOpenContext = createContext<((task: FeedbackTask) => void) | null>(null);

export const useOpenTaskFeedback = () => useContext(TaskFeedbackOpenContext);

/**
 * Giữ Modal Feedback ở CẤP TRANG thay vì trong từng ô của bảng.
 * ⚠️ FIX BUG "bấm Lưu/Gửi thì Modal tự tắt": gửi/sửa feedback làm tải lại danh sách Task -> view đang "loading" thay bảng
 * bằng khung chờ -> ô FEEDBACK (nơi trước đây giữ state `open` + Modal) bị unmount -> Modal mất theo. Đặt Modal ở đây
 * (ngoài bảng) nên danh sách tải lại bao nhiêu lần Modal vẫn mở.
 */
export function TaskFeedbackProvider({ limit, children }: { limit: number; children: ReactNode }) {
    const [task, setTask] = useState<FeedbackTask | null>(null);
    const open = useCallback((t: FeedbackTask) => setTask({ id: t.id, title: t.title }), []);
    const opener = useMemo(() => open, [open]);
    return (
        <TaskFeedbackLimitContext.Provider value={limit}>
            <TaskFeedbackOpenContext.Provider value={opener}>
                {children}
                {task && <TaskFeedbackModal task={task} open onClose={() => setTask(null)} />}
            </TaskFeedbackOpenContext.Provider>
        </TaskFeedbackLimitContext.Provider>
    );
}
