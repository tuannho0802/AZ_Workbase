// v1.2.0 - CỬA SỔ CONSOLE LỖI KHÔNG ĐƯỢC LÀM SẬP BOT.
// Windows Server 2012 R2 / Windows cũ: cửa sổ console đặt `chcp 65001` (UTF-8) hay làm lệnh ghi ra màn hình lỗi
// "Error: write EIO" (ảnh 11/12: cửa sổ "Dang nhap Facebook" sập ngay, Chromium đóng theo, không đăng nhập được). Lỗi ghi
// console chỉ là lỗi HIỂN THỊ -> bỏ qua, bot / cửa sổ Chromium chạy tiếp (nội dung vẫn ghi vào nhật ký bot).
// Import file này TRƯỚC mọi module khác ở các điểm chạy (login.mjs, check.mjs, agent.mjs, index.mjs).
const ignore = () => {};
for (const s of [process.stdout, process.stderr]) {
  if (s && typeof s.on === 'function') s.on('error', ignore);
}
export const consoleGuarded = true;
