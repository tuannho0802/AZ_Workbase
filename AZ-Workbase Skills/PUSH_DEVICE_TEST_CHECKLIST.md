# Checklist kiểm thử Thông báo đẩy trên THIẾT BỊ THẬT (PLAN_PUSH_NOTIFICATIONS GĐ 6)

> Môi trường dev không giả lập được dịch vụ push của Apple/Google/Microsoft - **bắt buộc** chạy checklist này trên máy
> thật trước khi báo "xong". Mỗi lỗi: mở **Cài đặt > Thông báo đẩy > Kiểm tra thiết bị > Sao chép thông tin** và gửi kèm.

> ⚠️ **Cần rà soát lại (22/12/2026, commit 2d6f74e):** chưa có dòng kết quả nào ở mục 4, và `2d6f74e` đổi hành vi push: đăng ký thiết bị gộp lệnh chạy dở (`frontend/src/lib/push/push-client.ts`) và thử lại khi trùng (`push-subscriptions.service.ts`), gửi bù bỏ mục trùng tag (`push-dispatch.service.ts`), mỗi lần gửi Thông báo thủ công có tag riêng, gửi lại thông báo thủ công y hệt trong 60 giây chỉ trả lại lần cũ (`notification-broadcasts.service.ts`). Khi thử, mỗi lần gửi Thông báo thủ công nên đổi tiêu đề/nội dung; ưu tiên chạy lại #2, #17-#24.

## 0. Chuẩn bị (1 lần)

- [ ] Tạo khoá: `cd backend && npx web-push generate-vapid-keys` (KHÔNG đổi về sau).
- [ ] Vercel (backend) đặt `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT=mailto:<email thật>` → Redeploy.
- [ ] DB đã chạy migration `1786530000000-CreatePushNotifications` + `1786531000000-AddPushQuietAllowManual`.
- [ ] Uptime: thêm monitor `GET https://<api>/api/push-cron/catch-up?secret=<CRON_SECRET>` mỗi 15 phút (trả `{checked, sent}`).
- [ ] Mở `https://<web>/manifest.webmanifest` → JSON có `name: AZWorkbase`; `https://<web>/sw.js` → 200, header `Cache-Control: no-cache`.
- [ ] Tab **Thông báo đẩy** KHÔNG còn dòng "chưa được bật trên máy chủ".

Cách tạo thông báo để thử: người A giao Task / đổi trạng thái / tick checklist cho người B (B đang thử thiết bị);
hoặc gửi **Thông báo thủ công** cho B.

## 1. Ma trận thiết bị

| # | Thiết bị | Kịch bản | Kết quả mong đợi | ✔ |
|---|---|---|---|---|
| 1 | iPhone (iOS 16.4+) **Safari thường** | Mở tab Thông báo đẩy | Hướng dẫn "Thêm vào MH chính", KHÔNG có nút bật | |
| 2 | iPhone - từ **Màn hình chính** | Bật → Cho phép → Gửi thử | Thông báo "Thông báo thử…" hiện, kể cả khi khoá màn hình | |
| 3 | iPhone | Đóng app, A giao Task cho B | Nhận "AZWorkbase · Công việc"; bấm → mở đúng Task (`/cong-viec-dinh-ky?focus=`) | |
| 4 | iPhone | Biểu tượng app | Có số chưa đọc; đọc hết trong chuông → số mất | |
| 5 | iPhone | Bấm "Không cho phép" (máy khác / sau khi gỡ app) | Tab hiện hướng dẫn mở lại trong Cài đặt iPhone | |
| 6 | Android Chrome | Bật trong tab thường → Gửi thử | Nhận; icon nhỏ trên thanh trạng thái là logo trắng | |
| 7 | Android Chrome | Vuốt tắt Chrome, A đổi trạng thái Task | Vẫn nhận; bấm → mở đúng trang | |
| 8 | Android | Gỡ quyền thông báo của Chrome trong Cài đặt Android, A tạo thông báo | Không nhận; sau vài lần thiết bị tự biến khỏi danh sách (404/410) hoặc tab báo "Đã chặn" | |
| 9 | Windows Chrome / Edge | Bật → thu nhỏ trình duyệt → A giao Task | Thông báo Windows hiện; bấm → focus tab Workbase đang mở và chuyển trang | |
| 10 | Windows | Cài Workbase như app (biểu tượng cài trên thanh địa chỉ) | Thông báo đứng tên AZWorkbase; biểu tượng trên taskbar có số | |
| 11 | Mac Safari | Bật → **đóng Safari** → A giao Task | Vẫn nhận (Safari Mac nhận khi đóng) | |
| 12 | Mac Chrome | Bật → Chrome chạy nền | Nhận | |
| 13 | Firefox (PC) | Bật → Gửi thử | Nhận | |

## 2. Tính năng (thử trên 1 máy bất kỳ đã bật)

| # | Kịch bản | Mong đợi | ✔ |
|---|---|---|---|
| 14 | Tắt Module "Công việc định kỳ" → Lưu → A giao Task | Không đẩy; chuông VẪN có | |
| 15 | Chỉ tắt "Tick mục checklist" → A tick / A thêm mục | Tick: không đẩy; Thêm: có đẩy | |
| 16 | Tắt công tắc tổng | Không máy nào nhận | |
| 17 | Tạm tắt riêng máy X trong danh sách | Máy X không nhận, máy khác vẫn nhận | |
| 18 | Giờ yên lặng = bây giờ → +3 phút, gửi bù "1 thông báo tóm tắt"; A tạo 3 thông báo trong 3 phút | Không đẩy trong 3 phút; sau đó (ping cron hoặc thông báo kế tiếp) nhận 1 tóm tắt "…3 thông báo mới…" | |
| 19 | Như 18 nhưng đọc hết trong chuông trước khi hết giờ | Không gửi bù | |
| 20 | Như 18, kiểu "Từng thông báo" | Nhận lần lượt từng cái | |
| 21 | Bật "Vẫn đẩy Thông báo từ quản lý", trong giờ yên lặng gửi Thông báo thủ công | Nhận ngay | |
| 22 | Nội dung "Tóm gọn" → A giao Task | Chỉ "Công việc: bạn có 1 thông báo mới", không tên người / Task | |
| 23 | Đăng xuất trên máy X → A giao Task | Máy X không nhận; máy X biến khỏi danh sách | |
| 24 | Máy dùng chung: B đăng xuất, C đăng nhập & bật | Chỉ C nhận; danh sách của B không còn máy đó | |
| 25 | Trang chủ trên máy chưa bật | Thấy lời nhắc "Bật thông báo…"; bấm X → không hiện lại; KHÔNG tự bật hộp xin quyền | |
| 26 | "Kiểm tra thiết bị" trên máy đang chạy tốt | 1 dòng xanh "Thiết bị sẵn sàng…" | |

## 3. Khi lỗi - tra nhanh

| Hiện tượng | Kiểm tra |
|---|---|
| Bấm "Bật" không hiện hộp hỏi quyền | Safari/iOS: phải bấm trực tiếp (không qua phím tắt); quyền đã "Chặn" từ trước → xem hướng dẫn trong tab |
| Gửi thử báo "Đã gửi" nhưng không thấy | Không làm phiền / Tập trung; thông báo của trình duyệt bị tắt trong hệ điều hành; Windows: Cài đặt → Hệ thống → Thông báo |
| Gửi thử báo lỗi / thiết bị biến mất | Log backend `Đẩy thất bại (thiết bị #…, HTTP …)`: 403 = sai cặp khoá VAPID / `VAPID_SUBJECT`; 404/410 = đăng ký hết hạn (bật lại) |
| "Khoá máy chủ khớp: Không" | Khoá VAPID đã đổi → Tắt trên thiết bị này rồi bật lại |
| Không gửi bù buổi sáng | Monitor `push-cron/catch-up` có chạy không (log `[Cron] Gửi bù…`); thiếu ping thì gửi bù khi có thông báo kế tiếp |
| Bấm thông báo không mở đúng trang | Ghi lại URL trang mở ra + bản iOS/trình duyệt (dùng "Sao chép thông tin") |

## 4. Kết quả

| Ngày | Người thử | Thiết bị đã đạt | Lỗi còn lại |
|---|---|---|---|
| | | | |
