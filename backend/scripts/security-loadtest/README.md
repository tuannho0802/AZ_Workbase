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
