'use client';

import { createContext, useContext } from 'react';

/** Số feedback GẦN NHẤT hiện ở cột FEEDBACK (bộ lọc trên thanh công cụ trang Công việc). BE trả tối đa 5. */
export const FEEDBACK_LIMIT_OPTIONS = [1, 2, 3, 5] as const;
export const DEFAULT_FEEDBACK_LIMIT = 2;

export const TaskFeedbackLimitContext = createContext<number>(DEFAULT_FEEDBACK_LIMIT);

export const useTaskFeedbackLimit = () => useContext(TaskFeedbackLimitContext);
