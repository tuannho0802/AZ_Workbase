# Vận hành Báo cáo KPI Fanpage trên Production (Vercel) và demo prod local

## 1. Kiến trúc: cái gì chạy ở đâu

| Thành phần | Chạy ở đâu | Vì sao |
|---|---|---|
| `frontend/` (Next.js) | Vercel, project frontend | Trang Báo cáo KPI Fanpage, thẻ **Bot quét Facebook** |
| `backend/` (NestJS) | Vercel, project backend (serverless) | API `/api/fanpage-kpi/*` (Admin, JWT) và `/api/fanpage-kpi-bot/*` (bot, header `x-bot-secret`) |
| MySQL | Aiven (như hiện tại) | Bảng `fanpage_kpi_daily`, `fanpage_kpi_clips`; trạng thái bot nằm trong bảng `settings` |
| `bot-kpi-fanpage/` | **VPS Windows** (Server 2012 R2 trở lên; 1 máy hoặc nhiều máy tự chia Page từ bot v1.1.9, mục 19), cài bằng `AZBotKpiFanpage-Setup.exe`, chạy nền 24/7 bằng tác vụ SYSTEM | Cần Chromium đã đăng nhập Facebook và giữ phiên lâu dài |

Bot **không chạy được trên Vercel**: function serverless không giữ được hồ sơ trình duyệt đã đăng nhập, bị giới hạn thời gian mỗi lần gọi, và Facebook chặn đăng nhập từ IP datacenter. Vì vậy bot chạy ở máy riêng và **tự gọi ra** backend (không cần mở port, không cần IP tĩnh):

```
agent (máy văn phòng) ──heartbeat 60s──▶ backend Vercel ◀── Admin bấm "Quét ngay" trên frontend
agent ◀──────────── lệnh quét ────────── backend
agent ──── số liệu ngày KPI (ingest) ──▶ backend ──▶ MySQL ──▶ bảng báo cáo trên frontend
```

"1 click trên Prod" nghĩa là: Admin mở web production > **Báo cáo KPI Fanpage** > **Quét ngay**. Agent nhận lệnh trong tối đa 60 giây (giờ làm việc) và tự quét, web hiện tiến độ và kết quả. Ngoài ra agent tự quét bù mỗi ngày sau 9:00, không ai phải bấm gì.

## 2. Cài đặt Production (làm 1 lần)

### 2.1 Backend (Vercel, project backend)
1. Merge nhánh này vào `main` bằng commit có `[deploy]` trong message (Vercel bỏ qua build nếu thiếu `[deploy]`).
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
   (Biến đặt tay được ưu tiên hơn `.env.development`, xem `src/database/data-source.ts`.) Tính năng heartbeat / Quét ngay **không** cần migration mới; log Chi tiết lượt quét cần migration `1786513000000-CreateFanpageKpiRunDetails` (chưa chạy thì web chỉ hiện phần tóm tắt, bot vẫn chạy bình thường), lịch sử phân trang cần `1786514000000-CreateFanpageKpiBotRuns` (tự chép lịch sử đang có sang bảng mới; chưa chạy thì web tạm hiện 30 lượt gần nhất). Cron dọn log dùng chung biến `CRON_SECRET`.
5. **Deployment Protection**: bot phải gọi **domain production** của backend (vd `https://<backend>.vercel.app` hoặc domain riêng). Link preview (`...-git-xxx.vercel.app`) bị Vercel Authentication chặn, bot sẽ báo lỗi "Deployment Protection".

### 2.2 Frontend (Vercel, project frontend)
Không cần biến mới. `NEXT_PUBLIC_API_URL` vẫn là domain backend + `/api`. Sau khi deploy, trang Báo cáo KPI Fanpage có thêm thẻ **Bot quét Facebook**.

### 2.3 Bot: thử Local trước, rồi cài lên VPS 24/7 (bộ cài .exe)
1. **Thử trên máy mình (Local test)**
   - Chạy backend và frontend local (`demo-prod-local.cmd` hoặc `npm run start:dev`).
   - Chạy `AZBotKpiFanpage-Setup.exe`, chọn **Local test**. Địa chỉ API tự điền `http://localhost:3001/api`; mã bí mật lấy từ `backend/.env.development`.
   - Bấm **Thử kết nối**, cài xong thì đăng nhập Facebook.
   - Trên web local bấm **Quét ngay** để xem cửa sổ trình duyệt của bot chạy. Giao diện quản lý của bot hiện trạng thái và nhật ký.
2. **Lên VPS (Production)**
   - RDP vào VPS (Windows Server 2012 R2 trở lên), chạy cùng bộ cài, chọn **Production**.
   - Nhập `https://<domain-backend-production>/api` và mã bí mật giống `FANPAGE_KPI_BOT_SECRET` trên Vercel. Để nguyên ô **Tự chạy lại khi máy khởi động / bật lại**.
   - Đăng nhập Facebook ở trang cuối của bộ cài.
3. Web hiện **Bot: Online** là xong. Bạn có thể đăng xuất RDP; VPS reset hay tắt/bật thì bot tự chạy lại.

Ghi chú:
- Giao diện quản lý trên VPS: Desktop / Start Menu > **AZ Bot KPI Fanpage** (`http://127.0.0.1:47890`; nếu cổng này đã có chương trình khác dùng thì bot tự lấy cổng kế tiếp). Ở đây đổi được địa chỉ API, mã bí mật, toggle tự chạy, lịch quét, và bấm Quét ngay hay xem nhật ký.
- **Windows Server 2012 R2 / 8.1**:
  - Bộ cài tự cài Chromium 109, vì Chrome 110 trở đi không chạy trên hệ điều hành này.
  - Node 22 chạy với `NODE_SKIP_PLATFORM_CHECK=1` (giống OceanRelay / AZ Sentinel).
  - Chromium 109 không còn được vá bảo mật, nên nếu chọn được thì dùng VPS Server 2016 trở lên.
- **Phát hành bản mới**: tăng `version` trong `bot-kpi-fanpage/package.json`, commit có **`[release]`** rồi push. Lên `main` thì tạo thêm GitHub Release `bot-v<version>`. Bot Production **tự kiểm tra và cài đè** bản mới (mặc định 6 giờ/lần, đổi trong giao diện bot > Cập nhật phiên bản). Phiên bản đánh lại từ **1.0.0**: không tạo lại release/tag cũ có số lớn hơn (vd `bot-v1.3.9`).
- **Tắt hẳn bot**: giao diện bot > nút nguồn **Tắt bot** (hoặc Start Menu > *Tat bot*). Bot không tự chạy lại kể cả khi VPS khởi động lại; web hiện **Bot: Đã tắt**. Bật lại: Start Menu > *Bat bot*.

Chi tiết: `bot-kpi-fanpage/README.md`.

## 3. Demo prod trên máy local (1 click)

Yêu cầu: Node.js 20+, MySQL local, `backend/.env.development` đã điền `DB_*` và `FANPAGE_KPI_BOT_SECRET`.

Bấm đúp **`demo-prod-local.cmd`** ở thư mục gốc repo. Script sẽ:
1. build backend (`nest build`) và frontend (`next build`), tức đúng code sẽ chạy trên Vercel;
2. chạy migration lên DB local;
3. mở 3 cửa sổ: Backend `:3001` (`npm run start:prod`), Frontend `:3000` (`npm run start`), Bot (agent, tự tạo `.env` trỏ vào `http://localhost:3001/api` với secret lấy từ backend);
4. mở `http://localhost:3000/bao-cao-kpi-fanpage`.

Chạy lại nhanh không build: `demo-prod-local.cmd nobuild`. Muốn có dữ liệu mẫu mà chưa cần quét Facebook thật: `cd backend && npm run seed:fanpage-kpi-demo` hoặc `npm run kpi:bot-demo` (giả lập bot gửi số liệu qua API thật).

Lưu ý: demo local giữ `NODE_ENV=development` trong `.env.development` để kết nối MySQL local không cần SSL. Code chạy là bản build production.

> ⚠️ **Cần rà soát lại (22/12/2026, commit 2d6f74e):** `npm run start:prod` = `node dist/main`, nhưng `backend/tsconfig.json` không giới hạn `include` nên `nest build` biên dịch cả `backend/scripts/*.ts` và đặt file vào `dist/src/main.js` (nhật ký WORKFLOW_LOG cũng chạy `node dist/src/main`). Cần chạy thử `demo-prod-local.cmd` (hoặc `npm run build && npm run start:prod`) để xác nhận cửa sổ Backend có lên không; nếu lỗi thì sửa script `start:prod` trong `backend/package.json`.

## 4. Kiểm tra nhanh

| Kiểm tra | Cách làm | Kết quả đúng |
|---|---|---|
| Backend nhận bot | Trên máy bot: `npm run check` | Mọi mục `[OK]`, không có `[LỖI]` / `[!!]` |
| Secret đúng | `curl -H "x-bot-secret: <secret>" https://<backend>/api/fanpage-kpi-bot/ping` | `{"ok":true,...}` |
| Web thấy bot | Trang Báo cáo KPI Fanpage | Badge **Bot: Online**, "liên lạc vài giây trước" |
| 1 click | Chọn ngày ở ô chọn ngày > **Quét lại ngày dd/mm** (ngày đang diễn ra: **Quét tạm tính ngày dd/mm**) | Trong ~1 phút chuyển "Đang quét", xong có dòng Thành công trong Lịch sử chạy, bảng tự làm mới |
| Log chi tiết | Lịch sử chạy > **Chi tiết** | Có 3 tab: từng Page (OK/lỗi, clip theo ngày), số liệu trước → sau, nhật ký từng bước (cần bot bản mới 1.0.0 + migration `1786513000000-CreateFanpageKpiRunDetails`) |

## 5. Chi phí Vercel

Chỉnh trong giao diện bot > **Liên lạc với web (Poll)** (hoặc `POLL_MODE`, `POLL_SECONDS`, `POLL_SECONDS_OFFHOURS`, `SIGNAL_WAIT_SECONDS`, `SIGNAL_ALL_DAY` trong `bot.env`):

| Chế độ | Bot nhận lệnh Quét sau | Chi phí backend |
|---|---|---|
| Định kỳ (mặc định) | tối đa `POLL_SECONDS` (60 giây) | 60 giây/lần trong giờ làm việc, 15 phút/lần ngoài giờ: ~660 lượt gọi nhẹ mỗi ngày |
| Chờ tín hiệu | gần như ngay (≤ 2 giây) | function backend chạy gần như liên tục trong giờ làm việc (mỗi lần giữ tối đa `SIGNAL_WAIT_SECONDS` giây, đọc `settings` 2 giây/lần). Vercel Hobby có thể cắt kết nối sớm: bot tự giảm thời gian chờ |
| Tắt liên lạc | không nhận (web hiện Offline) | 0, chỉ gọi khi tự quét theo lịch |
 Thẻ Bot trên web tự làm mới 60 giây/lần (10 giây khi đang quét) và dừng khi tab bị ẩn.

## 6. API mới

| Method | Đường dẫn | Ai gọi | Việc |
|---|---|---|---|
| GET | `/api/fanpage-kpi-bot/ping` | bot | Kiểm tra secret, không chạm DB |
| POST | `/api/fanpage-kpi-bot/heartbeat` | bot | Báo Online; trả `job` nếu Admin đã bấm Quét ngay (`claim:false` để chỉ báo Online; `status:"stopped"` = bot vừa tắt bằng nút nguồn) |
| POST | `/api/fanpage-kpi-bot/wait` | bot | Chờ tín hiệu (long-poll): như heartbeat nhưng giữ kết nối tối đa `waitSeconds` (5-55) giây, có yêu cầu Quét là trả `job` ngay |
| POST | `/api/fanpage-kpi-bot/runs` | bot | Ghi lượt quét tự chạy (lịch / chạy tay). Từ 2d6f74e nhận `requestKey` tuỳ chọn: gửi lại cùng mã (sau timeout) trả lại lượt cũ, không tạo lượt trùng |
| POST | `/api/fanpage-kpi-bot/runs/:id/finish` | bot | Báo kết quả lượt quét (bot bản mới 1.0.0 gửi kèm `pages` từng Page + `logs` nhật ký). Từ 2d6f74e: báo lại lần 2 cho cùng lượt trả `{ ok: true, duplicate: true }`, không xử lý lại |
| POST | `/api/fanpage-kpi-bot/ingest` | bot | Gửi số liệu 1 ngày KPI; kèm `runId` thì số liệu trước → sau được ghi vào Chi tiết lượt quét. Clip có `shares` (chia sẻ, bot ≥ 1.1.0). `mode: "merge"` = quét bù: chỉ cập nhật / thêm clip gửi lên, không xoá clip khác |
| GET | `/api/fanpage-kpi-bot/backfill-targets?date=` | bot | Quét bù số liệu 1 ngày: các reel cần đọc lại (clip của ngày + bài đăng có link reel), `missing` = số mục thiếu số tương tác |
| POST | `/api/fanpage-kpi-bot/post-metrics` | bot | Quét bù: ghi lượt xem / cảm xúc / bình luận / chia sẻ cho bài đăng ngoài khung giờ ngày KPI |
| GET | `/api/fanpage-kpi/bot` | Admin | Trạng thái bot + yêu cầu đang chờ + 30 lượt chạy gần nhất |
| GET | `/api/fanpage-kpi/bot/runs/:id` | Admin | Chi tiết 1 lượt quét (bảng `fanpage_kpi_run_details`, giữ 90 ngày) |
| GET | `/api/fanpage-kpi/bot/runs?page=1&limit=20` | Admin (view) | Lịch sử lượt quét, mới nhất trước, phân trang (mặc định 20/trang) + cài đặt giữ log |
| DELETE | `/api/fanpage-kpi/bot/runs/:id` | Admin (manage) | Xoá log 1 lượt (kèm Chi tiết) |
| DELETE | `/api/fanpage-kpi/bot/runs?olderThanDays=30` hoặc `?all=true` | Admin (manage) | Xoá log cũ hơn N ngày / tất cả (lượt đang chạy được giữ) |
| GET/PUT | `/api/fanpage-kpi/bot/run-log-settings` | Admin (view / manage) | `{ cleanupEnabled, keepDays }`: cron tự dọn (mặc định **tắt**), giữ bao nhiêu ngày (mặc định **30**) |
| GET | `/api/fanpage-kpi-cron/cleanup-runs` | Vercel Cron (`CRON_SECRET`) | Hằng ngày 03:30 VN: xoá log cũ hơn `keepDays` nếu đã bật cron, chưa bật thì trả `skipped: DISABLED` |
| GET | `/api/fanpage-kpi/trend?from&to&fanpageId` | Admin | Thống kê tăng trưởng theo khoảng ngày KPI (tối đa 92 ngày) |
| POST | `/api/fanpage-kpi/bot/scan` | Admin | Quét ngay: `{ mode: 'catchup' \| 'today' \| 'date' \| 'backfill', date? }` (`backfill` = quét bù số liệu reel của 1 ngày) |
| DELETE | `/api/fanpage-kpi/bot/scan` | Admin | Huỷ yêu cầu đang chờ |

### Nâng cấp lên bản đọc chia sẻ + Quét bù số liệu (bot 1.1.0)
1. Deploy backend **trước**, chạy migration `AddFanpageKpiShares1786520000000` (`cd backend && npm run migration:run` với biến DB_* production): thêm `fanpage_kpi_clips.shares`, `fanpage_kpi_daily.total_shares`, đảm bảo `fanpage_posts.likes/comments/shares`.
2. Deploy frontend.
3. Phát hành bot `bot-v1.1.0` (VPS tự cập nhật). Bot cũ vẫn gửi được (không có `shares` -> web báo "thiếu số liệu").
4. Mở Báo cáo KPI Fanpage, chọn ngày có cảnh báo "còn thiếu số liệu tương tác" -> bấm **Quét bù số liệu ngày dd/mm**.

## 7. Bot v1.0.3: phiên Facebook, chặn ghi 0, sao lưu

- **Chạy migration** `CreateFanpageKpiBackups1786532000000` (bảng `fanpage_kpi_backups`) trước hoặc ngay sau khi deploy backend. Chưa chạy thì ingest vẫn hoạt động, chỉ không sao lưu được.
- Backend mới **chặn ghi 0**: bot gửi 0 clip (chế độ replace) cho ngày đang có clip -> giữ nguyên số cũ (`keptExisting` trong Chi tiết lượt quét). Bot muốn xoá thật thì gửi `allowEmpty: true`.
- Sao lưu trước mỗi lần ghi đè, giữ `FANPAGE_KPI_BACKUP_DAYS` ngày (mặc định 7). API: `GET /fanpage-kpi/backups?date=` (view), `POST /fanpage-kpi/backups/:id/restore` (manage). Cron `cleanup-runs` dọn bản quá hạn.
- Heartbeat có thêm `facebook` (trạng thái tài khoản Facebook từ lần kiểm tra thật). Trạng thái chuyển sang hỏng / tốt lại -> thông báo `fanpage_kpi.bot_account` cho người có quyền `fanpage_kpi.manage`. Bot v1.0.3 vẫn chạy được với backend cũ (tự bỏ field này).
- Trên VPS sau khi cập nhật bot: đăng nhập VPS qua RDP, mở giao diện bot > **Mở Chromium - phiên đang dùng** (hoặc **Đăng nhập lại từ đầu**), đăng nhập / xác minh lại nếu cần, rồi thêm 1-2 **phiên dự phòng**.

## 8. Bot v1.0.5: quét theo ngày chọn trên máy bot, đồng bộ Page

- Heartbeat / wait trả thêm `pages: { count, ids, lastDates }` (ngày KPI gần nhất có số liệu từng Page); bot gửi `pageCount`. `GET /fanpage-kpi/bot` có `pagesTotal`.
- Lượt chạy có thêm chế độ `range` (quét lại khoảng ngày bấm ở giao diện bot) và `newpages` (bot tự kéo số liệu Page mới). Không cần migration.
- Bot v1.0.5 chạy được với backend cũ (bỏ `pageCount`, tự hỏi `/pages` mỗi 30 phút).
- `GET /fanpage-kpi-bot/pages` kèm `lastDate` từng Page (bot dùng khi heartbeat không kèm danh sách). Web: `GET /fanpage-kpi/pages/missing-data` (view) liệt kê Page thiếu số liệu so với ngày đã chốt mới nhất; "Quét ngay" nhận chế độ `newpages` (bot v1.0.5+).

## 9. Bot v1.0.6: lịch sáng / tối, bù từng Page theo độ phủ

- Backend: `GET /fanpage-kpi-bot/coverage?from&to&days` (Page còn thiếu ngày đã chốt trong khung [ngày chốt cũ nhất | from, ngày chốt mới nhất | to], tối đa `days`); `GET /fanpage-kpi/pages/missing-data` dùng cùng khung (60 ngày); heartbeat nhận `schedule`. Không cần migration.
- Bot: `SCHEDULE_MORNING` (09:00) / `SCHEDULE_EVENING` (18:00), `BACKFILL_MAX_DAYS` (60). Bot v1.0.6 chạy được với backend cũ (bỏ `schedule`, không có /coverage thì dùng ngày gần nhất từng Page).
- Web: ngày chưa có lượt quét nào hiện "Chưa tính".

## 10. Bot v1.0.7: theo dõi lượt quét, báo sự cố, nhắc đăng bài đúng lúc

- **Heartbeat khi đang quét**: bot báo web mỗi `RUNNING_POLL_SECONDS` giây (mặc định 30, 10-600; ô *Chu kỳ khi đang quét* trong giao diện bot) trong lúc quét, kèm mã lượt đang chạy (`activeRunId`) và tiến độ (`progress`). Rảnh thì vẫn theo chu kỳ cũ (vd 400s).
- **Lượt treo**: bot báo không còn chạy 1 lượt "Đang chạy" (tắt / khởi động lại giữa lượt) -> web đánh dấu lỗi ngay; mất liên lạc > 10 phút giữa lượt -> "Mất liên lạc với bot". Bot báo kết thúc muộn thì lấy kết quả thật.
- **Giờ quét sáng** không được sớm hơn 09:00 (ngày KPI kết thúc lúc 9:00): giao diện bot chặn, cấu hình cũ tự dời về 09:00. Backend: số liệu gửi trước khi khung ngày kết thúc luôn là tạm tính.
- **Báo sự cố bot** (thông báo `fanpage_kpi.bot_alert` cho người có quyền `fanpage_kpi.manage`): lượt lỗi, lượt có >= 3 Page lỗi (`FANPAGE_KPI_ALERT_FAILED_PAGES`), lượt bị dừng giữa chừng, lỡ lượt sáng / tối quá 30 phút, bot mất liên lạc > 30 phút (và khi liên lạc lại).
  - Báo offline cần có người gọi định kỳ: thêm 1 monitor Uptime / cron-job.org mỗi 10-15 phút gọi `GET https://<backend>/api/fanpage-kpi-cron/bot-watchdog?secret=<CRON_SECRET>` (hoặc header `x-cron-secret`). Mở trang Báo cáo KPI Fanpage cũng tự kiểm tra. Lỡ lịch được kiểm tra ngay khi bot heartbeat.
- **Nhắc "chưa đăng bài"** (fanpage.silent / weekly_at_risk): chỉ nhắc Page bot đã quét từ 17:00 hôm nay (hoặc từ giờ quét tối nếu sớm hơn); lượt quét tối xong là gửi nhắc ngay. Page chưa quét được bỏ qua (`unscannedPageIds` trong kết quả cron).
- Không cần migration. Bot v1.0.7 chạy được với backend cũ (tự bỏ các field mới); bot cũ chạy được với backend mới (không có phát hiện lượt treo ngay).
- **Dấu Page - tránh kéo bù vô nghĩa** (migration `CreateFanpageKpiPageStates`, bảng `fanpage_kpi_page_states`):
  - Page **chưa có số liệu** mà bot không thấy reel / video nào (Page mới tạo) -> bot báo `noReels`, web đánh dấu **Page mới - chưa có reel**: không tính "thiếu ngày", bot không kéo bù, lượt sáng bỏ qua; lượt tối vẫn kiểm tra lại, có reel đầu tiên là tự hết dấu. Page đã có số liệu mà không thấy video vẫn báo lỗi như cũ (link sai / Page bị ẩn).
  - Bot cuộn hết danh sách video mà không có video nào cũ hơn khung cần quét -> video cũ nhất là **reel đầu tiên** (`firstReelDate`): các ngày trước đó không gửi, không tính thiếu, không kéo bù; báo cáo ghi "Chưa có reel ngày này" và không tính vào số Page.
  - Cần chạy `npm run migration:run`. Chưa chạy migration thì mọi thứ vẫn chạy như cũ (chỉ không có dấu).
- **Web**: thanh tiến độ X/Y Page + thời gian còn lại khi bot đang quét; dưới tên Page ở báo cáo ghi giờ quét (đã chốt / tạm tính), Page chưa quét làm mờ; huy hiệu **Đang kéo bù / Kẹt / Chưa có reel** ở thẻ bot và cột Bot quét trang Fanpage; **Xuất Excel** báo cáo KPI `GET /fanpage-kpi/report/export?from&to` (quyền `fanpage_kpi.view`, tối đa 31 ngày, sheet Theo ngày + Theo Page).

## 11. Bot v1.0.8: nút Dừng quét, gom thông báo, chỉ định người nhận

- **Bot**: nút **Dừng quét** (ô Quét ngay, hiện khi đang quét): dừng trước Page kế tiếp (Page đã gửi số liệu được giữ), báo web "Đã dừng bằng tay", rồi tạm KHÔNG tự quét theo lịch / kéo bù 15 phút để cập nhật bản mới (nút **Cho tự quét lại** bỏ tạm dừng). Bản VPS tự cài bản mới ngay khi rảnh.
- **Gom thông báo**: sự cố lượt quét (lỗi / nhiều Page lỗi / dừng giữa chừng) dồn trong 10 phút thành 1 thông báo `runs_digest` (1 sự cố thì giữ nội dung cũ). Lượt dừng bằng tay không báo. Bot mất liên lạc / lỡ lịch / liên lạc lại vẫn báo ngay.
- **Người nhận**: Báo cáo KPI Fanpage > thẻ Bot > **Người nhận thông báo** (`GET/PUT /fanpage-kpi/bot/alert-recipients`, quyền `fanpage_kpi.manage`, lưu ở `settings.fanpage_kpi.alert_recipients`). Áp cho thông báo tài khoản Facebook của bot và sự cố bot. Chưa chọn ai = chỉ Admin gốc (trước đây gửi mọi người có quyền `fanpage_kpi.manage`).
- Không cần migration mới.
- **Phân loại Page thiếu số liệu** (migration `AddFanpageKpiPageStateErrors`: thêm `last_error`, `last_error_at`): `GET /fanpage-kpi/pages/missing-data` trả `category` (`gap` thiếu thật / `new_page` Page mới hoặc mọi ngày thiếu trước ngày có clip đầu tiên), `status: stuck` CHỈ khi bot báo lỗi Page đó trong 24 giờ qua (lý do = lỗi bot báo), `counts`. Page CHƯA TỪNG có clip mà bot báo "không thấy video nào" được tự đánh dấu chưa có reel (bot nào cũng dùng được). Web chỉ cảnh báo thiếu thật / kẹt, ẩn cảnh báo khi bot đang quét, chi tiết trong modal **Kiểm tra Page thiếu số liệu**.
- **0 reel không phải lỗi**: bot báo Page "không thấy video nào ở tab Reels lẫn tab Video" (bot đã kiểm tra phiên Facebook vẫn tốt) = Page không đăng reel nào trong khoảng quét (vd T7 / CN). Web tự xử lý khi nhận kết quả lượt: Page đã từng có clip -> ghi **0 clip** cho các ngày của lượt CHƯA có số liệu (ngày đã có giữ nguyên), Page OK; Page chưa từng có clip -> đánh dấu chưa có reel. Lượt chỉ "lỗi" vì các Page này thành **Thành công**, không báo sự cố, không gắn Kẹt. Không cần cập nhật bot.

## 12. Phân loại đúng (phần A)

- **Ngày áp KPI** (`config.workDays`, mặc định T2–T6): ngày khác = Ngày nghỉ, không chấm KPI, không tính vào số Page đạt / tỷ lệ đạt (báo cáo, Thống kê tăng trưởng, Excel).
- **Nghi bị ẩn** (migration `AddFanpageKpiPageSuspectHidden`: `empty_streak`, `suspect_hidden_at`): Page có clip trong 14 ngày mà bot không thấy video nào -> KHÔNG ghi 0; 2 lượt liền -> gắn nhãn, báo `page_hidden`, bỏ khỏi kéo bù (bot coi như chưa có reel: bỏ lượt sáng). Quét thấy clip -> tự bỏ nhãn.
- **Vòng đời Page** (tính tự động): Hoạt động / Đang khởi động (< 7 ngày từ reel đầu tiên, chưa chấm KPI) / Im lặng (> 7 ngày không clip) / Chưa có reel / Nghi bị ẩn; gợi ý đổi Tình trạng sang "Ngưng hoạt động". Báo cáo: `rows[].exempt` (lý do không chấm KPI ngày đó) + `rows[].lifecycle`; `GET /fanpage-kpi/pages/last-scans` kèm `lifecycles`.

## 13. Thống kê (phần B) + gọn giao diện (phần C)

- `GET /fanpage-kpi/trend` thêm `insights`: chất lượng từng Page (lượt xem trung vị / clip, tỷ lệ tương tác, view giảm >= 50% 7 ngày cuối, follower giảm >= 1%), tổng hợp theo người phụ trách / Team (team = Fanpage Team của người phụ trách) so với kỳ trước cùng độ dài, top 5 clip. Báo cáo ngày thêm `summary.finalPages / provisionalPages / unscannedPages` (độ tin cậy số liệu). Excel thêm sheet "Theo người". Không cần migration.
- Web: bộ lọc nhanh bảng báo cáo (trạng thái / người phụ trách / tìm tên), độ tin cậy số liệu dưới ô Trạng thái, cảnh báo thiếu số tương tác gọn 1 dòng (ẩn khi bot đang quét), Thống kê tăng trưởng đổi Theo Page / Theo người phụ trách / Theo Team + Top 5 clip.

## 14. Bot v1.2.0: link chia sẻ `/share/`, Tổng kết tuần, thống kê riêng Bài viết

**Không cần migration.** Thứ tự deploy: backend -> frontend -> phát hành bot `bot-v1.2.0` (VPS tự cập nhật). Bot 1.2.0 chạy được với backend cũ (không sửa được link, không có Chi tiết "cập nhật"); web gửi "Tổng kết tuần" cho bot < 1.2.0 sẽ bị chặn với lời nhắn cập nhật bot.

### 14.1 Link chia sẻ Facebook (`https://www.facebook.com/share/14vxauHXcuS/?mibextid=wwXIfr`, `fb.me/...`)
- Trước đây bot ghép tab từ link này thành `/share/14vxauHXcuS/reels/` -> trang lỗi, đọc sai / 0 clip.
- Bot 1.2.0: trước khi quét 1 Page có link chia sẻ, bot MỞ link bằng Chromium đã đăng nhập, chờ Facebook chuyển hướng (kể cả chuyển bằng JS, hoặc đọc `<link rel="canonical">` / `og:url`), lấy link gốc của Page (`profile.php?id=...`, `/people/<tên>/<id>/`, `/<tên Page>`), quét bằng link đó và gọi `POST /fanpage-kpi-bot/page-url` để **web tự sửa link trong module Fanpage** (ghi Nhật ký cập nhật của Page, nguồn bot, hành động `BOT_FIX_URL`).
- Web chỉ sửa khi: link trên web VẪN là link chia sẻ bot đã đọc (người dùng chưa sửa khác), link mới là link Page Facebook hợp lệ, và không trùng Page khác (so sau khi bỏ www / m., http(s), tham số theo dõi). Trùng -> không sửa, bot vẫn quét bằng link thật và nhớ link đó (`state.json`, `shareLinks`).
- Mở link không ra Page -> Page đó báo lỗi "Link Page lỗi: ..." trong Chi tiết lượt quét, các Page khác vẫn quét. Danh sách Page cho bot nay gồm cả link `fb.me/...`.
- Chi tiết lượt quét (tab từng Page) hiện "Đã sửa link chia sẻ: cũ -> mới".

### 14.2 Tổng kết tuần
- Mặc định **23:59 Chủ nhật** (giao diện bot > Tự quét theo lịch > Tổng kết tuần: đổi thứ + giờ; bỏ trống giờ = tắt; `SCHEDULE_WEEKLY_DAY` 0 = CN ... 6 = T7, `SCHEDULE_WEEKLY` HH:MM hoặc `off`). Lỡ giờ (máy tắt / đang bận) -> chạy bù trong 36 giờ; lỗi -> 60 phút sau thử lại.
- Lượt tổng kết quét lại **T2 -> T7** của tuần, **từng Page lần lượt**, gửi `ingest` chế độ `merge`: chỉ cập nhật / thêm reel và bài viết đọc được, **không xoá, không ghi đè follower**. Mốc đặt T2-T6 -> tổng kết tuần vừa xong; T7 / CN -> tuần đó (chỉ ngày đã bắt đầu).
- Backend so từng reel / bài viết gửi lên với số đã lưu: **mới / được cập nhật (lượt xem, cảm xúc, bình luận, chia sẻ đổi) / không đổi**, tách reel và bài viết (`ingest` trả `pages[].updates`, ghi vào Chi tiết lượt quét).
- Web: tab **Tổng kết tuần** ở Báo cáo KPI Fanpage (`GET /fanpage-kpi/weekly?date=`): từng Page theo từng ngày T2-T7, tổng cả tuần reel/video và bài viết RIÊNG (đã bỏ trùng mục nằm ở 2 ngày), cột "Cập nhật khi tổng kết", nút **Chạy tổng kết tuần này** (`POST /fanpage-kpi/bot/scan { mode: 'weekly', date? }`, quyền manage). Thẻ Bot hiện lịch tổng kết tuần.

### 14.3 Bài viết: thống kê riêng + liên kết Fanpage <-> KPI
- Báo cáo ngày: cột tách 2 nhóm **Reels / Video** (số clip, lượt xem, cảm xúc, bình luận, chia sẻ) và **Bài viết** (số bài, cảm xúc, bình luận, chia sẻ); thẻ thống kê riêng Bài viết; bung dòng ra 2 bảng riêng. API báo cáo thêm `rows[].reels / posts` và `summary.reels / posts` (các tổng cũ giữ nguyên để tương thích).
- Trang Fanpage > tab Bài đăng: bài viết bot quét nay hiện **cảm xúc / bình luận / chia sẻ đúng số bên KPI** (trước để trống) + link **Xem trong Báo cáo KPI** mở đúng ngày KPI + Page (người có `fanpage_kpi.view`).
- Bỏ trùng bài viết nằm ở 2 ngày KPI (giờ đăng đọc lệch giữa 2 lần quét) ở mọi màn Fanpage (heatmap, Thống kê, tab Bài đăng, xếp hạng, export): giữ bản ở ngày KPI muộn hơn.

| Method | Đường dẫn | Ai gọi | Việc |
|---|---|---|---|
| POST | `/api/fanpage-kpi-bot/page-url` | bot | Sửa link chia sẻ của Page thành link Page thật `{ fanpageId, from, url }` -> `{ updated, reason?: changed \| not_share \| duplicate }` |
| GET | `/api/fanpage-kpi/weekly?date=` | Admin (view) | Tổng kết tuần T2-T7 của tuần chứa `date` |
| POST | `/api/fanpage-kpi/bot/scan` | Admin (manage) | thêm `mode: 'weekly'` (bot v1.2.0+) |

## 15. Bot v1.1.5: quét nhanh + chịu lỗi (nhật ký 10/12: 37 Page chạy > 3 tiếng)

**Không migration, không đổi API.** Backend chỉ sửa 1 chỗ: Tổng kết tuần bị chặn nhầm với bot < 1.2.0 trong khi tính năng phát hành ở **bot 1.1.4** -> nay nhận bot từ 1.1.4. Deploy backend (không bắt buộc cho bot) -> phát hành bot `bot-v1.1.5` (VPS tự cập nhật).

Nguyên nhân chậm (nhật ký 10/12/2026): mở trang chờ DOMContentLoaded tối đa 60 giây (Facebook hay không tới -> "Timeout 60000ms exceeded", không thử lại); `page.route` chặn ảnh làm mất cache trình duyệt (mỗi lần mở trang tải lại vài MB JS); mỗi lần mở reel / bài lỗi tốn thêm 60 giây; tab Video đa số trùng reel đã đọc; nghỉ cứng 30 giây / Page. Chi tiết cách sửa + biến cấu hình mới (`NAV_TIMEOUT_SECONDS`, `PAGE_BUDGET_SECONDS`, `VIDEO_TAB`, `TAB_RECYCLE_PAGES`): xem README của bot, mục "Quét nhanh + chịu lỗi".

Gợi ý sau khi cập nhật: giao diện bot > Cài đặt > "Nghỉ giữa 2 Page" đặt 15 giây (máy đã cài giữ số cũ 30 trong `bot.env`).

### 15.1 Kiểm tra kết nối bot <-> backend + chặn dữ liệu sai (10/12/2026)
- Đã chạy bot 1.1.5 (code thật `api.mjs` + `runScan` / `runBackfill`, chỉ phần đọc Facebook là giả) với backend + MariaDB local: ping, heartbeat, wait, listPages, coverage, follower-watch, startRun (8 chế độ), ingest (ghi đè + cập nhật + bài viết + shares + runId), followers, page-url (sửa link chia sẻ), backfill-targets, post-metrics, runs/finish (Chi tiết + nhật ký) đều OK; Tổng kết tuần chạy lại báo đúng "không đổi".
- Backend chặn thêm (400 kèm lý do, `fanpage-kpi-bot-guards.ts`): ingest cho Page **không phải Facebook** (trước đây tạo dòng 0 clip), **1 Page 2 lần** trong 1 lần gửi, **quét bù ngày chưa bắt đầu**, coverage **from > to**. Không chặn theo tình trạng Page (Page vừa đổi "Ngưng hoạt động" giữa lượt vẫn nhận, tránh làm lượt quét báo lỗi).
- Bot: `npm run check` mục 3b kiểm tra đủ API (không ghi dữ liệu). Thêm test lỗi kết nối: 400 không thử lại, 502/503/504 thử 3 lần, backend tắt (ECONNREFUSED), backend treo (quá thời gian), 200 không phải JSON, backend cũ thiếu `kind` / `shares` (chế độ cập nhật không hạ cấp), heartbeat bỏ field mới và nhớ lại, báo TẮT về `idle`, page-url 404, huỷ chờ tín hiệu.

## 16. Bot v1.1.6: quét song song, giờ sáng tự do, Tổng kết tuần trên giao diện bot

**Không migration, không đổi API backend.** Frontend: nút Tổng kết tuần đổi tên "Quét tổng kết tuần (bổ sung)". Phát hành bot `bot-v1.1.6`.
- Đã kiểm với backend thật (local): 2-3 tab gửi song song, 3 lượt Tổng kết tuần chạy cùng lúc (9 lần gửi đồng thời) - không khoá chết, "Chi tiết" lượt quét đủ mọi Page (backend khoá dòng chi tiết khi ghi).
- Cấu hình mới: `SCAN_CONCURRENCY` (1-3, mặc định 2), `ENGAGEMENT_OPEN` (smart / always). Chi tiết: README bot, mục "Bản v1.1.6".

## 17. Bot v1.1.7: tăng tốc có kiểm soát + chống mất / rối dữ liệu

**Không migration, không đổi API / backend / frontend.** Chỉ phát hành bot `bot-v1.1.7`. Không thêm biến cấu hình (dùng `SCAN_CONCURRENCY`, `PAGE_DELAY_SECONDS` sẵn có).
- Điều tốc AIMD khi Facebook chặn tạm / mở trang quá hạn; chống mất clip ở lượt tự động; Page lâu nhất chạy trước; gửi lại khi DB khoá chết. Chi tiết: README bot, mục "Bản v1.1.7".
- Đã chạy với backend + DB thật: lượt tạm tính 2 tab, lượt sau Facebook trả thiếu 1 reel / Page -> web vẫn giữ đủ reel, follower vẫn cập nhật.

## 18. Bot v1.1.8: bỏ tải lại trang vô ích

**Chỉ phát hành bot** `bot-v1.1.8` (không đổi backend / frontend, không migration). Nguyên nhân Page mất 3-10 phút (nhật ký 11/12/2026): điều kiện "trang đã có nội dung" chỉ nhìn chữ -> tab Reels / Video (lưới ảnh) bị coi là chưa tải -> chờ 12 giây + tải lại 2-5 lần / Page. Thêm: trình duyệt chết giữa lượt -> mở lại + quét lại Page dở (trước: 33 Page lỗi liền); reel không xếp mới -> cũ không làm dừng đọc sớm; số tab tối đa theo RAM máy (VPS 2 GB -> 1 tab). Chi tiết: README bot, mục "Bản v1.1.8".

## 19. Bot v1.1.9: chạy nhiều VPS (tự chia Page), tên máy, bỏ giới hạn RAM

**Cần deploy cả 3 + migration** (theo thứ tự):
1. **Migration** `CreateFanpageKpiBotAgents1786541000000` (`npm run migration:run` trong `backend/`): tạo bảng `fanpage_kpi_bot_agents` (máy + tên), `fanpage_kpi_bot_page_agents` (Page gán tay cho máy), thêm cột `fanpage_kpi_bot_runs.agent_id`. Idempotent, có `down`.
2. **Backend**: trạng thái bot theo TỪNG máy (heartbeat, lượt chạy, yêu cầu Quét, báo offline / lỡ lịch riêng từng máy - máy này không còn đánh dấu lỗi lượt của máy kia); `/fanpage-kpi-bot/pages|coverage|follower-watch?agentId=` chỉ trả phần Page của máy; API web `GET bot/agents`, `PATCH|DELETE bot/agents/:agentId`, `POST bot/agents/assign`, `POST bot/agents/rebalance`; `GET bot` kèm `fleet`.
3. **Frontend**: khung **Máy quét (VPS)** trong Báo cáo KPI Fanpage (tên sửa được, trạng thái, số Page từng máy, nút Chia đều lại / Chia tự động / Gán Page cho máy); Lịch sử chạy ghi tên máy; bỏ cảnh báo "giờ quét sáng sớm hơn 9:00".
4. **Phát hành bot** `bot-v1.1.9` -> cập nhật TỪNG VPS. Bot cũ (< 1.1.9) vẫn chạy được nhưng quét TẤT CẢ Page (không tham gia chia) - cập nhật hết các máy trước khi bật thêm VPS.

**Thêm VPS mới**: cài bot như máy đầu (cùng địa chỉ API + mã bí mật bot), đăng nhập Facebook (nên dùng tài khoản Facebook KHÁC cho mỗi VPS để giảm rủi ro bị chặn), đặt **Tên máy (VPS)** -> trong ~1 phút web thấy 2 máy và tự chia Page. Chép thư mục bot từ máy cũ cũng được (bot tự tạo mã máy mới theo tên máy Windows).

Backend mới + bot cũ / chưa migration: chạy như 1 máy (không chia). Bot mới + backend cũ: bot tự bỏ các trường mới, quét tất cả.

## 20. Bot v1.2.0: sửa cửa sổ đăng nhập sập (write EIO), nút "Lướt Facebook bằng tay"

**Chỉ phát hành bot** `bot-v1.2.0` (áp SAU v1.1.9; không đổi backend / frontend, không migration). Cửa sổ "Dang nhap Facebook" / "Mở Chromium (cửa sổ)" sập với `Error: write EIO` trên Windows Server 2012 R2 do `chcp 65001` -> bỏ trên Windows cũ + lỗi console không còn làm sập. Thêm nút **Lướt Facebook bằng tay** (Chromium phiên đang dùng trên màn hình RDP, tối đa 3 giờ); bot tạm hoãn quét trong lúc cửa sổ dùng tay mở. Sửa lượt quét nhiều tab có thể TREO mãi khi Page cuối bị Facebook chặn tạm (lỗi từ v1.1.7). Bộ cài mới ghi đè `dang-nhap-facebook.cmd` / `kiem-tra.cmd` (Start Menu) - cập nhật bằng bộ cài / tự cập nhật như thường. Chi tiết: README bot, mục "Bản v1.2.0".

## 21. v1.2.1: tự dồn Page khi 1 VPS tắt / chết

**Deploy backend + frontend, phát hành bot** `bot-v1.2.1` (áp sau v1.2.0; không migration). Máy đang làm việc = liên lạc trong 5 phút (trước 30); tắt bằng nút nguồn -> Page dồn ngay sang máy còn lại; bot hỏi lại web khi hết hàng đợi và quét nốt Page vừa được dồn; lệnh "Quét" của máy đã ngừng được máy còn sống nhận thay; sửa dòng "bot cũ · Đã tắt" ma (lệnh báo tắt thiếu mã máy). Chi tiết: README bot, mục "Bản v1.2.1".

## 22. v1.2.1: không quét bừa, phiên hỏng dồn Page, hỏi trước khi quét lại, thông báo hàng loạt

**Deploy backend + frontend, phát hành bot** `bot-v1.2.1` (trên `bot-v1.2.0` đang chạy - đã gồm mục 21; không migration).
- Backend: `GET /fanpage-kpi-bot/final-status?dates=` (bot), `GET /fanpage-kpi/bot/scan-preview?date=` (web), `POST /fanpage-kpi/bot/scan` nhận `write` (replace / merge / missing, cần bot v1.2.1 - bot cũ bị từ chối rõ ràng); máy có phiên Facebook hỏng không được chia Page; `POST /notifications/bulk` (`action` read / hide / restore / purge, `ids` hoặc `all` + `category`; purge chỉ mục đã ẩn).
- Frontend: hộp "Quét lại ngày" (Chỉ Page thiếu / Bổ sung / Ghi đè); Máy quét hiện phiên hỏng; trang Thông báo: chọn nhiều / chọn tất cả, Đánh dấu đã đọc, Ẩn, Khôi phục, Xoá vĩnh viễn, **Xoá tất cả** (tab thường: chuyển sang Đã ẩn; tab Đã ẩn: xoá vĩnh viễn).
- Bot: hỏi web Page đã chốt đủ trước khi quét; hộp hỏi khi "Quét ngày đã chọn" có số liệu.

## 23. Bot v1.2.2: đăng nhập Facebook bằng Chromium thường

**Chỉ phát hành bot** `bot-v1.2.2` (áp sau v1.2.1; không đổi backend / frontend, không migration). Cửa sổ đăng nhập / xác minh / lướt tay giờ là chrome.exe của bot mở như mở tay (không điều khiển tự động) với hồ sơ riêng lưu lại (`C:\ProgramData\AZBotKpiFanpage\chrome-profiles\`) -> hết lỗi "Invalid request" ở bước xác minh 2 lớp. Đăng nhập xong ĐÓNG cửa sổ để bot lưu phiên. Chuyển VPS: hồ sơ Chromium bị Windows mã hoá theo máy + tài khoản Windows nên KHÔNG chép sang máy khác được - chỉ cần `fb-session.json` (bot tự chép phiên vào hồ sơ mới ở lần mở đầu).

## 24. Bot v1.2.2 (14/12): sửa cảnh báo sai tên Page "(20+)"

**Chỉ phát hành bot** `bot-v1.2.2` (trên `main` đang là bot 1.2.1; không đổi backend / frontend, không migration). Tiêu đề tab "(20+) Facebook" (tài khoản có 20+ thông báo) bị lấy làm tên Page -> cảnh báo "trỏ nhầm Page" ở mọi Page; nhật ký bài viết gọn hơn khi đọc bài từ dữ liệu trang.

## 25. Bot v1.2.3 (22/12): trình duyệt sập / treo không làm hỏng cả lượt

**Chỉ phát hành bot** `bot-v1.2.3` (áp sau v1.2.2; không đổi backend / frontend, không migration). Trình duyệt sập -> giảm tab, tạm bỏ qua Page gây sập (2 lần) / treo quá giờ rồi quét tiếp; Page bị bỏ qua được quét bù riêng bằng 1 tab sau 15 / 30 / 45 phút (tối đa 3 lần); lượt lịch chỉ lỗi vì Page đã bỏ qua thì không chạy lại cả lượt. Máy VPS 2 GB RAM nên để **1 tab** (bỏ `SCAN_IGNORE_RAM`) nếu vẫn sập thường xuyên.

## 26. Đợt rà soát 22/12 (commit 2d6f74e): chống gửi lặp bot <-> backend

> ⚠️ **Cần rà soát lại (22/12/2026, commit 2d6f74e):** phần bot (`bot-kpi-fanpage/src/api.mjs`, gửi `requestKey`) đã nằm trong code nhưng `bot-kpi-fanpage/package.json` vẫn là `1.2.3` và commit không có `[release]` -> VPS chưa nhận. Cần chủ dự án quyết tăng version (vd `1.2.4`) + commit `[release]` để phát hành.

**Không migration, không đổi giao diện.** Backend đã deploy cùng commit 2d6f74e (`[deploy]`), tương thích bot cũ.
- **Gửi số liệu cùng Page song song** (bot timeout rồi gửi lại, hoặc 2 máy cùng gửi): `ingest` khoá dòng `fanpages` của các Page trong lần gửi (`SELECT ... FOR UPDATE`) trước khi đọc -> các lần gửi cùng Page chạy lần lượt, không còn lỗi trùng khoá (500) hay tạo trùng bài đăng bên module Fanpage. Page khác nhau vẫn song song.
- **Báo kết thúc lượt 2 lần** (`POST /fanpage-kpi-bot/runs/:id/finish`): lần sau trả `duplicate: true`, không xử lý lại -> hết gắn nhầm "Nghi bị ẩn" và thông báo sự cố lặp. Xử lý lỗi giữa chừng thì bot gửi lại được.
- **Bắt đầu lượt gửi lại sau timeout**: backend nhận `requestKey` (tuỳ chọn), gặp mã đã có thì trả lượt cũ -> không còn lượt mồ côi "Bot ngừng giữa chừng". Cần bot bản có `requestKey` (chưa phát hành, xem dòng trên); bot cũ vẫn chạy như trước.
- **Lượt đang chạy không bị đẩy khỏi danh sách 30 lượt gần nhất** (nhiều máy tạo nhiều lượt nhỏ): trần cứng 60, lượt treo thật vẫn được watchdog đóng.
- Module Fanpage: xoá vĩnh viễn Page qua API giờ bắt buộc Page đã lưu trữ (409 nếu chưa); xoá Page đang là Page chính của UTM dùng chung thì tự nâng Page khác lên Page chính.
- Chưa làm (cần migration + dọn dữ liệu trùng): index UNIQUE `fanpage_posts(fanpage_id, external_id)`.
