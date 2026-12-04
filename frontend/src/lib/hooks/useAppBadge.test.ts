import { describe, expect, it, vi } from 'vitest';
import { syncAppBadge } from './useAppBadge';

describe('syncAppBadge', () => {
  it('đặt / xoá / giới hạn 999 / không hỗ trợ thì thôi', () => {
    const nav = { setAppBadge: vi.fn(() => Promise.resolve()), clearAppBadge: vi.fn(() => Promise.resolve()) } as never as Navigator;
    syncAppBadge(5, nav);
    syncAppBadge(0, nav);
    syncAppBadge(5000, nav);
    expect((nav as unknown as { setAppBadge: ReturnType<typeof vi.fn> }).setAppBadge.mock.calls).toEqual([[5], [999]]);
    expect((nav as unknown as { clearAppBadge: ReturnType<typeof vi.fn> }).clearAppBadge).toHaveBeenCalledTimes(1);
    expect(() => syncAppBadge(3, {} as Navigator)).not.toThrow();
    expect(() => syncAppBadge(3, undefined)).not.toThrow();
  });

  it('lỗi từ trình duyệt không làm hỏng app', async () => {
    const nav = { setAppBadge: vi.fn(() => Promise.reject(new Error('x'))) } as never as Navigator;
    expect(() => syncAppBadge(1, nav)).not.toThrow();
    await new Promise((r) => setTimeout(r, 0));
  });
});
