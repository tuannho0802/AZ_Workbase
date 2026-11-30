# Bot Báo cáo KPI Fanpage

Bot chạy trên máy văn phòng, dùng trình duyệt đã đăng nhập **tài khoản FB A** (tài khoản theo dõi các Page) để đọc mỗi Page Facebook trong module Fanpage của AZWorkbase: số clip, lượt xem, lượt thích, bình luận, follower, theo khung **9:00 hôm trước đến 9:00 hôm sau** (giờ VN). Sau đó gửi lên trang **Báo cáo KPI Fanpage** qua API `POST /fanpage-kpi-bot/ingest`.

- Không cần Claude API, không tốn phí.
- Bot không biết mật khẩu Facebook: bạn tự đăng nhập 1 lần, bot giữ phiên trong thư mục `profile/`.
- Mỗi ngày chỉ gửi 1 lần. Máy tắt mấy ngày thì lần chạy sau tự quét bù (tối đa `MAX_CATCHUP_DAYS` ngày).

## Cài đặt (1 lần)

Cần Node.js 20 trở lên.

```bash
cd bot-kpi-fanpage
npm install
npm run setup          # tải trình duyệt Chromium cho bot
copy .env.example .env # Mac/Linux: cp .env.example .env
```

Mở `.env`, điền `AZ_API_URL` và `FANPAGE_KPI_BOT_SECRET` (giống hệt mã đặt ở backend).

```bash
npm run login          # mở trình duyệt của bot -> tự đăng nhập FB A -> đóng cửa sổ
npm run dry-run        # quét thử, chỉ in kết quả, KHÔNG gửi lên web
npm run now            # quét và gửi ngay
```

Quét thử 1 Page mà không cần web (chỉ in kết quả):

```bash
npm run scan-page -- "https://www.facebook.com/profile.php?id=..."             # ngày KPI hôm qua
npm run scan-page -- "https://www.facebook.com/profile.php?id=..." 2026-11-29  # đúng 1 ngày KPI
npm run scan-page -- "https://www.facebook.com/profile.php?id=..." today       # từ 9:00 hôm nay tới giờ
```

Cho bot tự chạy khi mở máy và lúc 9:00: chuột phải `cai-dat-tu-chay.ps1` > **Run with PowerShell**.

## Bot đọc số liệu thế nào

1. Lấy danh sách Page Facebook (chưa lưu trữ) từ web: `GET /fanpage-kpi-bot/pages`.
2. Mở tab Video của từng Page: lấy link video, số view (Facebook làm tròn, vd "1,8K") và số follower.
3. Mở từng video: lấy giờ đăng chính xác tới giây, lượt thích, bình luận. Dừng khi gặp 3 video liên tiếp cũ hơn khung cần quét.
4. Chia clip theo ngày KPI và gửi lên web. Gửi lại cùng ngày sẽ ghi đè, không bị nhân đôi.

Nhật ký mỗi lần chạy nằm ở `data/logs/`.

## Lưu ý

- Bot mở trình duyệt có cửa sổ (HEADLESS=false) và nghỉ vài giây giữa các trang cho giống người dùng thật.
- Nếu Facebook đăng xuất tài khoản, nhật ký sẽ báo "chưa đăng nhập": chạy lại `npm run login`.
- Nếu Facebook đổi giao diện làm bot đọc sai, xem `src/facebook.mjs`.
