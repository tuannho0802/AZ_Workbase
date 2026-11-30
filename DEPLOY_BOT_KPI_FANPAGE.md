# Vận hành Báo cáo KPI Fanpage trên Production (Vercel) và demo prod local

## 1. Kiến trúc: cái gì chạy ở đâu

| Thành phần | Chạy ở đâu | Vì sao |
|---|---|---|
| `frontend/` (Next.js) | Vercel, project frontend | Trang Báo cáo KPI Fanpage, thẻ **Bot quét Facebook** |
| `backend/` (NestJS) | Vercel, project backend (serverless) | API `/api/fanpage-kpi/*` (Admin, JWT) và `/api/fanpage-kpi-bot/*` (bot, header `x-bot-secret`) |
| MySQL | Aiven (như hiện tại) | Bảng `fanpage_kpi_daily`, `fanpage_kpi_clips`; trạng thái bot nằm trong bảng `settings` |
| `bot-kpi-fanpage/` | **1 VPS Windows** (Server 2012 R2 trở lên), cài bằng `AZBotKpiFanpage-Setup.exe`, chạy nền 24/7 bằng tác vụ SYSTEM | Cần Chromium đã đăng nhập Facebook và giữ phiên lâu dài |

Bot **không chạy được trên Vercel**: function serverless không giữ được hồ sơ trình duyệt đã đăng nhập, bị giới hạn thời gian mỗi lần gọi, và Facebook chặn đăng nhập từ IP datacenter. Vì vậy bot chạy ở máy riêng và **tự gọi ra** backend (không cần mở port, không cần IP tĩnh):

```
agent (máy văn phòng) ──heartbeat 60s──▶ backend Vercel ◀── Admin bấm "Quét ngay" trên frontend
agent ◀──────────── lệnh quét ────────── backend
agent ──── số liệu ngày KPI (ingest) ──▶ backend ──▶ MySQL ──▶ bảng báo cáo trên frontend
```

"1 click trên Prod" nghĩa là: Admin mở web production > **Báo cáo KPI Fanpage** > **Quét ngay**. Agent nhận lệnh trong tối đa 60 giây (giờ làm việc) và tự quét, web hiện tiến độ và kết quả. Ngoài ra agent tự quét bù mỗi ngày sau 9:00, không ai phải bấm gì.

## 2. Cài đặt Production (làm 1 lần)

### 2.1 Backend (Vercel, project backend)
1. Merge nhánh này vào `main`, để Vercel tự deploy backend.
2. **Settings > Environment Variables** (Production) thêm:
   - `FANPAGE_KPI_BOT_SECRET` = chuỗi ngẫu nhiên ≥ 20 ký tự, chỉ chữ và số (ví dụ tạo bằng `openssl rand -hex 24`).
   Thiếu biến này thì API của bot trả 503 (tắt).
3. **Redeploy** (biến môi trường chỉ có hiệu lực từ lần deploy sau).
4. Database production phải có 2 bảng KPI (migration `1786500000000-CreateFanpageKpiTables`). Nếu chưa chạy, trên máy có code:
   ```powershell
   cd backend
   $env:DB_HOST="<aiven-host>"; $env:DB_PORT="<port>"; $env:DB_USERNAME="<user>"; $env:DB_PASSWORD="<pass>"; $env:DB_DATABASE="<db>"
   $env:DB_CA_CERT = Get-Content -Raw .\aiven-ca.pem
   npm run migration:show   # xem migration nào chưa chạy
   npm run migration:run
   ```
   (Biến đặt tay được ưu tiên hơn `.env.development`, xem `src/database/data-source.ts`.) Tính năng heartbeat / Quét ngay **không** cần migration mới.
5. **Deployment Protection**: bot phải gọi **domain production** của backend (vd `https://<backend>.vercel.app` hoặc domain riêng). Link preview (`...-git-xxx.vercel.app`) bị Vercel Authentication chặn, bot sẽ báo lỗi "Deployment Protection".

### 2.2 Frontend (Vercel, project frontend)
Không cần biến mới. `NEXT_PUBLIC_API_URL` vẫn là domain backend + `/api`. Sau khi deploy, trang Báo cáo KPI Fanpage có thêm thẻ **Bot quét Facebook**.

### 2.3 VPS chạy bot 24/7 (bộ cài .exe)
1. Tải `AZBotKpiFanpage-Setup.exe` ở GitHub Releases (tag `bot-v...`) hoặc Artifacts của workflow **Bot KPI Fanpage - bo cai Windows**.
2. RDP vào VPS (Windows Server 2012 R2 trở lên), chạy bộ cài, nhập:
   - Địa chỉ API: `https://<domain-backend-production>/api`
   - Mã bí mật bot: giống hệt `FANPAGE_KPI_BOT_SECRET` trên Vercel
3. Trang cuối để nguyên ô **Đăng nhập Facebook ngay**, đăng nhập tài khoản theo dõi các Page trong cửa sổ hiện ra.
4. Web hiện **Bot: Online** là xong. Đăng xuất RDP, khởi động lại VPS đều không ảnh hưởng: tác vụ SYSTEM tự chạy lại.

Ghi chú:
- **Windows Server 2012 R2 / 8.1**: bộ cài tự cài Chromium 109 (Chrome 110 trở đi không chạy trên hệ điều hành này) và Node 22 chạy với `NODE_SKIP_PLATFORM_CHECK=1` (giống OceanRelay / AZ Sentinel). Server 2016 trở lên dùng Chromium mới. Chromium 109 không còn được vá bảo mật: VPS chỉ nên dùng để chạy bot, nếu được thì chọn Server 2016+.
- Đăng nhập Facebook lưu ở `C:\ProgramData\AZBotKpiFanpage\fb-session.json` (chỉ SYSTEM + Administrators đọc được). Facebook đăng xuất thì thẻ Bot trên web báo, vào VPS chạy lại *Dang nhap Facebook*.
- Phát hành bản mới: tăng `version` trong `bot-kpi-fanpage/package.json`, commit lên `main` có `[release-bot]`. Workflow **Bot KPI Fanpage - bo cai Windows** build, chạy thử cả 2 bản Chromium, **cài thật** trên Windows (tác vụ SYSTEM phải gửi heartbeat, nâng cấp giữ cấu hình, gỡ sạch tác vụ) rồi mới tạo Release `bot-v<version>`.

Chi tiết: `bot-kpi-fanpage/README.md` mục "Cài lên VPS chạy 24/7". Chạy tay trên máy cá nhân (`chay-bot.cmd`) vẫn dùng được để thử.

## 3. Demo prod trên máy local (1 click)

Yêu cầu: Node.js 20+, MySQL local, `backend/.env.development` đã điền `DB_*` và `FANPAGE_KPI_BOT_SECRET`.

Bấm đúp **`demo-prod-local.cmd`** ở thư mục gốc repo. Script sẽ:
1. build backend (`nest build`) và frontend (`next build`), tức đúng code sẽ chạy trên Vercel;
2. chạy migration lên DB local;
3. mở 3 cửa sổ: Backend `:3001` (`npm run start:prod`), Frontend `:3000` (`npm run start`), Bot (agent, tự tạo `.env` trỏ vào `http://localhost:3001/api` với secret lấy từ backend);
4. mở `http://localhost:3000/bao-cao-kpi-fanpage`.

Chạy lại nhanh không build: `demo-prod-local.cmd nobuild`. Muốn có dữ liệu mẫu mà chưa cần quét Facebook thật: `cd backend && npm run seed:fanpage-kpi-demo` hoặc `npm run kpi:bot-demo` (giả lập bot gửi số liệu qua API thật).

Lưu ý: demo local giữ `NODE_ENV=development` trong `.env.development` để kết nối MySQL local không cần SSL. Code chạy là bản build production.

## 4. Kiểm tra nhanh

| Kiểm tra | Cách làm | Kết quả đúng |
|---|---|---|
| Backend nhận bot | Trên máy bot: `npm run check` | 5 mục `[OK]` |
| Secret đúng | `curl -H "x-bot-secret: <secret>" https://<backend>/api/fanpage-kpi-bot/ping` | `{"ok":true,...}` |
| Web thấy bot | Trang Báo cáo KPI Fanpage | Badge **Bot: Online**, "liên lạc vài giây trước" |
| 1 click | Chọn "Tạm tính hôm nay" > **Quét ngay** | Trong ~1 phút chuyển "Đang quét", xong có dòng Thành công trong Lịch sử chạy, bảng tự làm mới |

## 5. Chi phí Vercel

Agent gọi heartbeat mỗi 60 giây trong giờ làm việc (T2-T6 08:45-18:45) và mỗi 15 phút ngoài giờ: khoảng 600 + 60 lượt gọi nhẹ mỗi ngày (1 câu SELECT/UPDATE dòng `settings`). Chỉnh bằng `POLL_SECONDS` / `POLL_SECONDS_OFFHOURS` trong `.env` của bot. Thẻ Bot trên web tự làm mới 60 giây/lần (10 giây khi đang quét) và dừng khi tab bị ẩn.

## 6. API mới

| Method | Đường dẫn | Ai gọi | Việc |
|---|---|---|---|
| GET | `/api/fanpage-kpi-bot/ping` | bot | Kiểm tra secret, không chạm DB |
| POST | `/api/fanpage-kpi-bot/heartbeat` | bot | Báo Online; trả `job` nếu Admin đã bấm Quét ngay (`claim:false` để chỉ báo Online) |
| POST | `/api/fanpage-kpi-bot/runs` | bot | Ghi lượt quét tự chạy (lịch / chạy tay) |
| POST | `/api/fanpage-kpi-bot/runs/:id/finish` | bot | Báo kết quả lượt quét |
| GET | `/api/fanpage-kpi/bot` | Admin | Trạng thái bot + yêu cầu đang chờ + 20 lượt chạy gần nhất |
| POST | `/api/fanpage-kpi/bot/scan` | Admin | Quét ngay: `{ mode: 'catchup' \| 'today' \| 'date', date? }` |
| DELETE | `/api/fanpage-kpi/bot/scan` | Admin | Huỷ yêu cầu đang chờ |
