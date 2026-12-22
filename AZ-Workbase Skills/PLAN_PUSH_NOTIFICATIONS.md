# PLAN: Thông báo đẩy (Web Push) cho điện thoại & máy tính

> Trạng thái: ~~**Kế hoạch** (2026-12-04) - chưa code~~ → **GĐ 0-5 đã code xong (2026-12-04), GĐ 6 còn phần thử trên thiết bị
> thật** (xem mục 14 và `PUSH_DEVICE_TEST_CHECKLIST.md`; rà soát 22/12/2026, HEAD `2d6f74e`). Bản plan dựa trên code thật ở `2f217d0`.
> Liên quan: `PLAN_NOTIFICATION_SYSTEM.md` (thông báo trong app), `PLAN_USER_SETTINGS_V2.md` (trang Cài đặt),
> `PERMISSIONS.md`.

---

## 0. Tóm tắt 1 trang

| Mục tiêu | Cách làm |
|---|---|
| Thông báo hiện trên **iPhone/iPad, Android, Windows, Mac** kể cả khi không mở Workbase | Chuẩn **Web Push** (VAPID + Push API + Service Worker) - không cần app riêng, Firebase hay tài khoản Apple Developer |
| Người dùng **chủ động bật** trên từng thiết bị, xin quyền đúng chuẩn | Nút "Bật thông báo trên thiết bị này" ở **Cài đặt > Thông báo đẩy** (iOS/Safari bắt buộc xin quyền từ 1 cú bấm) |
| Chọn **loại thông báo** muốn nhận - chia theo **Module**, chỉ hiện Module mình **có quyền** | Công tắc tổng mỗi Module (mặc định BẬT hết) + công tắc từng sự kiện, Công việc tách chi tiết tới **Checklist: thêm / sửa / xoá / tick / bỏ tick** |
| **Giờ yên lặng** + **gửi bù** sau giờ yên lặng để không sót | Trong giờ yên lặng không đẩy (vẫn vào hộp thư trong app); hết giờ gửi bù: 1 thông báo tổng hợp / từng thông báo / không gửi bù |
| **Nội dung màn hình khoá**: Chi tiết hoặc Tóm gọn | Chi tiết = câu đầy đủ ("Lan chuyển công việc X sang Đang làm"); Tóm gọn = "Công việc: bạn có 1 thông báo mới" (không lộ tên; câu thật trong `push-payload.ts`) |

Thứ tự: **GĐ 0 Nền tảng → GĐ 1 Gửi đẩy cơ bản (BE) → GĐ 2 Cài đặt thiết bị (FE) → GĐ 3 Chọn loại theo Module → GĐ 4 Giờ yên
lặng + gửi bù → GĐ 5 Nội dung Tóm gọn/Chi tiết + hoàn thiện → GĐ 6 Kiểm thử thiết bị thật.** Mỗi GĐ ra 1 patch dùng được.

---

## 1. Nghiên cứu (2026-12)

### 1.1 Hỗ trợ theo nền tảng

| Nền tảng | Hỗ trợ | Điều kiện / lưu ý |
|---|---|---|
| **iPhone / iPad** | iOS/iPadOS **16.4+** | CHỈ khi Workbase được **"Thêm vào Màn hình chính"** và mở từ biểu tượng đó (tab Safari thường KHÔNG đăng ký được). Xin quyền phải từ **cú bấm** của người dùng. Bấm "Không cho phép" -> iOS **không hỏi lại**, phải bật trong Cài đặt iPhone > Thông báo > AZWorkbase. iOS 26: thêm vào Màn hình chính mặc định mở dạng web app. Đi qua APNs nhưng dùng chuẩn Web Push (VAPID) - KHÔNG cần Apple Developer Program. |
| **Android** | Chrome, Edge, Samsung Internet, Firefox | Bật ngay trong trình duyệt, không bắt buộc cài. Cài (Thêm vào màn hình chính) giúp nhận ổn định hơn khi trình duyệt bị tắt nền. |
| **Windows** | Chrome, Edge, Firefox | Nhận khi trình duyệt đang chạy (kể cả thu nhỏ / chạy nền). Edge/Chrome có thể cài Workbase như app -> thông báo đứng tên "AZWorkbase". |
| **Mac** | Safari 16+ (macOS 13+), Chrome, Edge, Firefox | Safari: gọi `subscribe()` NGAY trong xử lý cú bấm. Safari Mac nhận cả khi đã đóng Safari. |

- **Declarative Web Push** (Apple, iOS 18.4+/Safari 18.5+) không cần Service Worker nhưng Chrome/Edge/Firefox CHƯA hỗ trợ -> dùng
  Web Push **chuẩn có Service Worker** cho mọi nền tảng (Safari vẫn nhận bình thường).
- VAPID `subject` phải là `mailto:` hoặc `https://` thật - Safari từ chối subject `https://localhost`.
- Thư viện BE: **`web-push`** (Node, MIT) - VAPID + mã hoá payload (aes128gcm), TTL, urgency, topic.

### 1.2 Hiện trạng code (đã đọc)

| Có sẵn | Thiếu |
|---|---|
| `NotificationsService.emitNow()` = **1 cổng duy nhất** ghi thông báo (mọi module) -> gắn đẩy ở đây, không sửa từng nghiệp vụ | **Web App Manifest** (chỉ có `app/apple-icon.png`) |
| `notification_preferences (user_id, event_type, enabled)` (bật/tắt TRONG APP theo event) - chưa có UI | **Service Worker** (`public/sw.js`) |
| CSP đã có `worker-src 'self' blob:` (đăng ký SW không bị chặn) | Bảng lưu đăng ký thiết bị, cài đặt đẩy |
| Uptime ping 15-30 phút vào `/api/periodic-tasks-cron/deadline-reminders` (bảo vệ `CRON_SECRET`) - dùng lại cho **gửi bù** | API đăng ký / gỡ thiết bị, gửi thử |
| BE chạy Vercel serverless, mọi việc phụ chạy trong `waitUntil()` | Phân loại chi tiết Checklist (hiện chung 1 event `task.checklist_changed`) |
| Danh mục sự kiện `EVENT_CATALOG` (19 event có thể đẩy) | |

---

## 2. Phạm vi

**Trong phạm vi:** đẩy cho MỌI thông báo tự động + thông báo thủ công (broadcast) đang có; cài đặt theo người + theo
thiết bị; giờ yên lặng + gửi bù; nội dung Tóm gọn/Chi tiết; huy hiệu số chưa đọc trên biểu tượng app (Badging API, nơi hỗ trợ).

**Ngoài phạm vi (đợt sau nếu cần):** app native; đẩy qua Email/Zalo; nút hành động trên thông báo (vd "Đánh dấu xong");
thống kê tỉ lệ mở thông báo.

---

## 3. Nguyên tắc

1. **Thông báo trong app là nguồn sự thật.** Đẩy chỉ là "kênh báo thêm": luôn ghi vào hộp thư trước, đẩy sau; đẩy lỗi
   KHÔNG làm mất / hỏng thông báo trong app hay nghiệp vụ (try/catch + `waitUntil`, như Notification Phase 2).
2. **Không quyền -> không thấy, không nhận.** Module chỉ hiện trong Cài đặt khi có quyền xem; người nhận vẫn do
   `resolveRecipients` quyết định như hiện tại (đẩy KHÔNG mở rộng ai được nhận).
3. **Mặc định:** đẩy TẮT cho tới khi người dùng bật trên thiết bị; khi đã bật -> mọi Module/sự kiện BẬT; giờ yên lặng TẮT;
   gửi bù = Tổng hợp; nội dung = Chi tiết.
4. **Bảo mật:** chống SSRF (BE chỉ gửi tới máy chủ push đã biết); thiết bị gắn với 1 người, đăng xuất / khoá tài khoản ->
   gỡ; payload không chứa SĐT/email/số tiền (giữ quy tắc PII của catalog); không log endpoint/khoá ra console.
5. **Tiết kiệm:** không có thiết bị nào bật -> không thêm query nào vào `emitNow()` (đọc 1 bảng nhỏ theo danh sách người
   nhận, có thể cache).

---

## 4. Thiết kế dữ liệu

Migration `1786530000000-CreatePushNotifications` (idempotent, `down()` xoá 2 bảng).

### 4.1 `push_subscriptions` - mỗi thiết bị/trình duyệt đã bật 1 dòng

| Cột | Kiểu | Ghi chú |
|---|---|---|
| `id` | INT PK | |
| `user_id` | INT FK users ON DELETE CASCADE | |
| `endpoint` | TEXT | URL máy chủ push (FCM / Mozilla / Apple / WNS) |
| `endpoint_hash` | CHAR(64) UNIQUE | SHA-256 của endpoint (TEXT không UNIQUE được) - đăng ký lại cùng máy = cập nhật, không nhân đôi |
| `p256dh`, `auth` | VARCHAR(255) | khoá mã hoá của trình duyệt |
| `device_label` | VARCHAR(100) | "iPhone - Web app", "Chrome - Windows"... (tự đoán từ User-Agent, người dùng đổi tên được) |
| `platform` | VARCHAR(20) | ios / android / windows / mac / other |
| `user_agent` | VARCHAR(255) | |
| `is_active` | TINYINT default 1 | tắt riêng 1 thiết bị (vd máy công ty) mà không gỡ |
| `created_at`, `last_seen_at`, `last_success_at` | DATETIME | `last_seen_at` cập nhật mỗi lần app mở trên máy đó |
| `fail_count` | SMALLINT default 0 | lỗi liên tiếp; ≥ 10 hoặc 404/410 -> xoá |

Giới hạn: tối đa **10 thiết bị / người** (thiết bị cũ nhất bị thay khi đăng ký thứ 11).

### 4.2 `push_settings` - cài đặt đẩy của 1 người (1 dòng / người, chưa có dòng = mặc định)

| Cột | Kiểu | Mặc định | Ghi chú |
|---|---|---|---|
| `user_id` | INT PK FK CASCADE | | |
| `enabled` | TINYINT | 1 | công tắc tổng "Nhận thông báo đẩy" (mọi thiết bị) |
| `content_mode` | VARCHAR(10) | 'detailed' | 'detailed' \| 'compact' |
| `disabled_keys` | JSON | `[]` | **danh sách khoá ĐANG TẮT** (mục 5) - lưu "cái tắt" để sự kiện mới thêm sau tự BẬT, đúng "mặc định bật full" |
| `quiet_enabled` | TINYINT | 0 | |
| `quiet_start`, `quiet_end` | CHAR(5) | '22:00', '07:00' | qua nửa đêm được (start > end) |
| `quiet_days` | JSON | `[0..6]` | ngày áp dụng (0 = CN); vd chỉ T2-T6 |
| `timezone` | VARCHAR(40) | 'Asia/Ho_Chi_Minh' | lấy từ trình duyệt khi lưu |
| `catchup_mode` | VARCHAR(10) | 'summary' | 'summary' \| 'each' \| 'off' |
| `last_catchup_at` | DATETIME NULL | | chống gửi bù 2 lần |
| `updated_at` | DATETIME | | |

> Không đụng `notification_preferences` (cài đặt TRONG APP). Tắt đẩy 1 loại vẫn nhận trong hộp thư.
> Đợt sau có thể dùng chung UI để chỉnh cả 2 kênh.

### 4.3 `notifications.params` - thêm `pushKey`

Sự kiện có phân loại con (Checklist) ghi thêm `params.pushKey` (vd `task.checklist.checked`) - thêm `pushKey` vào
`PARAM_ALLOWLIST`. Gửi bù dùng khoá này để lọc lại theo cài đặt (không thêm cột mới vào `notifications`).

---

## 5. Danh mục khoá đẩy (theo Module)

File dùng chung **`push-catalog.ts`** (BE) + bản FE (`lib/notifications/push-catalog.ts`, test hợp đồng giữ 2 bên khớp).
Khoá = `event_type` hoặc `event_type` + phân loại con. Module chỉ hiện khi có **quyền**:

### Khách hàng - quyền `customers.view`
| Khoá | Nhãn |
|---|---|
| `customer.created` | Khách hàng mới được tạo và giao cho bạn |
| `customer.assigned` | Được giao khách hàng |
| `customer.assignment_changed` | Thay đổi người phụ trách khách |
| `customer.assignment_reclaimed` | Khách bị thu hồi |
| `customer.owner_changed` | Đổi Marketing phụ trách |
| `customer.updated` | Thông tin khách được cập nhật |
| `customer.note_created` | Ghi chú mới trên khách |
| `customer.deleted` | Khách bị xoá |

### Công việc định kỳ - quyền `periodic_tasks.view` (gồm cả thông báo của **Người giám sát**)
| Nhóm | Khoá | Nhãn |
|---|---|---|
| Giao việc | `task.created` · `task.primary_changed` · `task.secondary_added` · `task.secondary_removed` | Tạo & giao / Đổi phụ trách chính / Thêm người phụ / Gỡ người phụ |
| Trạng thái | `task.status_changed` | Đổi trạng thái |
| Nội dung | `task.updated` · `task.customer_linked` · `task.customer_unlinked` | Cập nhật Task / Liên kết khách / Gỡ liên kết khách |
| **Checklist** | `task.checklist.added` · `.updated` · `.removed` · `.checked` · `.unchecked` | Thêm / Sửa / Xoá / Tick / Bỏ tick mục checklist |
| Feedback | `task.feedback_added` | Feedback mới |
| Khoá & xoá | `task.locked` · `task.unlocked` · `task.deleted` | |
| Nhắc hạn | `task.deadline_reminder` | Nhắc sắp đến hạn (18:00) |

> **Thay đổi BE cần cho Checklist:** `emitChecklistChanged()` (create/update/remove) truyền thêm `params.pushKey` đúng
> hành động (tick/bỏ tick đã tách ở bản log mới). Thông báo TRONG APP vẫn là 1 event `task.checklist_changed` (gộp như cũ).

### Fanpage - quyền `fanpages.view`
`fanpage.silent` (Page im lặng nhiều ngày) · `fanpage.weekly_at_risk` (nguy cơ không đạt KPI tuần).

### Thông báo từ quản lý - mọi người
`manual.broadcast`. Tắt được, nhưng UI cảnh báo "Bạn có thể bỏ lỡ thông báo quan trọng từ quản lý".

**Luật lọc khi gửi:** `enabled` tổng BẬT → thiết bị `is_active` → khoá KHÔNG nằm trong `disabled_keys` (khoá
`module:*` = tắt cả Module) → người nhận vẫn có quyền xem Module (chặn trường hợp quyền vừa bị thu hồi).

---

## 6. Luồng gửi (BE)

```
emitNow(input)  ──ghi notifications (như cũ)──►  PushDispatchService.dispatch(rows)   (waitUntil, nuốt lỗi)
                                                   │ 1 query: push_settings + push_subscriptions của các người nhận
                                                   │ lọc: enabled / khoá / quyền
                                                   ├─ đang giờ yên lặng của người đó → BỎ QUA (chờ gửi bù)
                                                   └─ gửi web-push tới từng thiết bị (song song tối đa 10)
                                                        404/410 → xoá thiết bị · lỗi khác → fail_count++
```

- **Thông báo thủ công** (`manual.broadcast`) KHÔNG đi qua `emitNow()` - `NotificationBroadcastsService` ghi thẳng bảng
  `notifications` -> gọi thêm `PushDispatchService.dispatch()` ngay sau khi ghi (có thể nhiều người nhận: gửi theo lô).
- **Payload** (≤ 3 KB, mã hoá): `{ title, body, url, tag, badge, pushKey }`
  - `url`: dùng lại `resolve-link` của FE (vd `/cong-viec-dinh-ky?focus=<id>`), BE dựng theo `entity_type/id`.
  - `tag` = `event:entity` -> thông báo cùng Task thay nhau trên màn hình, không chồng 10 cái. *(Từ `2d6f74e`: tag dựng
    bằng `pushTagFor()` trong `push-payload.ts`; thông báo thủ công mang `entityId` = id lần gửi nên mỗi lần gửi 1 tag
    riêng, không còn chung `manual.broadcast:none:batch` — lỗi C-PUSH-3.)*
  - Header **`Topic`** cùng giá trị cho sự kiện gộp (checklist, cập nhật) -> máy offline chỉ nhận bản mới nhất.
  - `TTL` 24 giờ; `Urgency`: `high` cho giao việc / nhắc hạn / broadcast, `normal` còn lại.
- **Nội dung theo `content_mode`:**
  - Chi tiết: `title` = "AZWorkbase · Công việc", `body` = câu thông báo đầy đủ (đúng `notifications.title`).
  - Tóm gọn: `title` = "AZWorkbase", `body` = "Công việc: bạn có 1 thông báo mới" (chỉ tên Module, KHÔNG tên người/Task; đúng câu trong `push-payload.ts`).
- **Chống SSRF:** endpoint phải `https://` và host thuộc danh sách: `fcm.googleapis.com`, `*.push.services.mozilla.com`,
  `*.notify.windows.com`, `web.push.apple.com`, `*.push.apple.com` (danh sách trong hằng số + test). Sai -> 400 khi đăng ký.
- **Hiệu năng:** người nhận không ai có thiết bị -> 1 query rỗng rồi thoát; danh sách cài đặt cache 60 s theo người.

### 6.1 API (JWT, chỉ dữ liệu của CHÍNH mình - userId từ token)

| Method | Route | Việc |
|---|---|---|
| GET | `/me/push/config` | `vapidPublicKey` + cài đặt + danh sách thiết bị + danh sách Module/khoá **theo quyền** |
| POST | `/me/push/subscriptions` | Đăng ký / cập nhật thiết bị (`endpoint`, `keys`, `deviceLabel?`) |
| PATCH | `/me/push/subscriptions/:id` | Đổi tên / bật-tắt riêng thiết bị |
| DELETE | `/me/push/subscriptions/:id` | Gỡ thiết bị (kể cả máy khác của mình) |
| POST | `/me/push/subscriptions/unsubscribe` | Gỡ theo `endpoint` (dùng khi đăng xuất trên chính máy đó) |
| PUT | `/me/push/settings` | Lưu cài đặt (module/khoá, giờ yên lặng, gửi bù, nội dung) |
| POST | `/me/push/test` | Gửi thử tới 1 / mọi thiết bị của mình (giới hạn 5 lần / 10 phút) |

Biến môi trường: `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT=mailto:<email admin>` (tạo 1 lần bằng
`npx web-push generate-vapid-keys`, KHÔNG đổi về sau - đổi khoá = mọi thiết bị phải bật lại). Thiếu biến -> tính năng tự
ẩn ở FE ("Máy chủ chưa cấu hình thông báo đẩy"), BE không gửi, không lỗi.

---

## 7. Giờ yên lặng & gửi bù (GĐ 4)

- **Trong giờ yên lặng** (theo `timezone` + `quiet_days`; khoảng qua nửa đêm như 22:00-07:00 tính đúng): KHÔNG đẩy;
  thông báo vẫn vào hộp thư như thường.
- **Ngoại lệ (tuỳ chọn, mặc định TẮT):** "Vẫn đẩy thông báo từ quản lý trong giờ yên lặng" cho `manual.broadcast`.
- **Gửi bù** chạy khi hết giờ yên lặng, kích hoạt bởi 2 đường:
  1. **Uptime ping 15-30 phút sẵn có** (thêm `PushCatchupService.runDue()` vào cùng endpoint cron có `CRON_SECRET`, hoặc
     endpoint riêng `/api/push-cron/catch-up` nếu muốn tách) - quét người có `quiet_enabled`, đã qua `quiet_end` hôm nay,
     `last_catchup_at` < `quiet_end` hôm nay.
  2. **Lần thông báo tiếp theo** của chính người đó sau giờ yên lặng -> gửi bù trước rồi mới đẩy bình thường (không phải
     chờ ping).
- **Nội dung gửi bù** (chỉ thông báo CHƯA ĐỌC, tạo trong khoảng yên lặng, lọc lại theo khoá đang bật):
  - `summary` (mặc định): 1 thông báo "Trong giờ yên lặng bạn có 7 thông báo mới: Công việc 5 · Khách hàng 2" -> mở hộp thư.
  - `each`: từng thông báo, tối đa 10 cái mới nhất, còn lại gom thành 1 dòng tổng hợp.
  - `off`: không gửi bù (vẫn còn trong hộp thư).
- Đã đọc hết trong app trước khi hết giờ yên lặng -> không gửi bù gì. Ghi `last_catchup_at` sau khi gửi (idempotent).

---

## 8. Frontend

### 8.1 Nền tảng PWA (GĐ 0)
- `app/manifest.ts` (Next tự phục vụ `/manifest.webmanifest`): name "AZWorkbase", short_name "AZWorkbase", `display:
  standalone`, `start_url: "/"`, `scope: "/"`, theme/background theo màu thương hiệu, icon 192/512 + maskable (dựng từ
  `logo.png`, thêm vào `public/icons/`). `apple-touch-icon` đã có.
- `public/sw.js` (KHÔNG cache trang - chỉ xử lý push để không ảnh hưởng cơ chế cập nhật hiện tại):
  - `push` -> `showNotification(title, { body, icon, badge, tag, data: { url } })` + `navigator.setAppBadge(n)` nếu có.
  - `notificationclick` -> đóng, tìm tab Workbase đang mở để `focus()` + điều hướng `url`, không có thì `openWindow(url)`.
  - `pushsubscriptionchange` -> đăng ký lại + gọi API cập nhật (trình duyệt đổi khoá).
- Đăng ký SW sau khi đăng nhập (`navigator.serviceWorker.register('/sw.js', { scope: '/' })`); header
  `Service-Worker-Allowed`/`Cache-Control: no-cache` cho `sw.js` trong `next.config`.

### 8.2 Cài đặt > tab mới **"Thông báo đẩy"** (GĐ 2-5)

1. **Thiết bị này** - trạng thái rõ ràng theo từng trường hợp:
   - Chưa hỗ trợ (trình duyệt cũ) · iPhone chưa cài -> **hướng dẫn có hình**: Safari > Chia sẻ > Thêm vào MH chính > mở từ
     biểu tượng · Chưa bật -> nút **"Bật thông báo trên thiết bị này"** (gọi xin quyền ngay trong cú bấm) · Đã chặn ->
     hướng dẫn bật lại theo từng hệ (iPhone Cài đặt / Chrome biểu tượng ổ khoá / Mac Cài đặt hệ thống) · Đã bật -> **Gửi thử**, **Tắt trên thiết bị này**.
2. **Thiết bị đã bật** - danh sách (tên, nền tảng, lần cuối dùng), đổi tên, bật/tắt riêng, gỡ.
3. **Loại thông báo** - công tắc tổng "Nhận thông báo đẩy"; mỗi **Module** 1 thẻ thu gọn được: công tắc Module + công tắc
   từng sự kiện (Công việc chia nhóm: Giao việc / Trạng thái / Nội dung / **Checklist** (Thêm, Sửa, Xoá, Tick, Bỏ tick) /
   Feedback / Khoá & xoá / Nhắc hạn). Chỉ hiện Module theo quyền (lấy từ `/me/push/config`).
4. **Giờ yên lặng** - bật/tắt, giờ bắt đầu/kết thúc, chọn ngày; ngoại lệ thông báo từ quản lý; **Gửi bù**: Tổng hợp /
   Từng thông báo / Không gửi bù.
5. **Nội dung trên màn hình khoá** - Chi tiết / Tóm gọn, có **khung xem trước** giả lập thông báo ở 2 kiểu.

- Thay đổi cài đặt theo cơ chế **xem trước rồi Lưu** đã có (1 request khi bấm Lưu).
- **Đăng xuất:** gỡ đăng ký thiết bị hiện tại (`pushManager.getSubscription().unsubscribe()` + API) trước khi xoá phiên -
  máy dùng chung không nhận thông báo của người trước.
- Lời nhắc nhẹ (1 lần, tắt được) ở Trang chủ: "Bật thông báo để không bỏ lỡ việc được giao" - KHÔNG tự bật hộp xin quyền.

---

## 9. Các giai đoạn

| GĐ | Nội dung | Migration | Ước lượng |
|---|---|---|---|
| **0** | Manifest + icon + `sw.js` (push/click) + đăng ký SW; `web-push` + biến VAPID; hằng số host push + test | - | 0.5 ngày |
| **1** | Bảng 4.1/4.2; `PushSubscriptionsService` (đăng ký/gỡ/giới hạn 10/SSRF); `PushDispatchService` gắn sau `emitNow()` + sau gửi broadcast; dọn 404/410; `/me/push/*` (trừ settings nâng cao); gửi thử | `1786530000000` | 1.5 ngày |
| **2** | Tab "Thông báo đẩy": trạng thái thiết bị, bật/tắt, hướng dẫn iPhone/bị chặn, danh sách thiết bị, gửi thử; gỡ khi đăng xuất | - | 1 ngày |
| **3** | `push-catalog` theo Module + quyền; `pushKey` Checklist (BE emit); UI công tắc Module/sự kiện; lọc khi gửi | - | 1 ngày |
| **4** | Giờ yên lặng + gửi bù (summary/each/off), ngoại lệ broadcast, gắn vào Uptime ping + gửi bù khi có thông báo kế tiếp | - | 1 ngày |
| **5** | Nội dung Tóm gọn/Chi tiết + xem trước; Badging API; lời nhắc Trang chủ; hướng dẫn `guides-content/thong-bao-day.md`; PERMISSIONS/WORKFLOW | - | 0.5 ngày |
| **6** | Kiểm thử thiết bị thật (mục 10.3), sửa lỗi theo nền tảng | - | 0.5-1 ngày |

Phụ thuộc: 0 → 1 → 2; 3, 4, 5 sau 2 (độc lập nhau). Mỗi GĐ 1 patch, đều chạy được độc lập (thiếu VAPID -> tự ẩn).

---

## 10. Kiểm thử

### 10.1 Tự động (BE - jest)
- Lọc gửi: tổng tắt / thiết bị tắt / khoá tắt / tắt cả Module / mất quyền -> không gửi; khoá mới thêm -> mặc định gửi.
- Giờ yên lặng: 22:00-07:00 qua nửa đêm, ngày áp dụng, múi giờ; ngoại lệ broadcast.
- Gửi bù: chỉ chưa đọc, đúng khoảng, lọc khoá, summary đếm đúng theo Module, `each` tối đa 10 + 1 tổng hợp, không gửi 2 lần.
- Nội dung Tóm gọn KHÔNG chứa tên người / tên Task; Chi tiết = đúng câu thông báo; không PII.
- SSRF: endpoint lạ / http / IP nội bộ -> 400. 404/410 -> xoá thiết bị; lỗi 5xx -> `fail_count++`, ≥ 10 -> xoá.
- Giới hạn 10 thiết bị; đăng ký lại cùng endpoint -> cập nhật, không nhân đôi; IDOR (gỡ thiết bị người khác -> 404).
- `emitNow()` không ai có thiết bị -> không gọi web-push; web-push lỗi -> thông báo trong app vẫn ghi đủ.

### 10.2 Tự động (FE - vitest)
- Trạng thái thiết bị theo `Notification.permission` / có SW / iOS standalone hay không (giả lập `navigator`).
- Danh sách Module theo quyền; công tắc Module bật/tắt cả nhóm; lưu = 1 request.
- Xem trước nội dung 2 kiểu; giờ yên lặng hợp lệ.

### 10.3 Thiết bị thật (bắt buộc trước khi báo xong - môi trường dev không giả lập được push)
| Thiết bị | Kịch bản |
|---|---|
| iPhone iOS 17/18/26 | Chưa cài -> thấy hướng dẫn; cài -> bật -> gửi thử; khoá màn hình nhận; bấm mở đúng Task; "Không cho phép" -> hướng dẫn bật lại |
| Android Chrome | Bật trong tab, tắt Chrome rồi nhận; bấm mở đúng trang; gỡ quyền trong Cài đặt -> thiết bị tự bị dọn |
| Windows Chrome/Edge | Thu nhỏ nhận; cài như app nhận đứng tên AZWorkbase |
| Mac Safari + Chrome | Safari đóng vẫn nhận; Chrome chạy nền nhận |
| Chung | Giờ yên lặng 2 phút -> không nhận -> hết giờ nhận gửi bù đúng kiểu; Tóm gọn ẩn tên; đăng xuất -> máy đó hết nhận |

---

## 11. Rủi ro & lưu ý

| Rủi ro | Ảnh hưởng | Xử lý |
|---|---|---|
| Người dùng iPhone không "Thêm vào MH chính" | Không bật được | Hướng dẫn có hình + nhận diện tự động; lời nhắc ở Trang chủ |
| Bấm "Không cho phép" | iOS/trình duyệt không hỏi lại | Hướng dẫn bật lại theo từng hệ ngay trong tab |
| Đổi khoá VAPID | Mọi thiết bị mất đăng ký | Ghi rõ "tạo 1 lần, không đổi"; lưu khoá trong biến môi trường Vercel |
| Uptime ping chậm/ngừng | Gửi bù trễ | Gửi bù thêm khi có thông báo kế tiếp; nút "Xem hộp thư" luôn có |
| Windows/Mac tắt trình duyệt hoàn toàn | Chrome/Edge không nhận tới khi mở lại (Safari Mac vẫn nhận) | Ghi rõ trong hướng dẫn; khuyên cài như app + cho chạy nền |
| Vercel function bị cắt sớm | Mất 1 vài lượt đẩy | Gửi trong `waitUntil`, song song có giới hạn; thông báo trong app vẫn đủ |
| SSRF qua endpoint giả | Máy chủ gọi tới địa chỉ nội bộ | Danh sách host push cố định + test |
| Lộ nội dung trên màn hình khoá | Người khác đọc được | Chế độ Tóm gọn; mặc định Chi tiết theo yêu cầu |

## 12. Rollback
- Tắt nhanh: bỏ biến `VAPID_*` -> BE ngừng gửi, FE ẩn tab (không cần deploy lại code).
- Gỡ hẳn: `migration:revert` 1786530000000 (xoá 2 bảng) + revert patch; `notifications.params.pushKey` thừa không ảnh hưởng.

## 13. Definition of Done
- Bật được + nhận được thông báo thật trên đủ 4 nền tảng (mục 10.3), bấm mở đúng trang.
- Cài đặt Module/sự kiện, giờ yên lặng + gửi bù, Tóm gọn/Chi tiết hoạt động và lưu theo người.
- Test BE/FE xanh, tsc sạch; đẩy lỗi không ảnh hưởng thông báo trong app.
- Hướng dẫn người dùng + PERMISSIONS/WORKFLOW cập nhật.

## 14. Tiến độ
- [x] GĐ 0 - Nền tảng PWA + VAPID (2026-12-04)
  - `app/manifest.ts`, icon `public/icons/{icon-192,icon-512,maskable-512,badge-96}.png` (tạo từ `app/logo.png`).
  - `public/sw.js`: chỉ xử lý `push` / `notificationclick` (chỉ mở URL cùng origin) / `pushsubscriptionchange`. KHÔNG có fetch handler (không cache).
  - `next.config.js`: `/sw.js` -> `Cache-Control: no-cache`, `Service-Worker-Allowed: /`; `proxy.ts` matcher bỏ qua `sw.js|manifest.webmanifest|icons/`.
  - Env BE: `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` - thiếu -> `available=false`, FE chỉ hiện thông báo "chưa bật trên máy chủ".
- [x] GĐ 1 - Gửi đẩy cơ bản (BE, migration `1786530000000`) (2026-12-04)
  - Bảng `push_subscriptions`, `push_settings` (đủ cột cho GĐ 3-5).
  - `NotificationsService.registerDeliveryListener()` + `notifyDelivered()` - gọi SAU khi ghi hộp thư trong `emitNow`; thông báo thủ công (`NotificationBroadcastsService.send`) gọi qua `waitUntil` (trừ người gửi, urgency high).
  - `modules/push/`: `push-endpoint` (allowlist chống SSRF, hash, đoán tên thiết bị), `push-payload` (url khớp `resolve-link.ts`, tag/Topic), `push-sender` (web-push, TTL 24h), `PushSubscriptionsService` (upsert theo hash, tối đa 10 máy - thay máy lâu không mở nhất, chuyển chủ khi máy dùng chung, IDOR -> 404), `PushDispatchService` (lọc công tắc tổng, song song 10, 404/410 xoá, lỗi khác `fail_count` ≥ 10 xoá, gửi thử 5 lần/10 phút).
  - API `/me/push/{config, subscriptions, subscriptions/unsubscribe, subscriptions/:id, settings, test}`.
  > ⚠️ **Cần rà soát lại (22/12/2026, commit 2d6f74e):** `push-subscriptions.service.ts` register: 2 request đăng ký cùng endpoint cùng lúc giờ thử lại 1 lần theo đường cập nhật thay vì 500 (C-PUSH-1); `notifications.service.ts` không đẩy lần 2 khi sự kiện có `dedupe_key` không chèn thêm dòng nào (C-NOTI-3, cron chạy chồng); `notification-broadcasts.service.ts` gửi lại y hệt trong 60 giây trả lần gửi cũ, không đẩy lại (C-NOTI-2); tag broadcast theo id lần gửi (C-PUSH-3).
- [x] GĐ 2 - Tab "Thông báo đẩy" (thiết bị) (2026-12-04)
  - `lib/push/push-support.ts` (nhận biết unsupported / ios-needs-install / denied / default / granted, kể cả iPadOS giả Mac), `push-client.ts` (đăng ký SW, subscribe ngay trong onClick, đổi khoá VAPID -> đăng ký lại), `usePushDeviceSync` (sau đăng nhập: đăng ký SW + làm mới thiết bị, 1 lần / phiên tab).
  - `components/user-settings/PushSettings.tsx` + tab "Thông báo đẩy" trong Cài đặt (mở thẳng bằng `/cai-dat?tab=push`).
  - Đăng xuất: gỡ thiết bị hiện tại trước khi huỷ phiên (tối đa 2.5s).
  - Test: BE 4 spec push + hook trong notifications/broadcasts; FE `push-support.test.ts`, `PushSettings.test.tsx`.
  - Chưa làm (để GĐ 3-5): chọn loại theo Module, giờ yên lặng + gửi bù, chế độ Tóm gọn/Chi tiết trên UI (BE đã đọc `content_mode`).
  > ⚠️ **Cần rà soát lại (22/12/2026, commit 2d6f74e):** `frontend/src/lib/push/push-client.ts` gộp các lần đăng ký đang chạy dở theo endpoint (single-flight, C-PUSH-4) — tự đồng bộ thiết bị, trang Cài đặt, tin nhắn resubscribe của `sw.js` và bấm đúp "Bật" không còn gửi POST song song. Cần thử lại bật/tắt trên thiết bị thật.
- [x] GĐ 3 - Chọn loại theo Module (+ Checklist chi tiết) (2026-12-04)
  - BE `notifications/catalog/push-catalog.ts`: 4 Module (Công việc định kỳ / Khách hàng / Fanpage / Thông báo từ quản lý) ->
    nhóm -> khoá. Test HỢP ĐỒNG: mọi sự kiện trong `EVENT_CATALOG` phải có khoá. Sự kiện mới chưa phân loại -> theo tiền tố.
  - Checklist: `emitChecklistChanged(..., pushKey)` truyền `params.pushKey` = `task.checklist.{added,updated,removed,checked,unchecked}`
    (thêm `pushKey` vào `PARAM_ALLOWLIST`); trong app vẫn 1 sự kiện gộp `task.checklist_changed`.
  - Lọc khi gửi: công tắc tổng -> khoá / `module:*` -> CÒN QUYỀN xem Module (`PushPermissions`, Root Admin = mọi quyền,
    user khoá = không). `/me/push/config` trả `modules` theo quyền (không lộ tên quyền).
  - FE `PushTypesCard` (Collapse theo Module, công tắc Module + từng loại + "Bật/Tắt cả nhóm", cảnh báo khi tắt thông báo quản lý),
    `lib/push/push-prefs.ts`. Bản nháp + nút **Lưu** chung (không gửi request mỗi lần bấm), chỉ gửi trường thay đổi.
- [x] GĐ 4 - Giờ yên lặng + gửi bù (2026-12-04)
  - Migration `1786531000000-AddPushQuietAllowManual` (cột `quiet_allow_manual`).
  - `push-quiet.ts` (thuần): khoảng qua nửa đêm, thứ = ngày BẮT ĐẦU khoảng, theo `timezone` người dùng (Intl, đúng cả giờ mùa hè).
  - Trong giờ yên lặng: không đẩy (trừ "Thông báo từ quản lý" nếu bật ngoại lệ); thông báo vẫn vào chuông.
  - Gửi bù (`push-catchup.ts`): thông báo CHƯA ĐỌC trong khoảng yên lặng, lọc lại theo khoá/quyền; `summary` | `each` (≤ 10 + 1 dòng
    tổng) | `off`; Tóm gọn -> không lộ chi tiết. Chỉ khoảng kết thúc trong 12h gần đây; vừa bật giờ yên lặng -> không gửi bù quá khứ.
  - 2 đường kích hoạt: (1) thông báo kế tiếp của chính người đó sau giờ yên lặng -> gửi bù TRƯỚC; (2) ping
    `GET /api/push-cron/catch-up?secret=CRON_SECRET` (endpoint RIÊNG - `deadline-reminders` bị main.ts bỏ qua trước 18:00 VN).
    Idempotent: "giành" `last_catchup_at` bằng UPDATE có điều kiện.
  - FE `PushQuietCard`: bật/tắt, giờ từ-đến, thứ, múi giờ (+ gợi ý múi giờ thiết bị nếu KHÁC GIỜ thật), ngoại lệ quản lý, kiểu gửi bù,
    trạng thái "Đang trong giờ yên lặng đến …".
  > ⚠️ **Cần rà soát lại (22/12/2026, commit 2d6f74e):** `push-dispatch.service.ts` catch-up bỏ mục trùng tag với mục vừa đẩy live trong cùng lượt (C-PUSH-2) — dòng gộp tạo trong giờ yên lặng rồi có sự kiện mới sau giờ yên lặng không còn bị đẩy 2 lần. Cần thử lại kịch bản giờ yên lặng + gửi bù trên thiết bị thật.
- [x] GĐ 5 - Tóm gọn/Chi tiết, badge, hướng dẫn (2026-12-04)
  - FE `PushContentCard`: Chi tiết / Tóm gọn + khung xem trước màn hình khoá (`previewNotification` khớp định dạng BE),
    vào bản nháp + nút Lưu chung (`contentMode` thêm vào `DRAFT_FIELDS`).
  - Badging API: BE gắn `badge` = số chưa đọc vào payload (1 truy vấn `GROUP BY` mỗi lượt, lỗi -> bỏ badge vẫn đẩy, cả gửi bù);
    `sw.js` `setAppBadge/clearAppBadge`; FE `useAppBadge` trong `NotificationBell` đồng bộ khi đọc trong app.
  - Lời nhắc Trang chủ `PushReminderBanner`: chỉ khi máy chủ bật + thiết bị chưa hỏi quyền / iPhone chưa cài; KHÔNG tự xin quyền;
    tắt 1 lần (localStorage theo người); thiết bị không đủ điều kiện thì không gọi API.
  - Bài hướng dẫn `guides-content/thong-bao-day.md` (bài độc lập, `STANDALONE_GUIDE_SLUGS`) + mục trong `cai-dat.md`; `PERMISSIONS.md` mục 2.12.
- [~] GĐ 6 - Kiểm thử thiết bị thật (2026-12-04: phần làm được không cần máy thật ĐÃ XONG - chạy checklist trên máy thật CÒN LẠI)
  - Gia cố theo nền tảng: `requestPermissionInGesture()` gọi `Notification.requestPermission()` ĐỒNG BỘ trong cú bấm (Safari/iOS;
    hỗ trợ kiểu callback cũ) rồi mới subscribe; `sw.js` push-v2: không có `WindowClient.navigate` -> `postMessage`
    `azw-push-navigate`, trang tự chuyển (chỉ cùng origin).
  - `PushDiagnosticsCard` "Kiểm tra thiết bị": quyền, Service Worker, đăng ký, dịch vụ push (chỉ tên miền), khoá VAPID khớp, máy chủ
    đã ghi nhận, badge -> gợi ý cách sửa (`diagnosePush`) + "Sao chép thông tin" (`formatDiagnostics`, không lộ endpoint/khoá).
  - **`PUSH_DEVICE_TEST_CHECKLIST.md`**: chuẩn bị + 13 kịch bản thiết bị + 13 kịch bản tính năng + bảng tra lỗi. Đánh dấu GĐ 6 xong khi
    bảng mục 4 của checklist có kết quả đạt trên iPhone, Android, Windows, Mac.
