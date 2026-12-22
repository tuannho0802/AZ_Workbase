import { describe, it, expect, vi } from 'vitest';
import { logoutThenRedirect } from './logout-redirect';

// Rà soát A4: chuyển trang trước khi logout() xong -> token/cookie phiên có thể không bao giờ bị xoá.
describe('logoutThenRedirect', () => {
  it('chỉ chuyển trang SAU KHI logout() hoàn tất', async () => {
    let finish!: () => void;
    const logout = vi.fn(() => new Promise<void>((r) => { finish = r; }));
    const redirect = vi.fn();
    const p = logoutThenRedirect(logout, redirect);
    await Promise.resolve();
    expect(logout).toHaveBeenCalledTimes(1);
    expect(redirect).not.toHaveBeenCalled();
    finish();
    await p;
    expect(redirect).toHaveBeenCalledTimes(1);
  });

  it('bấm "Đăng xuất" 2 lần khi đang đăng xuất -> logout() chỉ chạy 1 lần, chuyển trang 1 lần', async () => {
    let finish!: () => void;
    const logout = vi.fn(() => new Promise<void>((r) => { finish = r; }));
    const redirect = vi.fn();
    const p1 = logoutThenRedirect(logout, redirect);
    const p2 = logoutThenRedirect(logout, redirect);
    finish();
    await Promise.all([p1, p2]);
    expect(logout).toHaveBeenCalledTimes(1);
    expect(redirect).toHaveBeenCalledTimes(1);
  });

  it('logout() lỗi vẫn chuyển trang', async () => {
    const redirect = vi.fn();
    await logoutThenRedirect(() => Promise.reject(new Error('mạng')), redirect);
    expect(redirect).toHaveBeenCalledTimes(1);
  });
});
