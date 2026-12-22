/**
 * Đăng xuất rồi mới chuyển trang (rà soát A4 - "đăng xuất khi request còn đang chạy").
 *
 * Lỗi cũ: nút "Đăng xuất" ở layout gọi `logout()` (async: gỡ push tối đa 2.5s -> POST /auth/logout -> xoá token ở
 * localStorage + cookie `azw-session`) nhưng KHÔNG chờ, gán `window.location.href = '/login'` ngay. Trang /login tải
 * xong là trang cũ bị huỷ cùng mọi promise đang chờ -> bước xoá token/cookie (nằm ở `finally`, sau 2 lần await) có thể
 * KHÔNG BAO GIỜ chạy: phiên ở BE không bị thu hồi, token vẫn nằm trong localStorage, mở lại "/" là vào thẳng tài
 * khoản cũ (nguy hiểm trên máy dùng chung). Bấm "Đăng xuất" 2 lần còn chạy `logout()` 2 lần song song.
 *
 * Ở đây: chờ `logout()` xong (dù lỗi) rồi mới chuyển trang; lần bấm thứ 2 khi đang đăng xuất bị bỏ qua.
 */
let inFlight: Promise<void> | null = null;

export function logoutThenRedirect(
  logout: () => Promise<void>,
  redirect: () => void = () => {
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- cố ý tải lại toàn trang: xoá sạch state/cache RAM của phiên cũ
    window.location.href = '/login';
  },
): Promise<void> {
  if (inFlight) return inFlight;
  inFlight = (async () => {
    try {
      await logout();
    } catch {
      // logout() đã tự nuốt lỗi mạng; phòng hờ - vẫn phải rời trang.
    } finally {
      inFlight = null;
      redirect();
    }
  })();
  return inFlight;
}
