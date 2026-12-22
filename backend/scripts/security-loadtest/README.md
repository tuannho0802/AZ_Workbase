# Công cụ kiểm thử dồn dập (CHỈ chạy local)

Dùng để tái hiện các lỗi trong báo cáo bảo mật (SECURITY-BF-01, SECURITY-RL-02) trên backend chạy **local** với DB tạm.
Mỗi script tự thoát nếu URL không phải `localhost`/`127.0.0.1` - **không** dùng lên server thật/domain triển khai.

Chuẩn bị: MySQL tạm (vd `docker run -e MYSQL_ROOT_PASSWORD=root -e MYSQL_DATABASE=azw -p 3306:3306 mysql:8.0`),
`npm run db:local-bootstrap`, tạo 1 user `admin@azworkbase.com` / `Password@123`, `npm run build && node dist/src/main.js`.

- `node scripts/security-loadtest/race-guess.mjs http://127.0.0.1:3001/api 9 198.51.100.1`
  Bắn 9 mật khẩu SONG SONG (8 sai + 1 đúng ở cuối). Ngưỡng khoá mặc định 5 -> mật khẩu đúng KHÔNG được đăng nhập.
  (Tham số 3 = X-Forwarded-For giả lập IP qua `trust proxy: 1`; xoá `login_ip_blocks` + reset `failed_login_attempts` giữa các lần.)
- `node scripts/security-loadtest/flood-impact.mjs http://127.0.0.1:3001/api 800`
  800 request login dồn dập từ 1 IP, đo thời gian 1 người dùng thật (IP khác) đăng nhập trong lúc đó.

Kết quả mong đợi trên code đã vá (commit 2d6f74e, đo trong báo cáo bảo mật):
- `race-guess`: N=9 và N=20 -> mật khẩu đúng bị chặn `429 LOGIN_LOCKED` (bản gốc: đăng nhập được). N ≤ 5 vẫn đăng nhập bình thường.
- `flood-impact`: từ request thứ 31 trong 1 phút từ cùng 1 IP trả `429 RATE_LIMITED` (`ThrottlerDirectIpGuard`, 30 lần/phút/IP);
  người dùng thật ở IP khác đăng nhập khoảng 1,1–1,2 giây (bản gốc 2,8–3,1 giây). Con số phụ thuộc máy, chỉ dùng để so sánh trước/sau.
