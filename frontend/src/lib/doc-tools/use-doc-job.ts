'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { DocToolError, isAbortError, toUserMessage } from './errors';

export interface JobProgress {
  label: string;
  /** 0..100, null = không xác định (thanh chạy vô hạn). */
  percent: number | null;
}

export interface JobControls {
  signal: AbortSignal;
  setProgress: (p: JobProgress) => void;
}

/**
 * Điều phối 1 việc xử lý file trên trình duyệt:
 * - Bấm 2 lần / bấm khi đang chạy -> bỏ qua (không chạy chồng).
 * - Huỷ, đổi file giữa chừng, rời trang -> abort; kết quả của lượt cũ về muộn bị BỎ (không ghi đè lượt mới).
 * - Lỗi -> thông điệp tiếng Việt; huỷ không bị coi là lỗi.
 */
export function useDocJob() {
  const [running, setRunning] = useState(false);
  const [progress, setProgressState] = useState<JobProgress | null>(null);
  const [error, setError] = useState<string | null>(null);
  const controllerRef = useRef<AbortController | null>(null);
  const runIdRef = useRef(0);

  const cancel = useCallback(() => {
    controllerRef.current?.abort();
    controllerRef.current = null;
    runIdRef.current += 1;
    setRunning(false);
    setProgressState(null);
  }, []);

  /** Gọi khi người dùng đổi đầu vào: huỷ lượt đang chạy + xoá lỗi cũ. */
  const reset = useCallback(() => {
    cancel();
    setError(null);
  }, [cancel]);

  useEffect(() => () => controllerRef.current?.abort(), []);

  const run = useCallback(async <T,>(task: (ctl: JobControls) => Promise<T>): Promise<{ ok: true; value: T } | { ok: false }> => {
    if (controllerRef.current) return { ok: false }; // đang chạy -> chặn bấm chồng
    const controller = new AbortController();
    controllerRef.current = controller;
    const myId = ++runIdRef.current;
    const isCurrent = () => runIdRef.current === myId && !controller.signal.aborted;
    setRunning(true);
    setError(null);
    setProgressState({ label: 'Đang chuẩn bị…', percent: null });
    try {
      const value = await task({
        signal: controller.signal,
        setProgress: (p) => {
          if (isCurrent()) setProgressState(p);
        },
      });
      if (!isCurrent()) return { ok: false };
      return { ok: true, value };
    } catch (e) {
      if (isCurrent() && !isAbortError(e)) {
        setError(toUserMessage(e));
        // Lỗi không lường trước: ghi console để Sentry/DevTools thấy nguyên nhân thật (người dùng chỉ thấy câu tiếng Việt).
        if (!(e instanceof DocToolError)) console.error('[doc-tools]', e);
      }
      return { ok: false };
    } finally {
      if (runIdRef.current === myId) {
        controllerRef.current = null;
        setRunning(false);
        setProgressState(null);
      }
    }
  }, []);

  return { running, progress, error, setError, run, cancel, reset };
}
