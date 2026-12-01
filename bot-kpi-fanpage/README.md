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

## Bộ cài .exe (VPS chạy 24/7, hoặc Local để thử trước) — khuyên dùng

Một file **`AZBotKpiFanpage-Setup.exe`** (GitHub Releases tag `bot-v<phiên bản>`, hoặc Artifacts của workflow *Bot KPI Fanpage - bo cai Windows*).
Chạy được trên **Windows Server 2012 R2 trở lên** (và Windows 8.1/10/11). Không cần cài Node.js, Git hay Chrome.

### Các bước trong bộ cài
1. **Chế độ**
   - **Local test**: cài trên máy của bạn để thử trước. Bot chạy khi bạn đăng nhập Windows và **hiện cửa sổ trình duyệt** để xem bot làm gì. Địa chỉ API tự điền `http://localhost:3001/api` (backend chạy local).
   - **Production**: cài lên VPS. Bot chạy bằng tài khoản hệ thống (SYSTEM) lúc khởi động máy, không cần ai đăng nhập RDP, trình duyệt chạy ẩn.
2. **Kết nối**
   - Nhập **địa chỉ API backend** và **mã bí mật bot** (giống `FANPAGE_KPI_BOT_SECRET` trên Vercel), có nút **Thử kết nối** báo đúng/sai ngay.
   - Toggle **Tự chạy lại khi máy khởi động / bật lại** (mặc định **bật**).
   - **Cổng giao diện** mặc định 47890. Nếu cổng này đã có chương trình khác dùng, bot tự lấy cổng rảnh kế tiếp (47891, 47892…).
3. Trang cuối có 2 ô đã tick sẵn: **Mở giao diện quản lý** và **Đăng nhập Facebook ngay**. Bấm Finish rồi đăng nhập tài khoản theo dõi các Page; bot tự lưu phiên và đóng cửa sổ.

Thử Local OK thì gỡ cài đặt trên máy mình (hoặc cứ để), rồi cài bản **Production** lên VPS bằng địa chỉ backend production.

### Giao diện quản lý (sau khi cài)
Desktop / Start Menu > **AZ Bot KPI Fanpage** mở `http://127.0.0.1:<cổng>` (chỉ mở được trên chính máy đó):
- **Trạng thái**: kết nối web, Facebook đã đăng nhập chưa, bot đang rảnh hay đang quét, lịch tự quét kế tiếp, lần quét gần nhất.
- **Quét ngay**: chọn ngày còn thiếu / tạm tính hôm nay / quét lại 1 ngày. Có thêm nút **Đăng nhập Facebook** và **Kiểm tra toàn bộ**.
- **Kết nối**: sửa địa chỉ API và mã bí mật, bấm **Thử kết nối** rồi **Lưu**. Bot dùng cấu hình mới ngay, không phải khởi động lại.
- **Tùy chọn**:
  - Tự chạy lại khi máy khởi động. Ở chế độ Local, đổi toggle này sẽ hỏi quyền Administrator.
  - Tự quét theo lịch 9:00.
  - Gửi số tạm tính.
  - Hiện cửa sổ trình duyệt (chỉ chế độ Local).
- **Liên lạc với web (Poll)**: chọn cách bot nhận lệnh "Quét" từ web, chỉnh chu kỳ ngay trên giao diện:
  - **Định kỳ**: hỏi web mỗi N giây (giờ làm việc 15-3600 giây, ngoài giờ 60-21600 giây).
  - **Chờ tín hiệu từ web**: giữ 1 kết nối tới web (5-55 giây rồi nối lại), Admin bấm Quét là bot nhận gần như ngay. Mặc định chỉ trong giờ làm việc, ngoài giờ dùng chu kỳ ngoài giờ (tick "cả ngoài giờ" nếu muốn). Backend bị cắt kết nối sớm (Vercel Hobby) thì bot tự giảm thời gian chờ.
  - **Tắt liên lạc**: không hỏi web (web hiện Offline, không nhận Quét từ web), bot vẫn tự quét theo lịch.
- **Cập nhật phiên bản**: xem bản đang chạy / bản mới nhất trên GitHub Releases (tag `bot-v<x.y.z>`), **Kiểm tra ngay**, **Cập nhật ngay**, bật/tắt tự kiểm tra, chu kỳ kiểm tra (giờ), repo. Bản Production tự tải bộ cài, kiểm tra SHA256 rồi cài đè im lặng lúc bot rảnh (giữ cấu hình, đăng nhập Facebook, cổng). Bản Local chỉ báo có bản mới, bấm Cập nhật ngay sẽ hỏi quyền Administrator.
- **Nút nguồn "Tắt bot"** (góc trên bên phải): tắt hẳn bot, web hiện **Bot: Đã tắt**. Bot **không tự chạy lại**, kể cả khi khởi động lại máy, cho tới khi bật bằng Start Menu > **Bat bot** (hoặc mở shortcut Desktop và chọn bật). Start Menu > **Tat bot (khong tu chay lai)** làm việc tương tự khi không mở được giao diện.
- **Nhật ký**: tự làm mới.

Ở chế độ Production, bot chạy bằng tài khoản hệ thống nên không mở được cửa sổ đăng nhập từ giao diện. Khi cần đăng nhập lại Facebook, dùng Start Menu > *Dang nhap Facebook* (qua RDP).

### Ghi chú
- Dữ liệu ở `C:\ProgramData\AZBotKpiFanpage`: `bot.env` (cấu hình), `fb-session.json` (phiên đăng nhập Facebook), `logs\`. Thư mục này chỉ SYSTEM + Administrators đọc được; chế độ Local thêm quyền cho người dùng đang cài. Nâng cấp hay gỡ cài đặt **không** xóa thư mục này.
- Windows 8.1 / Server 2012 R2 tự nhận **Chromium 109** (bản cuối chạy được). Windows mới dùng Chromium mới.
- Nâng cấp: chạy bộ cài bản mới đè lên. Chế độ, cấu hình, cổng, toggle tự chạy và phiên đăng nhập đều được giữ nguyên.
- Cài im lặng: `AZBotKpiFanpage-Setup.exe /VERYSILENT /MODE=prod /APIURL=https://<backend>/api /SECRET=<mã> [/AUTOSTART=1|0] [/PORT=47890]`.
- Nên đăng nhập Facebook **ngay trên VPS** (qua RDP) để Facebook thấy đúng IP sẽ dùng khi quét.

### Phát hành bản mới
Phiên bản đánh lại từ **1.0.0** (các bản 1.x cũ đã gỡ khỏi GitHub Releases). Bot tự cập nhật theo **tag `bot-v<x.y.z>` cao nhất** trên Releases, nên **không tạo lại release / tag cũ có số lớn hơn** (vd `bot-v1.3.9`), nếu không các bot 1.0.x sẽ coi đó là bản mới và cài về.

1. Tăng `version` trong `bot-kpi-fanpage/package.json`.
2. Commit có chữ **`[release]`**, ví dụ `git commit -m "Update: build new installer version [release]"`, rồi push.
3. Workflow build bộ cài theo version đó, **cài thử thật trên Windows**. Các bước kiểm tra:
   - bot chạy bằng SYSTEM và gửi heartbeat lên web;
   - giao diện tự chuyển cổng khi cổng mặc định đã bị chiếm;
   - bật/tắt được tự chạy khi khởi động;
   - nút nguồn tắt hẳn (không tự chạy lại qua chu kỳ khởi động lại của tác vụ) và **Bat bot** bật lại;
   - kiểm tra bản mới trên GitHub Releases;
   - nâng cấp giữ nguyên cấu hình;
   - gỡ cài đặt sạch.
4. Push lên `main` thì tạo thêm GitHub Release `bot-v<version>`. Push nhánh khác thì file `.exe` nằm ở Artifacts. Commit không có `[release]` thì không build.
5. Các bot Production đang chạy tự thấy bản mới trong vòng `UPDATE_CHECK_HOURS` giờ (mặc định 6) và tự cài đè. Muốn ngay thì bấm **Kiểm tra ngay** > **Cập nhật ngay** trong giao diện bot.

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
2. Mở **tab Reels** rồi **tab Video** của từng Page (Facebook để Reels ở tab riêng, Page đăng chủ yếu Reels thì tab Video trống): lấy link video, số view (Facebook làm tròn, vd "1,8K") và số follower. Video có ở cả 2 tab chỉ đọc 1 lần.
3. Mở từng video: lấy giờ đăng chính xác tới giây, lượt thích, bình luận (và lượt xem nếu ô ở danh sách không có). Mỗi tab dừng khi gặp 3 video liên tiếp cũ hơn khung cần quét.
4. Quét xong **mỗi Page là gửi ngay** số liệu của Page đó lên web (`POST /fanpage-kpi-bot/ingest`, chia theo ngày KPI). Web tạo / cập nhật **bài đăng** ở module Fanpage ngay lúc đó, không đợi hết lượt; lượt bị lỗi giữa chừng cũng không mất số liệu các Page đã xong.
5. Mỗi Page có dòng **Chẩn đoán** trong nhật ký và ở web (Lịch sử chạy > Chi tiết), ví dụ `thấy: Reels 8, Video 0 · đã mở 5 · 0 trong khung giờ · 3 cũ hơn`. Ra **0 clip** thì nhật ký ghi thêm lý do (Page không đăng trong ngày đó, không thấy video nào, không đọc được giờ đăng...). Muốn thử 1 Page không gửi gì: `npm run scan-page -- "<link Page>" [YYYY-MM-DD | today]`.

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
