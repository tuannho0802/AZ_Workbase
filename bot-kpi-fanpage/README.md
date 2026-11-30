# Bot Báo cáo KPI Fanpage

Bot chạy trên **1 máy Windows có giao diện** (máy văn phòng), dùng trình duyệt đã đăng nhập **tài khoản FB A** (tài khoản theo dõi các Page) để đọc mỗi Page Facebook trong module Fanpage của AZWorkbase: số clip, lượt xem, lượt thích, bình luận, follower, theo khung **9:00 hôm trước đến 9:00 hôm sau** (giờ VN). Số liệu gửi lên trang **Báo cáo KPI Fanpage** qua API của backend.

- Không cần Claude API, không tốn phí.
- Bot không biết mật khẩu Facebook: bạn tự đăng nhập 1 lần, bot giữ phiên trong thư mục `profile/`.
- Gửi lại cùng ngày sẽ ghi đè, không nhân đôi. Máy tắt mấy ngày thì lần chạy sau tự quét bù (tối đa `MAX_CATCHUP_DAYS` ngày).

## Vì sao bot KHÔNG chạy trên Vercel

Backend và frontend chạy trên Vercel (serverless). Vercel không giữ được trình duyệt đã đăng nhập Facebook, mỗi lần gọi bị giới hạn vài phút, và Facebook chặn đăng nhập từ IP máy chủ. Vì vậy bot chạy ở máy văn phòng và **chủ động gọi ra** backend:

```
Máy văn phòng (Windows, Chromium đã đăng nhập FB A)
   agent  ──heartbeat mỗi 60s──────────────▶  BACKEND Vercel  /api/fanpage-kpi-bot/*   (header x-bot-secret)
   agent  ◀──trả lệnh "Quét ngay" (nếu có)──  BACKEND
   agent  ──số liệu từng ngày KPI (ingest)──▶  BACKEND ──▶ MySQL
                                                  ▲
FRONTEND Vercel: trang Báo cáo KPI Fanpage ───────┘  (thẻ "Bot quét Facebook": Online/Offline, Quét ngay, lịch sử)
```

## Cài lên VPS chạy 24/7 (bộ cài .exe) — khuyên dùng

Một file **`AZBotKpiFanpage-Setup.exe`** (tải ở GitHub Releases, tag `bot-v<phiên bản>`, hoặc Artifacts của workflow *Bot KPI Fanpage - bo cai Windows*).
Chạy được trên **Windows Server 2012 R2 trở lên** (và Windows 8.1/10/11). VPS **không cần cài Node.js, Git hay Chrome**.

1. RDP vào VPS, chạy `AZBotKpiFanpage-Setup.exe` (SmartScreen báo "Unknown publisher" vì chưa ký số: More info > Run anyway).
2. Nhập **địa chỉ API backend** (`https://<backend>/api`) và **mã bí mật bot** (giống `FANPAGE_KPI_BOT_SECRET` trên Vercel).
3. Trang cuối để nguyên ô **Đăng nhập Facebook ngay** > Finish. Cửa sổ trình duyệt mở ra, đăng nhập tài khoản theo dõi các Page; bot tự lưu và đóng cửa sổ.
4. Mở web > Báo cáo KPI Fanpage: thẻ Bot hiện **Online**. Xong: có thể đăng xuất RDP, bot vẫn chạy.

Bộ cài làm gì:
- Chép bot vào `C:\Program Files\AZBotKpiFanpage` (kèm `node.exe` và Chromium). Windows 8.1 / Server 2012 R2 tự nhận **Chromium 109** (bản cuối chạy được trên hệ điều hành này), Windows mới dùng Chromium mới.
- Tạo tác vụ **AZ Bot KPI Fanpage** chạy bằng **SYSTEM lúc khởi động máy** (không cần ai đăng nhập RDP), chạy ẩn, lỗi thì tự bật lại.
- Dữ liệu ở `C:\ProgramData\AZBotKpiFanpage` (chỉ SYSTEM + Administrators đọc được): `bot.env` (cấu hình), `fb-session.json` (phiên đăng nhập Facebook), `logs\`. Nâng cấp / gỡ cài đặt **không** xoá thư mục này.

Start Menu > **AZ Bot KPI Fanpage**: *Dang nhap Facebook* (khi web báo Facebook đăng xuất), *Kiem tra ket noi*, *Sua cau hinh*, *Xem log*, *Go cai dat*.
Nâng cấp: chạy bộ cài bản mới đè lên (giữ cấu hình + đăng nhập). Cài im lặng: `AZBotKpiFanpage-Setup.exe /VERYSILENT /APIURL=https://<backend>/api /SECRET=<mã>`.

Phát hành bản mới: tăng `version` trong `bot-kpi-fanpage/package.json`, commit lên `main` có chữ `[release-bot]` trong message. Workflow build, **cài thử thật trên Windows** (tác vụ SYSTEM phải gửi heartbeat, nâng cấp, gỡ) rồi mới tạo Release.

> Đăng nhập Facebook nên làm **ngay trên VPS** (qua RDP) để Facebook thấy đúng IP sẽ dùng khi quét. IP VPS là IP datacenter nên Facebook có thể bắt xác minh thêm ở lần đầu; xác minh xong là dùng bình thường.

## Chạy tay trên máy cá nhân (Windows)

1. Cài [Node.js](https://nodejs.org) bản LTS (20 trở lên).
2. Bấm đúp **`chay-bot.cmd`**. Lần đầu nó tự làm hết:
   - cài thư viện, tải Chromium cho bot;
   - mở Notepad để bạn điền `.env` (xem bảng dưới), lưu rồi đóng Notepad;
   - mở trình duyệt của bot để bạn đăng nhập **FB A**, xong thì đóng cửa sổ đó;
   - kiểm tra kết nối tới backend (`npm run check`), sai chỗ nào sẽ in **cách sửa**;
   - bật **agent**. Trên web, trang Báo cáo KPI Fanpage hiện **Bot: Online**.
3. Muốn tự bật mỗi khi mở máy (không cần bấm lại): chuột phải **`cai-dat-tu-chay.ps1`** > **Run with PowerShell**.

| Biến trong `.env` | Production (web thật trên Vercel) | Demo local |
|---|---|---|
| `AZ_API_URL` | `https://<domain-backend>/api` — domain **project backend** trên Vercel, KHÔNG phải domain trang web | `http://localhost:3001/api` |
| `FANPAGE_KPI_BOT_SECRET` | giống hệt biến cùng tên trên Vercel (project backend) | giống hệt trong `backend/.env.development` |

## Các lệnh

```bash
npm run check          # kiểm tra .env, kết nối backend, secret, danh sách Page, Chromium, đăng nhập
npm run check:fb       # như trên + mở Facebook (ẩn) xem phiên đăng nhập còn sống không
npm run agent          # chạy nền: Online trên web, nhận "Quét ngay", tự quét bù sau 9:00
npm run login          # đăng nhập lại FB A (khi web báo "Facebook đã đăng xuất")

npm run now            # quét 1 lần ngay (các ngày đã chốt còn thiếu) rồi thoát
npm run today          # quét 1 lần số TẠM TÍNH hôm nay (9:00 tới giờ)
npm run now -- --date 2026-11-29   # quét lại đúng 1 ngày KPI
npm run dry-run        # quét thử, chỉ in kết quả, KHÔNG gửi lên web
npm run scan-page -- "https://www.facebook.com/profile.php?id=..." [YYYY-MM-DD|today]  # thử 1 Page, không cần web
```

## Nút "Quét ngay" trên web hoạt động thế nào

1. Admin mở **Báo cáo KPI Fanpage** > thẻ **Bot quét Facebook** > chọn *Ngày đã chốt còn thiếu* / *Tạm tính hôm nay* / *Quét lại 1 ngày* > **Quét ngay**.
2. Backend lưu yêu cầu (bảng `settings`, không cần migration).
3. Lần heartbeat kế tiếp của agent (tối đa 60 giây trong giờ làm việc, 15 phút ngoài giờ) nhận yêu cầu và quét. Trong lúc quét web hiện "Đang quét Page X (3/12)".
4. Xong thì lịch sử ghi Thành công / Lỗi kèm lý do, bảng báo cáo tự làm mới.

Agent không bật (máy tắt) thì yêu cầu nằm chờ, tối đa 24 giờ.

## Bot đọc số liệu thế nào

1. Lấy danh sách Page Facebook (chưa lưu trữ) từ web: `GET /fanpage-kpi-bot/pages`.
2. Mở tab Video của từng Page: lấy link video, số view (Facebook làm tròn, vd "1,8K") và số follower.
3. Mở từng video: lấy giờ đăng chính xác tới giây, lượt thích, bình luận. Dừng khi gặp 3 video liên tiếp cũ hơn khung cần quét.
4. Chia clip theo ngày KPI và gửi lên web (`POST /fanpage-kpi-bot/ingest`).

Nhật ký mỗi lần chạy nằm ở `data/logs/`.

## Lỗi hay gặp (npm run check sẽ chỉ ra)

| Thông báo | Cách sửa |
|---|---|
| "trả về trang HTML" / "domain FRONTEND" | `AZ_API_URL` đang trỏ vào trang web. Đổi sang domain **backend** + `/api`. |
| "Deployment Protection" | Đang dùng link preview của Vercel. Dùng domain production của backend, hoặc tắt Vercel Authentication cho project backend. |
| 503 "chưa có biến môi trường FANPAGE_KPI_BOT_SECRET" | Vercel > project backend > Settings > Environment Variables > thêm biến > **Redeploy**. |
| 401 "KHÁC với giá trị trên backend" | Secret 2 bên không giống nhau. Copy lại, không thừa dấu cách. |
| 404 "Backend đang chạy bản CŨ" | Deploy lại backend bản mới nhất. |
| 500 "Database chưa có bảng" | Chạy `npm run migration:run` trong `backend/` với biến `DB_*` của production. |
| "Facebook chưa đăng nhập" | `npm run login` trên máy chạy bot. |

## Lưu ý

- Bot mở trình duyệt có cửa sổ (`HEADLESS=false`) và nghỉ vài giây giữa các trang cho giống người dùng thật.
- Nếu Facebook đổi giao diện làm bot đọc sai, xem `src/facebook.mjs`.
- Chỉ chạy **1** agent cho cả công ty (1 máy). Hai máy cùng chạy vẫn không gửi trùng số liệu, nhưng sẽ tranh nhau nhận lệnh "Quét ngay".
