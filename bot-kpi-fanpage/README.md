# Bot Báo cáo KPI Fanpage

Bot chạy trên **máy Windows** (VPS cài bằng bộ cài, hoặc máy văn phòng; từ v1.1.9 chạy được nhiều máy cùng lúc, web tự chia Page), dùng trình duyệt đã đăng nhập **tài khoản FB A** (tài khoản theo dõi các Page) để đọc mỗi Page Facebook trong module Fanpage của AZWorkbase: số clip, lượt xem, lượt thích, bình luận, follower, theo khung **9:00 hôm trước đến 9:00 hôm sau** (giờ VN). Số liệu gửi lên trang **Báo cáo KPI Fanpage** qua API của backend.

- Không cần Claude API, không tốn phí.
- Bot không biết mật khẩu Facebook: bạn tự đăng nhập 1 lần, bot giữ phiên (cookie) trong `fb-session.json` ở thư mục dữ liệu (`data/` khi chạy tay, `C:\ProgramData\AZBotKpiFanpage` khi cài bằng bộ cài). Thư mục `profile/` của bản cũ (≤ 1.1) được tự chuyển sang file này.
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

- **Tài khoản Facebook của bot** (v1.0.3):
  - Bảng phiên: phiên **đang dùng** + tối đa N phiên **dự phòng** (tài khoản Facebook khác), kèm kết quả **kiểm tra thật** gần nhất (bot mở Facebook và xem Facebook hiện gì: đăng nhập tốt / bị đăng xuất / bị bắt xác minh). Nút **Kiểm tra**, **Dùng phiên này**, **Đổi nhãn**, **Xoá**.
  - **Trình duyệt Facebook của bot**: xem và thao tác Facebook ngay trong giao diện (ảnh màn hình trang + bấm chuột / gõ phím), dùng đúng phiên, IP và trình duyệt của bot. Chạy được cả bản **Production** (VPS). Dùng để xem vì sao bot ra 0 video, đăng nhập lại, làm bước xác minh, hoặc đăng nhập tài khoản mới rồi **Lưu làm phiên đang dùng / dự phòng**. Không thao tác 15 phút thì tự đóng; đang mở thì bot tạm không tự quét.
  - Trước mỗi lượt quét bot kiểm tra phiên. Phiên hỏng thì **không quét** (không ghi 0 đè số liệu), tự đổi sang phiên dự phòng còn tốt (nếu bật), và **báo ngay lên web** (web gửi thông báo cho người quản lý báo cáo).
  - Cả tab Reels lẫn tab Video không liệt kê nổi video nào: bot kiểm tra lại phiên; phiên vẫn tốt thì **bỏ qua Page đó** (không gửi số 0).
  - Cài đặt: **nghỉ giữa 2 Page** khi quét (mặc định 30 giây, tránh bị Facebook nghi ngờ), tự kiểm tra phiên mỗi N giờ, số phiên dự phòng tối đa, tự đổi phiên.
- **Lịch 2 lượt chính** (v1.0.6, bật bằng **Tự quét theo lịch**): **sáng** (mặc định 09:00) chốt ngày KPI hôm qua (luôn quét lại ngày đó) + các ngày đã chốt còn thiếu; **tối** (mặc định 18:00) tạm tính ngày KPI hôm nay. Đổi giờ ở ô Sáng / Tối (giờ VN; bỏ trống = tắt lượt đó; `SCHEDULE_MORNING` / `SCHEDULE_EVENING` trong bot.env). Lỡ giờ (máy tắt, bot bận) thì chạy bù trong ngày khi rảnh; lỗi thì 60 phút sau thử lại. Thay cho tuỳ chọn cũ "Gửi thêm số tạm tính hôm nay".
- **Quét theo ngày chọn**: chọn Từ ngày / đến ngày rồi **Quét ngày đã chọn** (quét lại MỌI Page, tối đa 31 ngày) hoặc **Bù Page chưa chốt (khoảng đã chọn)** (chỉ các Page còn thiếu ngày đã chốt trong khoảng, xếp hàng đợi và quét lần lượt từng Page, đúng các ngày nó thiếu). Quét ngay trên máy, không cần đợi web. Bù số liệu reel (lượt xem / cảm xúc từng reel) vẫn ở tab **Bù số liệu reel 1 ngày**.
- **Dừng quét** (v1.0.8): khi đang quét có nút **Dừng quét** ở ô Quét ngay - bot dừng trước Page kế tiếp (Page đã gửi được giữ), rồi tạm không tự quét 15 phút để kịp **Cập nhật** bản mới (bấm **Cho tự quét lại** để bỏ tạm dừng).
- **Theo dõi lượt quét** (v1.0.7): trong lúc quét bot báo web mỗi **Chu kỳ khi đang quét** giây (mặc định 30, `RUNNING_POLL_SECONDS`), kèm lượt đang chạy và tiến độ X/Y Page -> web thấy tiến độ, phát hiện ngay lượt bị dừng giữa chừng và báo sự cố cho người quản lý. Giờ quét **sáng** phải từ 09:00 trở đi (ngày KPI kết thúc lúc 9:00); cấu hình cũ sớm hơn tự dời về 09:00.
- **Poll bổ sung - bù Page mới / thiếu ngày** (v1.0.6, tách khỏi 2 lượt chính): bot hỏi web độ phủ (`GET /fanpage-kpi-bot/coverage`) 30 phút / lần và ngay khi danh sách Page đổi (đồng bộ qua heartbeat, web hiện "Page: bot X/Y"). Khung = **ngày đã chốt cũ nhất trong Workbase** -> ngày đã chốt mới nhất (tối đa `BACKFILL_MAX_DAYS`, mặc định 60). Page nào thiếu ngày (Page mới thêm, Page lỡ quét) được xếp hàng đợi; bot bù **lần lượt từng Page** (Page mới trước), quét đúng các ngày nó thiếu - ngày không có reel ghi 0 clip (đã chốt). Page đã bù tới mốc (vd không có video nào) không thử lại tới khi mốc đổi; Page lỗi thử lại sau 60 phút. Web có nút **Kéo số liệu Page mới** (lệnh `newpages`) để xếp hàng ngay. Backend cũ chưa có /coverage: bot dùng ngày gần nhất có số liệu từng Page.

- **Mở Chromium thật (cửa sổ)** (v1.0.4): nút **Mở Chromium - phiên đang dùng**, **Đăng nhập lại từ đầu** (trình duyệt trống, bỏ cookie cũ - dùng khi Facebook báo *Invalid request* hoặc phiên kẹt ở bước xác minh), **Thêm tài khoản dự phòng**, và **Mở Chromium** ở từng phiên dự phòng. Bản Production (chạy bằng SYSTEM) mở cửa sổ trên **màn hình của người đang đăng nhập VPS** qua Task Scheduler (tác vụ `AZBotKpiFanpage-FacebookLogin`, kiểu Interactive, quyền cao nhất) -> phải đang đăng nhập VPS qua RDP. Facebook vào được thì bot tự lưu phiên, cửa sổ vẫn mở để xem tiếp; đóng cửa sổ khi xong, bot tự kiểm tra lại phiên. Start Menu > *Dang nhap Facebook* làm việc tương tự.

- **Quét riêng 1 Page** (v1.0.9): thẻ **Danh sách Page** trong giao diện bot liệt kê Page đồng bộ từ web (**Đồng bộ ngay**, tìm theo tên), bấm **Quét** để quét đúng Page đó; bỏ trống ngày = hôm qua + hôm nay. Web: Fanpage > menu ⋮ > **Quét lại Page này** (cần bot v1.0.9+).
- **Kiểm tra lại follower lúc rảnh** (v1.0.9): sau mỗi lần tự kiểm tra phiên, sau mỗi lượt quét và mỗi 60 phút, bot hỏi web Page nào follower đột biến / chưa biết ngày tạo rồi đọc lại follower + ngày tạo (mục Minh bạch Trang), tối đa 3 Page / đợt. Web treo cờ **Nghi ngờ** tới khi số về mức cũ hoặc người quản lý bỏ cờ.
- **Xác minh & quét đè cờ Nghi ngờ** (v1.1.0): Page đang treo cờ **Nghi ngờ** hiện thẻ ⚑ trong **Danh sách Page** của giao diện bot, nút đổi thành **Xác minh & quét đè**. Bot quét lại Page, đọc follower ở trang Giới thiệu **2 lần** (tải lại trang, phải ra cùng số) rồi gửi web kèm `verify`: web **ghi đè** số follower đang hiển thị (và các mốc 14 ngày gần đây còn mang số đọc nhầm), gỡ cờ, ghi Nhật ký cập nhật Page (kèm số cũ để khôi phục). Không đọc ổn định được số -> không đổi gì, cờ giữ nguyên. Web: Fanpage > menu ⋮ > **Xác minh & quét đè** (cần bot v1.1.0+ và backend mới).
- **Quét bài viết (Post)** (v1.1.1): ngoài Reels / Video, bot đọc thêm **bài viết** (ảnh, chữ, link - không có video) trên dòng thời gian Page. Bài viết **không có lượt xem** nên gửi `views = 0`; chỉ có **cảm xúc, bình luận, chia sẻ** + giờ đăng. Bài có video / reel không tính lại (đã đọc ở tab Reels / Video). Quét bài viết lỗi thì bot gửi chế độ `merge` (giữ nguyên bài viết đã có, không ghi đè cả ngày). Tắt bằng `SCAN_POSTS=false` trong bot.env. v1.1.2: nhận cả **bài có ảnh** (link giờ đăng dạng `/photo/?fbid=`, gom 1 bài = 1 mục dù nhiều ảnh) và link giờ đăng chỉ hiện khi rê chuột (bot tự rê chuột qua). v1.1.2: khi tab Reels / Video hoặc dòng thời gian ra 0, nhật ký ghi thêm dòng `?` cho biết bot thực sự thấy gì (link đang mở, tiêu đề, số bài / link reel / link bài / link không href, 100 ký tự đầu trang) để chẩn đoán. v1.1.3: **Page kiểu mới `profile.php?id=`** (bài không có `role="article"`): bot nhận bài qua link giờ đăng (nhận cả "2 giờ" / "1h" / "Hôm qua" / tên tháng), chờ trang tải xong trước khi đọc, và nếu DOM vẫn không thấy bài thì dùng bài trong dữ liệu trang (có giờ đăng, đúng chủ Page). v1.1.3: **nhật ký** tự xoá file cũ hơn `LOG_KEEP_DAYS` ngày (mặc định 7, dọn lúc khởi động + mỗi 6 giờ) và có nút **Xoá nhật ký** ở giao diện bot.

### Ghi chú
- Dữ liệu ở `C:\ProgramData\AZBotKpiFanpage`: `bot.env` (cấu hình), `fb-session.json` (phiên đăng nhập Facebook đang dùng), `fb-sessions\` (phiên dự phòng + kết quả kiểm tra, chỉ chứa cookie, không có mật khẩu), `logs\`. Thư mục này chỉ SYSTEM + Administrators đọc được; chế độ Local thêm quyền cho người dùng đang cài. Nâng cấp hay gỡ cài đặt **không** xóa thư mục này.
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
npm run now -- --backfill 2026-12-01   # quét bù số liệu reel (lượt xem, cảm xúc, bình luận, chia sẻ) của 1 ngày KPI
npm run dry-run        # quét thử, chỉ in kết quả, KHÔNG gửi lên web
npm run scan-page -- "https://www.facebook.com/profile.php?id=..." [YYYY-MM-DD|today]  # thử 1 Page, không cần web
```

## Nút "Quét ngay" trên web hoạt động thế nào

1. Người có quyền `fanpage_kpi.manage` (mặc định Admin) mở **Báo cáo KPI Fanpage**, chọn ngày ở ô chọn ngày rồi bấm **Quét lại ngày dd/mm** (ngày đang diễn ra: **Quét tạm tính ngày dd/mm**; ngày thiếu số tương tác: **Quét bù số liệu ngày dd/mm**). Ngày đã có số liệu thì web hỏi Chỉ Page còn thiếu / Bổ sung / Ghi đè (bot v1.2.1+).
2. Backend lưu yêu cầu (bảng `settings`, không cần migration).
3. Lần heartbeat kế tiếp của agent (tối đa 60 giây trong giờ làm việc, 15 phút ngoài giờ) nhận yêu cầu và quét. Trong lúc quét web hiện "Đang quét Page X (3/12)".
4. Xong thì lịch sử ghi Thành công / Lỗi kèm lý do, bảng báo cáo tự làm mới.

Agent không bật (máy tắt) thì yêu cầu nằm chờ, tối đa 24 giờ.

## Bot đọc số liệu thế nào

1. Lấy danh sách Page Facebook (chưa lưu trữ) từ web: `GET /fanpage-kpi-bot/pages`.
2. Mở **tab Reels** rồi **tab Video** của từng Page và **cuộn như người xem**. Trong lúc đó bot **chỉ lắng nghe** dữ liệu mà chính Facebook gửi cho trình duyệt (không tự gửi request, không bấm gì):
   - JSON nhúng sẵn trong HTML (`<script type="application/json">`);
   - phản hồi `/api/graphql/` trang tự tải khi cuộn.
   Từ đó lấy giờ đăng, lượt xem, like, bình luận của từng video (xem `src/fb-data.mjs`, tên trường gom ở `FIELD_KEYS`).
3. **Cuộn thông minh**: dừng khi đã thấy video đăng trước khung giờ cần quét, hoặc hết danh sách. Chặn tải ảnh / video / font (`SCAN_BLOCK_MEDIA`) cho trang nhẹ.
4. **Chỉ mở reel khi thiếu dữ liệu**: video không có giờ đăng trong dữ liệu trang, hoặc clip trong khung giờ thiếu like / bình luận (`SCAN_OPEN_FOR_ENGAGEMENT`). Cách cũ mở TỪNG reel (~6-7 giây/reel) vẫn còn: tắt "Quét nhanh" trong giao diện bot hoặc `SCAN_MODE=full`.
5. Không dùng class CSS (Facebook mã hoá kiểu `x1rg5ohu x1n2onr6`, đổi liên tục). Phần đọc giao diện chỉ dựa vào link `/reel/<id>`, `/videos/<id>`, `aria-label` và chữ hiển thị.
6. Quét xong **mỗi Page là gửi ngay** số liệu Page đó lên web (`POST /fanpage-kpi-bot/ingest`); web tạo / cập nhật bài đăng ở module Fanpage.
7. Clip trong khung giờ được đọc đủ **3 thành phần tương tác**: cảm xúc (reaction), bình luận, **chia sẻ**. Danh sách Reels hầu như không có số chia sẻ nên bot mở trang reel của clip đó (ít clip/ngày). Trên trang reel, mỗi số lấy theo thứ tự: JSON trong script gần id reel nhất (`nearestEngagement` trong `src/fb-data.mjs`) -> `aria-label` -> chữ cạnh nút Thích / Bình luận / Chia sẻ. Không thấy số chia sẻ trên reel đã tải đúng = 0 (Facebook ẩn số khi chưa ai chia sẻ).
8. Mỗi Page có dòng **Chẩn đoán**, ví dụ `thấy: Reels 8, Video 0 · 7 lấy từ dữ liệu trang · mở 1 reel · 2 trong khung giờ · 3 cũ hơn`.

### Soi 1 Page trên máy bot (chỉ đọc, không gửi gì lên web)
- `npm run inspect-page -- "<link Page>" [--days 7]`: mỗi tab thấy bao nhiêu video, bao nhiêu % có giờ đăng / lượt xem / like / bình luận từ dữ liệu trang, trường nào đang có, rồi quét thử như bot và báo số giây. Báo cáo ghi vào `<dữ liệu>/inspect/`.
- thêm `--verify`: mở 3 reel đầu bằng cách cũ để **đối chiếu** giờ đăng / like / bình luận.
- `--pick`: mở trình duyệt, **bấm vào phần tử bất kỳ** (vd số lượt xem) -> in ra selector ỔN ĐỊNH (theo link / aria-label / role, bỏ class mã hoá) và chữ của phần tử. Cú bấm bị chặn, trang không bị thay đổi.
- `npm run scan-page -- "<link Page>" [YYYY-MM-DD | today]`: quét thử 1 ngày KPI như bot.
- Kiểm tra cách quét nhanh với trình duyệt thật trên "Facebook giả" (không ra Internet): `CHROME_PATH=<chrome> npm run test:fast-scan -- --compare`.

Facebook đổi tên trường dữ liệu thì: chạy `inspect-page` xem `Trường tìm thấy`, sửa `FIELD_KEYS` trong `src/fb-data.mjs`; trong lúc chờ sửa, tắt "Quét nhanh" để bot quay về cách cũ.

### Quét bù số liệu reel 1 ngày (từ v1.1.0)
Web tự phát hiện ngày KPI có clip / bài đăng **thiếu số chia sẻ** (dữ liệu quét bằng bot cũ, hoặc bài nhập tay chưa có số) và hiện nút **"Quét bù số liệu ngày dd/mm"**. Bot nhận lệnh (chế độ `backfill`):
1. `GET /fanpage-kpi-bot/backfill-targets?date=` -> mọi clip của ngày + bài đăng (ngày đăng = ngày đó, link reel/video).
2. **Mở thẳng từng reel** (không cuộn tab, nên ngày cũ vẫn quét được), đọc lại lượt xem / cảm xúc / bình luận / chia sẻ -> reel đổi số thì cập nhật.
3. Reel trong khung giờ -> `ingest` với `mode: "merge"`: chỉ cập nhật / thêm đúng các clip này, không xoá clip khác, không đụng follower. Bài ngoài khung giờ -> `POST /fanpage-kpi-bot/post-metrics`.
4. Reel không mở được thì giữ số cũ (không ghi 0).

Nhật ký mỗi lần chạy nằm ở `data/logs/`.

### Link chia sẻ + Tổng kết tuần (từ v1.2.0)
- Page lưu **link chia sẻ** (`facebook.com/share/<mã>`, `fb.me/<mã>`): bot mở link ra Page thật, quét bằng link đó và báo web sửa lại link trong module Fanpage (web không sửa được -> bot nhớ link thật trong `state.json`).
- **Tổng kết tuần**: mặc định 23:59 Chủ nhật quét lại T2 -> T7 của tuần, từng Page lần lượt, chế độ cập nhật (không xoá, không ghi đè follower). Đổi thứ / giờ trong giao diện (`SCHEDULE_WEEKLY_DAY`, `SCHEDULE_WEEKLY`), nút "Tổng kết tuần ngay" chạy tay. Web có tab Tổng kết tuần cho biết reel / bài viết nào được cập nhật.

### Quét nhanh + chịu lỗi (từ v1.1.5)
- **Mở trang nhanh**: bot không chờ Facebook tải hết (sự kiện DOMContentLoaded có khi 60 giây vẫn chưa tới) mà đọc ngay khi vùng nội dung có chữ. Quá `NAV_TIMEOUT_SECONDS` (mặc định 25) -> dừng tải, về trang trắng, **thử lại 1 lần**; vẫn lỗi mới báo lỗi. Bản cũ chờ cứng 60 giây và không thử lại.
- **Giữ bộ nhớ đệm trình duyệt**: chặn ảnh / video bằng CDP thay cho `page.route` (cách cũ làm trình duyệt tải lại toàn bộ JavaScript của Facebook ở MỖI lần mở trang).
- **Ngắt khi lỗi liên tiếp**: mở reel / bài lỗi 2 lần liền -> thôi mở trong Page đó, dùng số trong danh sách.
- **Giới hạn thời gian / Page** `PAGE_BUDGET_SECONDS` (mặc định 360, 0 = tắt): quá thì bỏ các bước phụ còn lại (tab Video, bài viết, mở reel lấy thêm số) và gửi phần đã đọc.
- **Đọc thiếu -> chế độ cập nhật**: tab Video / bài viết lỗi, bị bỏ qua hoặc quá giờ -> gửi `merge` (không xoá clip / bài cũ mà lượt này không đọc tới), follower gửi riêng.
- **Bỏ tab Video vô ích** `VIDEO_TAB=auto` (mặc định): lượt sáng / tối bỏ tab Video của Page mà 3 lần liền tab này không thêm được clip nào trong khung giờ; cứ 6 lượt bỏ thì quét lại 1 lần. Tổng kết tuần, quét lại ngày, quét 1 Page, bù Page mới luôn quét đủ. `VIDEO_TAB=always` = như bản cũ.
- **Đổi tab trình duyệt** mỗi `TAB_RECYCLE_PAGES` Page (mặc định 8) và ngay sau Page lỗi mạng.
- **Nghỉ giữa 2 Page** mặc định 15 giây (trước 30), dao động ±30%. Máy đã cài giữ số đang đặt trong `bot.env` - đổi ở giao diện bot nếu muốn.
- **Cảnh báo link trỏ nhầm Page**: tên Page trên Facebook khác hẳn tên trong Workbase -> nhật ký + Chi tiết lượt quét ghi `⚠ Tên trên Facebook: "..."`.

### Chưa phát hành (commit 2d6f74e, 22/12): gửi lại "bắt đầu lượt" không tạo lượt trùng
> ⚠️ **Cần rà soát lại (22/12/2026, commit 2d6f74e):** `src/api.mjs` đã đổi nhưng `package.json` vẫn `1.2.3`, commit không có `[release]` -> chưa có bộ cài mới, VPS vẫn chạy bản cũ. Muốn phát hành: tăng `version` + commit `[release]` (mục "Phát hành bản mới").
- `startRun` gửi kèm `requestKey` (UUID, giữ nguyên khi thử lại sau timeout) -> backend trả lại đúng lượt cũ, không còn lượt mồ côi bị báo "Bot ngừng giữa chừng". Backend cũ báo field lạ -> bot chỉ bỏ đúng field đó (`postStrip`), vẫn giữ mã máy.
- Backend (đã deploy cùng commit, không cần bot mới): gửi số liệu cùng Page song song chạy lần lượt (khoá dòng Page), báo kết thúc lượt 2 lần chỉ xử lý 1 lần. Chi tiết: `DEPLOY_BOT_KPI_FANPAGE.md` mục 26.

### Bản v1.2.3 (22/12): trình duyệt SẬP / TREO không còn làm hỏng cả lượt
- Log Tổng kết tuần 21/12 (VPS A12, 2 GB RAM, 2 tab): Chromium sập 5 lần (thiếu RAM), bản cũ mở lại tối đa 3 lần rồi báo **LỖI cả lượt** (10/26 Page chưa quét); lịch thử lại 60 phút sau quét lại **cả tuần** -> sập tiếp, lặp mãi. Một tab còn **treo** ở "Ngọc Luxury" hơn 16 giờ (giao diện hiện "980 phút").
- **Sập -> giảm tab**: mỗi lần trình duyệt sập bot giảm 1 tab cho phần còn lại của lượt rồi mở lại, quét tiếp.
- **Tự bỏ qua Page gây sập**: Page đang quét lúc trình duyệt sập 2 lần (hoặc treo quá giờ) bị **tạm bỏ qua**, các Page khác quét tiếp. Chi tiết lượt quét ghi "Tạm bỏ qua (...) - bot tự quét bù sau".
- **Tự quét bù**: Page bị bỏ qua vào hàng đợi "Chờ quét bù sau khi trình duyệt sập" (giao diện bot, ô Page): bot quét lại **riêng Page đó bằng 1 tab** sau 15 / 30 / 45 phút, đúng chế độ + các ngày của lượt gốc (Tổng kết tuần vẫn gửi chế độ cập nhật). Thử tối đa 3 lần; lượt lịch sau vẫn bù ngày còn thiếu.
- **Không lặp lại cả lượt**: lượt sáng / tối / tổng kết tuần chỉ "lỗi" vì các Page đã tạm bỏ qua thì được tính là xong (không quét lại cả lượt sau 60 phút).
- **Giới hạn cứng mỗi Page** = `PAGE_BUDGET_SECONDS` + 8 phút (0 = tắt ngân sách -> 30 phút): quá giờ coi như treo, đóng trình duyệt rồi quét tiếp. Đóng trình duyệt quá 15 giây thì giết tiến trình Chromium.
- Sập quá 8 lần trong 1 lượt -> dừng gọn (không báo LỖI cả lượt), Page chưa quét chuyển sang quét bù. Phiên Facebook hỏng (đăng xuất / checkpoint) giữ nguyên cách cũ.

### Bản v1.2.2 (14/12): sửa cảnh báo sai "Tên Page trên Facebook là (20+)"
- Log 14/12 (VPS A12): MỌI Page bị cảnh báo "Tên Page trên Facebook là "(20+)", khác tên trong Workbase -> kiểm tra lại link Page" và cột Chẩn đoán trên web tô cam. Nguyên nhân: tài khoản Facebook có 20+ thông báo chưa đọc -> tiêu đề tab là "(20+) Facebook"; bot chỉ bỏ được dạng "(5)" nên lấy nhầm "(20+)" làm tên Page. Giờ bỏ mọi dạng "(5)", "(20+)", "(99+)"; tên chỉ là số thông báo / chữ "Facebook" thì không so khớp.
- Nhật ký bài viết gọn hơn: Facebook (đã đăng nhập) thường không hiện link giờ đăng trên dòng thời gian, bot đọc bài từ dữ liệu trang (đường chính, không phải lỗi) -> 1 dòng "Bài viết: đọc N bài có giờ đăng từ dữ liệu trang". Dòng chi tiết "? Dòng thời gian 0 bài..." chỉ còn khi dữ liệu trang cũng không có bài nào.
- Đã đối chiếu tay: "Vàng Mỗi Ngày" bài mới nhất Thứ Bảy 12/12 15:25, reel mới nhất 12/12 13:00 -> thuộc ngày KPI 12/12; ngày 13/12 (Chủ Nhật) Page không đăng gì -> "0 clip" của lượt 06:00 14/12 là ĐÚNG.

### Bản v1.2.2: đăng nhập bằng Chromium THƯỜNG (sửa "Invalid request")
- **Nguyên nhân** (ảnh 11/12): cửa sổ "Mở Chromium" cũ là Chromium do Playwright ĐIỀU KHIỂN TỰ ĐỘNG, chạy trong ngữ cảnh TẠM (như ẩn danh: không hồ sơ, đóng là mất). Bước xác minh 2 lớp / checkpoint của Facebook giữ trạng thái giữa các bước -> trong cửa sổ đó hay báo "Invalid request - We could not validate your request, please try starting the flow from beginning"; Chromium mở tay thì đăng nhập bình thường.
- **Giờ**: các nút "Mở Chromium (cửa sổ)", "Mở Chromium - phiên đang dùng / phiên dự phòng", "Đăng nhập lại từ đầu", "Đăng nhập tài khoản mới (dự phòng)", "Lướt Facebook bằng tay" và lối tắt "Dang nhap Facebook" mở **chính chrome.exe của bot như mở tay** (không Playwright, không cổng điều khiển) với **hồ sơ riêng lưu lại trên máy** (`data/chrome-profiles/...`, không phải ẩn danh - lần sau mở vẫn còn đăng nhập). Phiên đang dùng được chép sẵn vào hồ sơ (mở ra là đã đăng nhập).
- Đăng nhập / xác minh / lướt xong thì **ĐÓNG cửa sổ Chromium** - lúc đó bot mới đọc cookie trong hồ sơ và lưu phiên (đang dùng / dự phòng), rồi tự kiểm tra lại phiên. Giữ cửa sổ đen (console) mở tới khi báo XONG.
- Không mở được Chromium thường -> tự dùng cửa sổ kiểu cũ (Playwright). Ép kiểu cũ: `node src/login.mjs --automated` hoặc `LOGIN_NATIVE=0`.

### Bản v1.2.1 (phát hành): không quét bừa, phiên hỏng cũng dồn Page, hỏi trước khi quét lại
- **Không quét bừa**: lượt sáng / bù ngày thiếu / phần chốt của lượt tối hỏi web (`GET /fanpage-kpi-bot/final-status`) Page nào ĐÃ CÓ số liệu CHỐT của ngày đó (máy khác / lượt trước đã quét đủ) -> bỏ qua, chỉ quét Page + ngày còn thiếu. Mọi Page đã đủ -> không mở trình duyệt, dời mốc "đã gửi tới ngày" (lượt sáng không chạy lại mỗi giờ như nhật ký 11/12: 10:44, 11:59, 12:17, 16:49). Ngày tạm tính luôn quét. Backend cũ (chưa có API) -> quét như trước.
- **Phiên Facebook của 1 VPS hỏng** (đăng xuất / bắt xác minh / chưa đăng nhập) -> máy đó không được chia Page, Page dồn sang máy còn lại, lệnh "Quét" của máy đó máy khác nhận thay; đăng nhập lại -> tự chia lại. Khung Máy quét (VPS) ghi rõ "Phiên Facebook bị bắt xác minh - Page đã dồn sang máy khác".
- **Quét lại ngày đã có số liệu** (web: "Quét lại ngày dd/mm"; bot: "Quét ngày đã chọn") -> hộp hỏi: ngày đó đã có số liệu chốt của bao nhiêu Page, Page nào còn thiếu, quét lần cuối lúc nào; chọn **Chỉ quét Page còn thiếu** / **Bổ sung** (giữ reel / bài cũ, chỉ thêm / cập nhật) / **Ghi đè** (như cũ, web sao lưu trước).
- Lịch sử chạy: tên máy thành nhãn riêng; kết quả ghi "bỏ qua N Page đã đủ số liệu chốt".

### Bản v1.2.1: tự dồn Page khi 1 VPS tắt / chết
- Máy "đang làm việc" = liên lạc trong **5 phút** (trước 30 phút) và chưa tắt. Tắt bằng nút nguồn -> Page của máy đó dồn NGAY sang máy còn lại; sập / mất mạng quá 5 phút -> cũng dồn. Máy sống lại thì nhận lại phần của mình.
- Bot hỏi web danh sách Page của mình lúc bắt đầu lượt, và **hỏi lại khi quét hết hàng đợi**: máy khác vừa tắt giữa chừng thì web đã dồn Page của máy đó sang -> bot quét nốt trong cùng lượt ("Web dồn thêm N Page cho máy này ...").
- Lệnh "Quét" từ web gửi cho máy đã tắt / chết -> máy còn sống nhận thay (sau khi xong lệnh của mình).
- Sửa dòng **"bot cũ · Đã tắt" ma** trong khung Máy quét (VPS): lệnh báo "đã tắt" của bot không kèm mã máy -> web tưởng 1 bot cũ. Bot giờ gửi kèm mã máy; web cũng tự nhận ra đúng máy theo tên máy Windows. Dòng ma hiện có tự mất khi máy đó liên lạc lại (hoặc bấm nút xoá).
- Bot từng bỏ trường mới (mã máy...) khi backend còn cũ -> cứ 30 phút thử gửi lại đủ (không phải khởi động lại bot sau khi deploy backend).

### Bản v1.2.0: sửa cửa sổ đăng nhập sập trên Windows cũ, lướt Facebook bằng tay
- **Sửa "Error: write EIO"** (ảnh 11/12, Windows Server 2012 R2): cửa sổ "Dang nhap Facebook" / nút "Mở Chromium (cửa sổ)" sập ngay khi in thông báo, Chromium đóng theo -> không đăng nhập được. Nguyên nhân: console đặt trang mã UTF-8 (`chcp 65001`) trên Windows cũ. Bỏ `chcp 65001` trên Windows 6.x; lỗi ghi ra console (nếu còn) không làm sập bot / cửa sổ nữa. Mọi thông báo của cửa sổ Chromium cũng được ghi vào **Nhật ký** của giao diện bot (`[Chromium] ...`).
- **Nút "Lướt Facebook bằng tay"** (cạnh "Mở Chromium (cửa sổ)"): mở Chromium bằng phiên đang dùng trên màn hình RDP để bạn tự xem bảng tin, reel, thả cảm xúc như người dùng bình thường. Cửa sổ giữ tối đa 3 giờ, cookie mới được lưu mỗi 2 phút.
- Trong lúc cửa sổ Chromium dùng tay mở (lướt tay / đăng nhập / xác minh): bot **tạm hoãn** tự quét, kiểm tra phiên, kéo bù và không nhận lệnh "Quét" từ web (lệnh được giữ, đóng cửa sổ là bot nhận). Giao diện bot hiện "Đang lướt Facebook bằng tay ... bot tạm hoãn quét"; web hiện cùng lời nhắn. Cửa sổ sập / bị tắt ngang -> sau 90 giây bot tự chạy lại như thường.
- Không mở được Chromium -> báo rõ lý do trong cửa sổ + nhật ký thay vì lỗi Node khó đọc.
- **Sửa lượt quét TREO khi chạy nhiều tab** (lỗi từ v1.1.7): tab 1 vừa hết việc thì Page cuối ở tab 2 bị Facebook chặn tạm -> Page được trả lại hàng đợi, bot giảm còn 1 tab nhưng tab 2 lại đứng chờ tab 1 (đã thoát) -> lượt quét không bao giờ kết thúc. Giờ tab 2 tự quét lại Page đó.

### Bản v1.1.9: chạy nhiều VPS (tự chia Page), bỏ giới hạn RAM, quét nhanh hơn
- **Nhiều máy (VPS)**: mỗi máy chạy bot có MÃ MÁY riêng (tự sinh, lưu `data/state.json`) + **Tên máy (VPS)** tự đặt (vd A4, A12) ở khung "Kết nối web AZWorkbase". Tên sửa được cả ở web (Báo cáo KPI Fanpage > Máy quét (VPS)) lẫn ở bot - bên đổi sau được giữ, bot nhận tên mới ở lần liên lạc kế tiếp.
- **Tự chia Page**: 2, 3, 4 máy cùng nối web -> web chia đều Page (theo thứ tự tên máy); mỗi máy chỉ quét / kéo bù / kiểm tra follower phần của mình. Giao diện bot hiện "phụ trách 19/37 Page (chia với máy khác)". Chỉ 1 máy -> quét tất cả như cũ.
- Web có nút **Chia đều lại** (gán cố định đều cho các máy đang chạy), **Chia tự động** (bỏ gán tay) và **Gán Page cho máy** (chọn máy cho từng Page). Máy tắt bằng nút nguồn -> Page của máy đó dồn NGAY sang máy còn lại; mất liên lạc (sập / mất mạng) quá 5 phút -> cũng dồn; máy bật lại thì nhận lại phần cũ.
- "Quét" từ web gửi tới MỌI máy (mỗi máy quét phần của mình); quét 1 Page gửi đúng máy đang phụ trách Page đó. Lịch sử chạy hiện máy chạy lượt.
- Chép nguyên thư mục bot / ảnh đĩa sang VPS khác: tên máy Windows khác -> bot tự tạo mã máy mới (web thấy là máy riêng), bỏ tên cũ.
- **Bỏ giới hạn theo RAM** (ô chọn dưới "Số tab quét song song", `SCAN_IGNORE_RAM=1`): chạy đủ số tab đã đặt (tối đa 3) kể cả VPS 2 GB. Tự chịu rủi ro thiếu RAM (bot tự mở lại trình duyệt và quét tiếp).
- **Bỏ bước bài viết vô ích**: Page 3 lượt liền không có bài viết (ngoài reel) trong khung giờ -> lượt sáng / tối bỏ bước đọc dòng thời gian (gửi chế độ cập nhật, không xoá bài cũ); cứ 3 lượt bỏ thì quét lại 1 lần. Tổng kết tuần / quét lại ngày / quét 1 Page luôn quét đủ. (Nhật ký 11/12: bước bài viết chiếm 35% thời gian, 11/17 Page 0 bài.)
- **Mở reel lấy số nhanh hơn**: mở reel chỉ để đọc thêm cảm xúc / bình luận -> chờ tối đa 6 giây, không thử lại (không đọc được thì dùng số trong danh sách).
- Sửa: trình duyệt chết đúng lúc đọc bài viết giờ cũng được nhận là "trình duyệt chết" (mở lại + quét lại), không còn ghi thành lỗi bài viết.
- Giờ quét sáng sớm (vd 06:00): web không còn cảnh báo. Lượt 06:00 gửi ngay số liệu ngày KPI hôm qua tới 06:00, lượt tối tự cộng phần 06:00-09:00 và chốt hẳn.

### Bản v1.1.8: bỏ tải lại trang vô ích (nguyên nhân chính Page mất 3-10 phút)
- Bot coi trang "sẵn sàng" khi có link reel / video / bài viết hoặc vùng chính có >= 4 link (bản cũ chỉ nhìn CHỮ: tab Reels / Video là lưới ảnh, ảnh bị chặn -> gần như không có chữ -> bot chờ 12 giây, xoá trang, tải lại; nhật ký 11/12: "tải chậm ... thử lại" 2-5 lần / Page). Giả lập lưới 12 reel trên Chromium thật: 26 giây + tải lại -> 30 ms, không tải lại.
- Trang có nội dung nhưng chưa thấy dấu hiệu quen -> đọc luôn, không xoá trang tải lại; chỉ tải lại khi trang trắng hẳn / lỗi mạng.
- Chẩn đoán mỗi Page ghi thời gian từng bước: `(Reels 12s, Video 8s, bài viết 21s, mở 4 reel 61s)`.
- **Trình duyệt chết giữa lượt** (nhật ký 11/12: từ 10:54:59 mọi Page báo "Target page, context or browser has been closed", 33 Page lỗi trong 4 phút): bot nhận ra, dừng mọi tab, MỞ LẠI trình duyệt rồi quét lại đúng Page dở (tối đa 3 lần / lượt; quá thì dừng lượt, Page chưa quét lượt sau quét tiếp). 6 Page LIỀN lỗi bất kỳ -> cũng mở lại trình duyệt 1 lần.
- **Số tab tối đa theo RAM máy**: dưới 3,5 GB -> 1 tab, dưới 6 GB -> 2 tab, còn lại 3 (VPS 2 GB chạy 2 tab làm Chromium sập 11/12). Giao diện "Bot đang dùng" báo khi bị giới hạn; `SCAN_IGNORE_RAM=1` bỏ giới hạn.
- **Reel không xếp mới -> cũ** (đã soi trực tiếp Page "Giá Vàng": tab Reels xếp 3 reel cũ 27/10, 7/11, 10/11 lên ĐẦU rồi mới tới reel 10/12, 9/12 -> bản cũ dừng sau 3 video cũ, báo 0 clip): video / bài có sẵn giờ đăng trong dữ liệu trang không còn tính vào "3 video cũ liên tiếp thì dừng" (chỉ tính video phải mở) -> không sót reel / bài mới nằm sau video cũ.

### Bản v1.1.7: tăng tốc có kiểm soát, dữ liệu không bị rối
- **Điều tốc tự động (AIMD)**: Facebook chặn tạm ("You're Temporarily Blocked... going too fast") hoặc 1 Page mở trang quá hạn >= 2 lần -> giảm NỬA số tab, nghỉ gấp đôi; bị chặn thì CẢ LƯỢT nghỉ 3 phút x số lần bị chặn rồi quét lại đúng Page đó (không gửi số liệu đọc dở). Quá 3 lần / lượt -> dừng lượt, giữ Page đã gửi. Mỗi 5 Page sạch -> tăng lại 1 tab, nghỉ về dần mức đã cài.
- **Chống mất clip**: lượt TỰ ĐỘNG (sáng / tối / ngày thiếu / tạm tính) mà thiếu reel web đang có của ngày đó -> gửi chế độ cập nhật (giữ reel cũ). Quét lại tay 1 ngày / khoảng ngày / 1 Page vẫn ghi đè (web sao lưu trước).
- **Page lâu nhất chạy trước** khi quét song song (các tab xong gần cùng lúc).
- Gửi lại khi DB khoá chết (500 Deadlock / Lock wait timeout) - an toàn vì gửi số liệu ghi đè theo (Page, ngày).
- Chi tiết lượt quét luôn theo thứ tự Page; `state.json` ghi qua file tạm (không hỏng khi tắt máy giữa chừng).
- **Giao diện**: ô **"Mở tab mới sau mỗi (Page)"** (`TAB_RECYCLE_PAGES`, 0-100, 0 = tắt, mặc định 8) cạnh "Số tab quét song song"; dòng **"Quét song song"** ở khung Trạng thái hiện trực tiếp khi đang quét: số tab đang hoạt động / số tab mở, số Page đã xong, điều tốc đang cho chạy mấy tab (và nghỉ gấp mấy lần), thời gian còn nghỉ khi Facebook chặn tạm, từng tab đang quét Page nào (bao lâu rồi, Page thứ mấy của tab trước khi đổi tab mới) / đang nghỉ / tạm dừng.

### Bản v1.1.6: quét song song, giờ sáng tự do, Tổng kết tuần trên giao diện bot
- **Quét song song** `SCAN_CONCURRENCY` (mặc định 2, tối đa 3 - ô "Số tab quét song song" ở giao diện): nhiều tab cùng 1 trình duyệt / phiên đăng nhập, mỗi tab tự nghỉ đúng `PAGE_DELAY_SECONDS` giữa 2 Page của nó. Nhật ký từng Page in liền 1 khối khi Page xong. Phiên Facebook hỏng ở 1 tab -> mọi tab dừng nhận Page mới, đổi phiên rồi quét tiếp đúng Page dở.
- **Nghỉ giữa 2 Page đúng số đã cài** (bỏ dao động ±30% của v1.1.5), đổi ở giao diện là áp dụng ngay cả lượt đang chạy. Giao diện hiện "Bot đang dùng: ..." + cảnh báo khi có thay đổi chưa lưu. Sửa lỗi: `bot.env` có khoá LẶP (vd 2 dòng `PAGE_DELAY_SECONDS`) -> giao diện lưu vào dòng đầu nhưng bot đọc dòng cuối; nay lưu là xoá dòng trùng.
- **Giờ quét sáng tự do** (kể cả trước 9:00): ngày KPI hôm qua (9:00 -> 9:00) chưa kết thúc -> gửi TẠM TÍNH tới giờ quét; **lượt tối** (từ v1.1.6) tự CHỐT các ngày còn thiếu trong cùng 1 lần quét với tạm tính hôm nay.
- **Mở reel thông minh** `ENGAGEMENT_OPEN=smart`: lượt tạm tính / Tổng kết tuần không mở lại reel mà web đã có số chia sẻ (web giữ số cũ khi bot không gửi) - lượt chốt ngày vẫn mở đủ.
- **Tab Video**: bỏ khi 2 lần liền vô ích (trước 3).
- **Khung "Tổng kết tuần"** ở cột Trạng thái: chọn tuần (xem trước T2 -> T7), nút **Quét tổng kết tuần (bổ sung)** - chế độ cập nhật, không ghi đè; hiện kết quả lần gần nhất + lần tự chạy tới.

### Kiểm tra kết nối với backend (`npm run check`, mục 3b - từ v1.1.5)
Ngoài ping / danh sách Page / heartbeat, `npm run check` gọi thử mọi API bot dùng khi quét: coverage, follower-watch, backfill-targets (chỉ đọc) và ingest / followers / page-url / runs/finish bằng dữ liệu **cố ý sai** để backend từ chối - **không ghi gì vào DB**, chạy được với backend production. `[!!]` = backend bản cũ thiếu API (deploy backend mới), `[LỖI]` = backend lỗi / nhận dữ liệu sai.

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
- Mỗi máy chỉ chạy **1** agent. Từ v1.1.9 nhiều máy (VPS) chạy cùng lúc được: web tự chia Page cho từng máy (mục "Bản v1.1.9"); bot cũ hơn 1.1.9 thì quét tất cả Page và tranh nhau nhận lệnh "Quét ngay".
