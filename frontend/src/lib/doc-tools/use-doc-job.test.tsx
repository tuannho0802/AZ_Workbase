import { describe, expect, it } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useDocJob } from './use-doc-job';
import { DocToolError, throwIfAborted } from './errors';

function deferred<T>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}

describe('useDocJob', () => {
  it('bấm 2 lần khi đang chạy -> lượt 2 bị bỏ qua (không chạy chồng)', async () => {
    const { result } = renderHook(() => useDocJob());
    const d = deferred<string>();
    let calls = 0;
    const task = async () => {
      calls++;
      return d.promise;
    };
    let first!: Promise<unknown>;
    let second!: Promise<unknown>;
    act(() => {
      first = result.current.run(task);
      second = result.current.run(task);
    });
    expect(calls).toBe(1);
    await expect(second).resolves.toEqual({ ok: false });
    expect(result.current.running).toBe(true);
    await act(async () => {
      d.resolve('xong');
      await first;
    });
    await expect(first).resolves.toEqual({ ok: true, value: 'xong' });
    expect(result.current.running).toBe(false);
  });

  it('huỷ giữa chừng: tín hiệu abort, không báo lỗi, kết quả về muộn bị bỏ; chạy lại được ngay', async () => {
    const { result } = renderHook(() => useDocJob());
    const d = deferred<string>();
    let seenSignal: AbortSignal | null = null;
    let first!: Promise<unknown>;
    act(() => {
      first = result.current.run(async ({ signal }) => {
        seenSignal = signal;
        const v = await d.promise;
        return v;
      });
    });
    act(() => result.current.cancel());
    expect(seenSignal!.aborted).toBe(true);
    expect(result.current.running).toBe(false);
    // Lượt mới chạy được ngay dù lượt cũ chưa xong
    let second!: Promise<unknown>;
    act(() => {
      second = result.current.run(async () => 'moi');
    });
    await act(async () => {
      d.resolve('cu-ve-muon');
      await first;
      await second;
    });
    await expect(first).resolves.toEqual({ ok: false });
    await expect(second).resolves.toEqual({ ok: true, value: 'moi' });
    expect(result.current.error).toBeNull();
  });

  it('lỗi -> thông điệp tiếng Việt; huỷ (AbortError) không tính là lỗi; reset xoá lỗi', async () => {
    const { result } = renderHook(() => useDocJob());
    await act(async () => {
      await result.current.run(async () => {
        throw new DocToolError('File hỏng.');
      });
    });
    expect(result.current.error).toBe('File hỏng.');
    await act(async () => {
      await result.current.run(async () => {
        const c = new AbortController();
        c.abort();
        throwIfAborted(c.signal);
      });
    });
    expect(result.current.error).toBeNull();
    await act(async () => {
      await result.current.run(async () => {
        throw new Error('weird internal');
      });
    });
    expect(result.current.error).toMatch(/Xử lý không thành công/);
    act(() => result.current.reset());
    expect(result.current.error).toBeNull();
  });

  it('tiến độ của lượt đã huỷ không ghi đè lượt mới', async () => {
    const { result } = renderHook(() => useDocJob());
    let oldSet!: (p: { label: string; percent: number | null }) => void;
    const d = deferred<void>();
    act(() => {
      void result.current.run(async ({ setProgress }) => {
        oldSet = setProgress;
        await d.promise;
      });
    });
    act(() => result.current.cancel());
    act(() => {
      void result.current.run(async ({ setProgress }) => {
        setProgress({ label: 'mới', percent: 10 });
        await new Promise(() => undefined);
      });
    });
    act(() => oldSet({ label: 'cũ', percent: 99 }));
    expect(result.current.progress).toEqual({ label: 'mới', percent: 10 });
  });
});
