# PLAN: Cài đặt giao diện cá nhân - Giai đoạn 2 (cải tiến trang "Cài đặt")

> Đặt tại `AZ-Workbase Skills/PLAN_USER_SETTINGS_V2.md`. Căn cứ: code commit `a8dd7f5` (2026-12-03) - đã có trang
> `/cai-dat` bản 1 (Sáng/Tối, màu chủ đạo, font + upload font, sắp xếp & nhóm Sidebar).
> Phạm vi: 11 hạng mục cải tiến (#1-#8, #10-#12). **Bỏ #9 "Giao diện mặc định cho cả công ty"** (hiện đang dùng chung
> 1 giao diện mặc định rồi - không cần lớp cấu hình theo công ty).
> Thay thế: GĐ **S2/S3** của `PLAN_MOBILE_SIDEBAR.md` (tuỳ chỉnh Sidebar lưu `users.ui_preferences`) - đã được làm theo
> cách khác ở bản 1 (bảng `user_preferences`), xem mục 1.4.

---

## 0. Tóm tắt 1 trang

| # | Hạng mục | Giai đoạn | BE | Migration | Độ khó | Ước lượng |
|---|---|---|---|---|---|---|
| 2 | Chống nháy giao diện lúc tải trang | A | - | - | Trung bình | 0.5 ngày |
| 3 | Chế độ "Theo hệ thống" (Auto Sáng/Tối) | A | DTO | - | Thấp | 0.5 ngày |
| 1 | Dark mode hoàn chỉnh cho từng trang | B | - | - | Cao (nhiều file) | 3-4 ngày |
| 4 | Cỡ chữ + mật độ hiển thị (Gọn) | C | Có | Có | Trung bình | 1 ngày |
| 5 | Sidebar Tối / Sáng / Theo màu chủ đạo | D | Có | Có (chung C) | Thấp | 0.5 ngày |
| 6 | Ẩn mục menu ít dùng | D | Có | - (JSON) | Trung bình | 1 ngày |
| 7 | Ghim trang hay dùng (Yêu thích) | D | Có | - (JSON) | Trung bình | 1 ngày |
| 8 | Nhớ trạng thái mở/đóng từng nhóm | D | - | - | Thấp | 0.25 ngày |
| 12 | Kiểm tra font đủ dấu tiếng Việt khi upload | E | Có | Có | Trung bình | 1 ngày |
| 10 | Font dùng chung (Admin upload, mọi người chọn) | E | Có | Có + quyền mới | Trung bình | 1.5 ngày |
| 11 | Xuất / nhập cài đặt | F | - | - | Thấp | 0.5 ngày |

Tổng ước lượng: **~11 ngày công** (chưa gồm thời gian kiểm tay). Mỗi giai đoạn = 1 patch riêng, kiểm xong mới sang
giai đoạn sau. Thứ tự khuyến nghị: **0 → A → B → C → D → E → F** (A trước B vì B cần cơ chế chống nháy để kiểm
Dark mode cho đúng; C trước D vì 2 giai đoạn dùng chung 1 migration).

---

## 1. Hiện trạng (đã đọc code thật ở `a8dd7f5`)

### 1.1 Backend

| Hạng mục | Thực tế |
|---|---|
| Module | `backend/src/modules/user-preferences/` (controller, service, DTO, constants, spec 13 test) |
| Bảng `user_preferences` | 1 dòng/user (UNIQUE `user_id`, FK CASCADE): `theme_mode VARCHAR(10)` ('light'\|'dark'), `primary_color VARCHAR(9) NULL`, `font_family VARCHAR(60)` ('default' \| khoá font có sẵn \| `custom:<id>`), `sidebar_config JSON NULL` |
| Bảng `user_custom_fonts` | font tự upload: `name`, `file_name`, `format` (nhận diện bằng magic bytes), `size_bytes`, `data MEDIUMBLOB` (select:false) |
| API (chỉ `JwtAuthGuard`, không permission) | `GET/PUT/DELETE /me/preferences`, `GET/POST /me/fonts`, `GET /me/fonts/:id/file`, `DELETE /me/fonts/:id` |
| Giới hạn | màu HEX; font ∈ `BUILTIN_FONT_KEYS` (15 khoá) hoặc font tự upload của chính mình; file ≤ 2MB, ≤ 5 font/người; `sanitizeSidebarConfig` (key `^[a-z0-9][a-z0-9-]{0,59}$`, ≤ 120 key, ≤ 20 nhóm, tên ≤ 40) |
| Migration mới nhất | `1786524000000-CreateUserPreferences` → migration mới phải **> 1786524000000** (kiểm lại bằng `ls` trước khi tạo) |

### 1.2 Frontend

| Hạng mục | Thực tế |
|---|---|
| Áp theme | `components/providers/AppThemeProvider.tsx` (root layout): antd `ConfigProvider` với `darkAlgorithm`/`defaultAlgorithm`, token `colorPrimary`, `colorLink`, `fontFamily`; set `html[data-theme]`, `colorScheme`, `body.style.fontFamily/background` **sau khi mount** (`useSyncExternalStore` → lần render đầu luôn mặc định) |
| Store | `lib/stores/ui-prefs.store.ts` - zustand persist `localStorage['az-ui-prefs']` (kèm `userId`); `reset()` khi `logout`/`logoutLocal` |
| Đồng bộ | `lib/hooks/useUserPreferencesSync.ts` - `GET /me/preferences` 1 lần/phiên (staleTime 5 phút), đổi tài khoản → reset ngay |
| Sidebar | `lib/user-settings/sidebar.ts` (`resolveSidebar`, `groupItems`, `orderItems`, `DEFAULT_SIDEBAR_GROUPS` 9 nhóm; ở HEAD 22/12/2026 là 11 nhóm, gồm `market` "Thị trường" và `tools` "Công cụ" chứa trang Công cụ tài liệu `cong-cu-tai-lieu` thêm ở commit 2d6f74e) + test; `(dashboard)/layout.tsx` dựng `Menu` phẳng hoặc SubMenu theo nhóm; `openKeys` chỉ là state tạm (mất khi F5) |
| Trang | `(dashboard)/cai-dat/page.tsx` + `components/user-settings/{Appearance,Font,Sidebar}Settings.tsx` |
| Font | `lib/user-settings/fonts.ts` (15 font), `web-fonts.ts` (`@fontsource*` tự host), `custom-font-loader.ts` (FontFace từ ArrayBuffer) |
| Sider/Drawer | **Luôn tối** (`theme="dark"`, `#001529` - 9 chỗ ghi cứng trong layout/Drawer/preview) |
| Hướng dẫn | `guides-content/cai-dat.md` + `GUIDE_SLUG_BY_NAV_KEY['cai-dat']` |

### 1.3 Đo phạm vi Dark mode (đếm bằng grep, chỉ `app/` + `components/`, bỏ test)

| Loại ghi cứng | Số chỗ | Số file | Ghi chú |
|---|---|---|---|
| Tổng màu hex trong `style` (background/color/border) | 333 | 92 | Gồm cả màu NGỮ NGHĨA (xanh/đỏ trạng thái) - phần lớn GIỮ ĐƯỢC ở Dark |
| Nền sáng (`background: '#f…'/'#e…'/'#fff'`) | 23 | 18 | **Hỏng chắc chắn ở Dark** (mảng trắng giữa nền tối) |
| Chữ tối (`color: '#0…'`-`'#5…'`) | 98 | - | Chữ xám đậm/đen → **khó đọc trên nền tối** (⚠️ đếm thừa - xem ghi chú GĐ 0 bên dưới) |
| Viền sáng (`border…: '#f…'/'#e…'/'#d…'`) | 32 | - | Viền chói trên nền tối |
| Class Tailwind màu sáng (`bg-white`, `bg-gray-*`, `text-gray-*`) | 10 | - | vd màn chờ "Đang đồng bộ dữ liệu..." (`bg-gray-50`) |
| `globals.css` | 12 mã hex | 1 | `:root --background`, `.customer-table`, hint cuộn ngang... |

File nhiều nhất: `duyet-phep/page.tsx` (36), `chia-data/page.tsx` (27), `components/customers/StatModals.tsx` (15),
`nghi-phep/page.tsx` (11), `(auth)/account-status/page.tsx` (11), `NotificationRow.tsx` (9), `users/page.tsx` (9).

> **Số liệu CHUẨN (GĐ 0, đo theo độ sáng thật - `node frontend/scripts/find-hardcoded-colors.mjs`):**
> **nền sáng 25 · chữ tối 31 · viền sáng 36 - trong 46 file.** Cách đếm theo ký tự đầu mã hex ở bảng trên tính nhầm
> màu trạng thái (`#1677ff`, `#52c41a`… vẫn đọc tốt trên nền tối) nên "chữ tối 98" bị thổi phồng. Script mới phân loại
> theo relative luminance WCAG: nền L ≥ 0.80, chữ L ≤ 0.13, viền L ≥ 0.60. Top: `duyet-phep` (12), `chia-data` (10),
> `nghi-phep` (5), Trang chủ (4), `users` (3), `AuditDiffViewer` (3), `PeriodicTasksCalendarView` (3).

### 1.4 Ràng buộc kỹ thuật đã xác minh

- **CSP** (`frontend/next.config.js`): `script-src 'self' 'unsafe-inline'` → được phép chèn 1 script inline nhỏ chống
  nháy (không cần nonce); `font-src 'self' data:` → font phải tự host hoặc nạp bằng FontFace từ ArrayBuffer (như bản 1).
- **Màn chờ xác thực**: dashboard layout có "HYDRATION SHIELD" (spinner `bg-gray-50`) cho tới khi zustand auth nạp
  xong → nội dung antd thật luôn render SAU mount. Nháy chủ yếu nằm ở: nền `body`, màn chờ, trang `/login`.
- **CPU Vercel** (`PLAN_CPU_OPTIMIZATION_ROUND2.md`): không polling, không thêm request theo mỗi thao tác. Bản 1 đã
  thêm 1 request `GET /me/preferences`/phiên - giai đoạn 0 đánh giá gộp vào `GET /users/me` (đã cache 15 phút).
- **Permission**: cấu hình Sidebar chỉ SẮP XẾP/ẨN các mục đã qua `getVisibleNavItems` - không bao giờ làm hiện mục
  không có quyền (giữ nguyên ở mọi hạng mục dưới đây).
- **Plan cũ**: `PLAN_MOBILE_SIDEBAR.md` GĐ S2/S3 (cột `users.ui_preferences`, `PATCH /users/me/ui-preferences`) KHÔNG
  làm nữa - cập nhật mục 12 của plan đó thành "Thay bằng PLAN_USER_SETTINGS_V2 / bảng user_preferences".

---

## 2. Phạm vi

**Trong phạm vi:** 11 hạng mục ở mục 0, toàn bộ chỉ ảnh hưởng giao diện CỦA CHÍNH NGƯỜI DÙNG (riêng #10: Admin quản lý
kho font dùng chung).

**Ngoài phạm vi:**
- #9 Giao diện mặc định theo công ty (đã bỏ theo yêu cầu).
- Đổi Sidebar sang bên phải màn hình, theme theo từng trang, CSS tuỳ biến tự viết.
- Google Fonts dạng link (vướng CSP; giữ hướng "tải file → upload").
- Dark mode cho email/thông báo đẩy, file Excel/PDF xuất ra.

---

## 3. Nguyên tắc chung (áp dụng mọi giai đoạn)

1. **Permission luôn là luật cao nhất**: cài đặt chỉ sắp xếp / ẩn / ghim trong tập mục đã lọc quyền.
2. **Dữ liệu cá nhân**: endpoint `/me/*` chỉ dùng `userId` từ JWT, không nhận `userId` từ client.
3. **Không tăng tải**: không polling; lưu khi bấm/khi đổi lựa chọn (1 request), không lưu theo từng lần kéo;
   trạng thái thuần thiết bị (mở/đóng nhóm) chỉ lưu localStorage.
4. **Tương thích ngược**: `sidebar_config` có trường `v`; thiếu trường mới → coi như mặc định. FE đọc kiểu
   "có thì dùng, không có thì mặc định" để BE chưa deploy vẫn không vỡ FE.
5. **Migration**: timestamp > mới nhất, idempotent (`hasColumn`/`hasTable`), `down()` đối xứng. Người dùng tự chạy
   `migration:run` (backup DB trước), không tự chạy production.
6. **Mỗi giai đoạn 1 patch**, rebase trên `origin/main` mới nhất, có test, có ảnh chụp desktop (1366px) + mobile
   (390px) ở cả Sáng và Tối.
7. **Style mới viết inline hoặc qua token antd** khi liên quan hành vi quan trọng (bài học thanh Lưu sticky ở trang
   Phân quyền: CSS toàn cục có thể chưa được dev server nạp lại).

---

## 4. Thiết kế dữ liệu sau toàn bộ plan

### 4.1 Bảng `user_preferences` (thêm cột ở GĐ C - 1 migration chung cho C + D)

| Cột | Kiểu | Mặc định | Giá trị | Hạng mục |
|---|---|---|---|---|
| `theme_mode` | VARCHAR(10) | 'light' | 'light' \| 'dark' \| **'system'** (không cần migration - chỉ mở rộng DTO) | #3 |
| `font_size` | TINYINT UNSIGNED NULL | NULL (=14) | 13 \| 14 \| 15 \| 16 \| 18 | #4 |
| `density` | VARCHAR(12) | 'comfortable' | 'comfortable' \| 'compact' | #4 |
| `sidebar_theme` | VARCHAR(10) | 'dark' | 'dark' \| 'light' \| 'primary' | #5 |

Migration: `1786525000000-ExtendUserPreferencesDisplay` (ADD COLUMN nếu chưa có; `down()` DROP COLUMN).

### 4.2 `sidebar_config` JSON v2 (#6, #7)

```json
{
  "v": 2,
  "order": ["customers", "chia-data"],
  "groupsEnabled": true,
  "groups": [{ "id": "data", "name": "Khách hàng & Data", "keys": ["customers"] }],
  "hidden": ["nguon-media", "storage-img"],
  "favorites": ["customers", "cong-viec-dinh-ky"]
}
```

- `hidden`: ≤ 120 key; **không ẩn được** `home` (không phải nav key) và `cai-dat` (để luôn quay lại chỉnh được).
- `favorites`: ≤ 8 key, giữ thứ tự ghim; mục đã ghim **không lặp lại** trong nhóm/danh sách bên dưới (antd Menu không
  cho trùng `key`). Mục vừa ẩn vừa ghim → BE bỏ khỏi `hidden` (ghim thắng).
- `openGroups` **KHÔNG lưu BE** (#8 - lưu localStorage theo thiết bị, xem GĐ D).
- `sanitizeSidebarConfig` mở rộng: làm sạch 2 mảng mới, set `v: 2`. Bản v1 (không có `v`) đọc bình thường.

### 4.3 Font

| Thay đổi | Chi tiết | Hạng mục |
|---|---|---|
| `user_custom_fonts` thêm `vi_coverage TINYINT UNSIGNED NULL`, `vi_missing VARCHAR(255) NULL` | % ký tự tiếng Việt có trong font + danh sách ký tự thiếu (cắt 255) | #12 |
| Bảng mới `shared_fonts` | `id`, `name` (UNIQUE), `file_name`, `format`, `size_bytes`, `data MEDIUMBLOB`, `vi_coverage`, `vi_missing`, `created_by` (FK users SET NULL), `created_at` | #10 |
| Quyền mới `shared_fonts.manage` | nhị phân, seed role **admin** | #10 |
| Khoá font mới `shared:<id>` | `font_family` chấp nhận font dùng chung còn tồn tại | #10 |

Migration E: `1786526000000-AddFontCoverageAndSharedFonts` (2 cột + bảng + permission + role_permissions admin,
idempotent; `down()` xoá quyền, bảng, cột; đưa `font_family` đang là `shared:%` về 'default').

### 4.4 API sau toàn bộ plan

| Method | Route | Guard | GĐ |
|---|---|---|---|
| GET/PUT/DELETE | `/me/preferences` (thêm field mới) | JWT | A, C, D |
| POST | `/me/fonts` (trả thêm `viCoverage`, `viMissing`) | JWT | E |
| GET | `/fonts/shared` | JWT | E |
| GET | `/fonts/shared/:id/file` | JWT | E |
| POST | `/fonts/shared` (multipart, `name`) | JWT + `shared_fonts.manage` | E |
| PATCH | `/fonts/shared/:id` (đổi tên) | JWT + `shared_fonts.manage` | E |
| DELETE | `/fonts/shared/:id` | JWT + `shared_fonts.manage` | E |

Xuất/nhập (#11) **không thêm API** - xuất từ store FE, nhập qua `PUT /me/preferences` (đã validate).

*Bổ sung 22/12/2026 (commit 2d6f74e, nhóm A3):* `PUT /me/preferences` lần lưu **đầu tiên** bị gọi đồng thời (2 tab, bấm nhanh) không còn trả 500 vì `UNIQUE(user_id)`: request thua đọc lại dòng vừa tạo và chỉ áp field của chính nó (`user-preferences.service.ts#updateMine`).

---

## 5. Các giai đoạn

### GĐ 0 - Nền tảng dùng chung (0.5 ngày)

1. **Bảng quy đổi màu → token** (`lib/user-settings/theme-tokens.ts` + tài liệu trong file) dùng cho GĐ B:

   | Mã cũ thường gặp | Token antd thay thế |
   |---|---|
   | `#fff`, `#ffffff` (nền thẻ/khung) | `colorBgContainer` |
   | `#fafafa`, `#fafbfc`, `#f5f5f5`, `#f8fafc` | `colorFillQuaternary` / `colorBgLayout` |
   | `#f0f0f0`, `#eef0f2`, `#e8e8e8` (viền) | `colorBorderSecondary` |
   | `#d9d9d9`, `#e2e8f0` (viền đậm hơn) | `colorBorder` |
   | `#000`, `#262626`, `#0f172a`, `#1f1f1f` (chữ) | `colorText` |
   | `#595959`, `#334155`, `#475569` | `colorTextSecondary` |
   | `#8c8c8c`, `#94a3b8`, `#999` | `colorTextTertiary` |
   | `#bfbfbf`, `#cbd5e1` | `colorTextQuaternary` |
   | `#e6f4ff`, `#f0f7ff`, `#e6f7ff` (nền nhấn xanh) | `colorPrimaryBg` |
   | `#f6ffed` / `#fff7e6`, `#fffbe6` / `#fff1f0`, `#fff2f0` | `colorSuccessBg` / `colorWarningBg` / `colorErrorBg` |
   | `#52c41a`, `#faad14`, `#f5222d`, `#1677ff` (màu trạng thái) | **Giữ** hoặc `colorSuccess`/`colorWarning`/`colorError`/`colorPrimary` |

2. **Script đếm màu ghi cứng** `frontend/scripts/find-hardcoded-colors.mjs` (cùng regex mục 1.3, in theo file) + test
   **bánh cóc** `lib/user-settings/hardcoded-colors.test.ts`: số chỗ "nền sáng / chữ tối / viền sáng" chỉ được GIẢM
   so với baseline lưu trong file test (cùng tinh thần `nav-guide-coverage.test.ts`).
3. **(Tuỳ chọn - CPU)** Đánh giá gộp preferences vào `GET /users/me`: nếu gộp → bỏ 1 request/phiên. Điều kiện: không
   làm `/users/me` chậm (1 query PK), cache `ME_MAX_AGE_MS` 15 phút vẫn đúng (preferences đổi → `setQueryData` ME_KEY).
   Nếu không gộp: giữ nguyên, ghi lý do vào mục 12.
4. **Kiểm tra:** `tsc`, vitest; script in đúng số liệu mục 1.3.

### GĐ A - Chống nháy (#2) + Theo hệ thống (#3) (1 ngày)

**#2 Chống nháy**
- Thêm `<script>` inline nhỏ (≤ 1KB, bọc try/catch) trong `<head>` của `app/layout.tsx` - chạy TRƯỚC lần vẽ đầu:
  1. Đọc `localStorage['az-ui-prefs']` → `themeMode`, `primaryColor`, `fontFamily`, `fontSize` (sau GĐ C).
  2. Tính chế độ thật (`system` → `matchMedia('(prefers-color-scheme: dark)')`).
  3. Gắn `html[data-theme]`, `html.style.colorScheme`, CSS variables: `--az-bg`, `--az-text`, `--az-font` (font
     builtin lấy từ map rút gọn nhúng sẵn trong script; font custom/shared → dùng font dự phòng cho tới khi FontFace nạp xong).
- `globals.css`: `body { background: var(--az-bg, #fff); color: var(--az-text, #171717); font-family: var(--az-font, Arial, …) }`
  thay vì giá trị cố định; bỏ khối `@media (prefers-color-scheme: dark) :root {...}` cũ (đang làm nền tối theo OS dù
  người dùng chọn Sáng).
- Màn chờ "Đang đồng bộ dữ liệu" (dashboard layout) + `/login`, `/register`, `/account-status`: đổi `bg-gray-50`/màu cứng
  sang biến CSS ở trên → không còn chớp trắng khi đang ở Tối.
- `AppThemeProvider`: giữ cơ chế "render mặc định → áp sau mount" cho antd (tránh hydration mismatch), nhưng vì nền +
  font đã đúng từ script nên mắt không thấy nháy. Không dùng cookie + SSR (làm root layout thành dynamic → tăng CPU).
- Đồng bộ map font giữa `fonts.ts` và script: export `FONT_STACKS_FOR_BOOT` sinh từ `FONT_OPTIONS`, script được dựng
  bằng template string từ hằng số đó (1 nguồn), có test so khớp.

**#3 Theo hệ thống**
- BE: `THEME_MODES = ['light','dark','system']`, DTO `IsIn`; test service chấp nhận 'system'.
- FE: hàm thuần `resolveThemeMode(mode, prefersDark)` + test; `AppThemeProvider` nghe
  `matchMedia(...).addEventListener('change')` khi mode = 'system' (gỡ listener khi đổi mode).
- Trang Cài đặt: thẻ thứ 3 **"Theo hệ thống"** (minh hoạ nửa sáng nửa tối) + dòng phụ "Đang: Tối (theo Windows/macOS)".
- **Kiểm tra:** Playwright `emulateMedia({ colorScheme: 'dark' })` → mode 'system' ra Tối; đổi sang 'light' →
  Sáng ngay không chờ F5; chụp khung hình đầu tiên (`page.screenshot` ngay sau `goto` với `waitUntil: 'commit'`) ở
  chế độ Tối → nền không trắng.

### GĐ B - Dark mode hoàn chỉnh (#1) (3-4 ngày)

- Làm theo **đợt giống rà soát mobile** (mỗi đợt 1 patch, chụp Sáng + Tối):

  | Đợt | Trang / thành phần |
  |---|---|
  | B1 | Khung chung: `globals.css` (12 mã), màn chờ, `(auth)/*` (login, register, account-status), `MobileRecordList`, `PageHeader`, `HorizontalScrollHint`, `CountBadge`, Modal/Drawer dùng chung |
  | B2 | Trang chủ, Khách hàng (`StatModals`, `StatsCards`, `CustomerPeriodStats`, bảng), Chia Data (27 chỗ) |
  | B3 | Công việc định kỳ (Kanban, Calendar, Checklist), Lịch sử, Hiệu suất, Trạng thái công việc |
  | B4 | Nghỉ phép (11), Duyệt phép (36), Loại phép, Máy chấm công |
  | B5 | Thông báo (`NotificationRow`, `NotificationDetailModal`), Gửi/Đã gửi, Hướng dẫn (`GuideMarkdown`, demo-kit), Profile, Nhóm tôi quản lý |
  | B6 | Báo cáo (doanh số, KPI Fanpage, data lỗi - biểu đồ recharts), Fanpage, UTM, Nguồn, Nhóm liên kết |
  | B7 | Tổ chức + Hệ thống (Nhân viên, Phòng ban, Vị trí, Phân quyền - thanh Lưu sticky `#fffbe6`, Audit `AuditDiffViewer`, Bảo mật, Sức khoẻ, Thùng rác, Lưu trữ ảnh) |

- Quy tắc sửa:
  1. Dùng `theme.useToken()` + bảng quy đổi GĐ 0; KHÔNG viết `isDark ? '#…' : '#…'` rải rác (trừ chỗ không có token tương đương - ghi chú lý do).
  2. Màu trạng thái (Tag xanh/đỏ/vàng, màu Role/Phòng ban do người dùng chọn) **giữ nguyên**; nền nhấn nhạt đi kèm
     → token `*Bg`.
  3. Biểu đồ recharts: lưới/trục/tooltip lấy `colorBorderSecondary`, `colorTextSecondary`, `colorBgElevated`.
  4. Ảnh/logo nền trong suốt: kiểm tra độ nổi trên nền tối (logo footer).
  5. Độ tương phản chữ ≥ **4.5:1** (WCAG AA) ở cả 2 chế độ - kiểm bằng DevTools/axe trên các trang đại diện.
- Test bánh cóc GĐ 0 cập nhật baseline giảm dần sau mỗi đợt (test đỏ cả khi TĂNG lẫn khi GIẢM mà quên hạ baseline);
  mục tiêu cuối: **nền sáng = 0, viền sáng = 0**, chữ tối chỉ còn chỗ có lý do (ghi chú `dark-ok: …` trên cùng dòng).
- Lưu ý: màu tím đậm `#722ed1` dùng làm MÀU CHỮ bị đếm là "chữ tối" (L≈0.10, chỉ ~3:1 trên nền tối) - đúng, cần đổi
  sang token/màu sáng hơn ở Dark.
- **Kiểm tra mỗi đợt:** chụp 1366px + 390px × Sáng/Tối cho từng trang; mở mọi Modal/Drawer chính; không có mảng trắng,
  chữ đọc được, không đổi logic.

### GĐ C - Cỡ chữ + mật độ hiển thị (#4) (1 ngày)

- BE: migration 4.1 (`font_size`, `density`, kèm `sidebar_theme` cho GĐ D); DTO `fontSize ∈ {13,14,15,16,18} | null`,
  `density ∈ {comfortable, compact}`; test.
- FE `AppThemeProvider`:
  - `token.fontSize = fontSize ?? 14` (antd tự suy ra `fontSizeSM/LG`, chiều cao control...).
  - `density = compact` → thêm `antdTheme.compactAlgorithm` vào mảng `algorithm` (kết hợp được với dark).
- Trang Cài đặt (tab "Giao diện & màu" → mục mới **"Chữ & mật độ"**): Segmented cỡ chữ (Nhỏ 13 / Vừa 14 / Lớn 15 /
  Rất lớn 16 / Cực lớn 18) + Segmented mật độ (Thoải mái / Gọn) + khung xem trước (1 bảng 3 dòng, 1 form 2 ô, nút).
- Lưu ý đã biết: các chỗ `fontSize: 12/13` ghi cứng trong trang (rất nhiều, phần lớn là chú thích phụ) **không** phóng
  to theo - chấp nhận ở GĐ này; ghi vào mục 9 (rủi ro) và cân nhắc đợt sau đổi sang `token.fontSizeSM`.
- Script chống nháy (GĐ A) đọc thêm `fontSize` để đặt `font-size` cho `body`.
- **Kiểm tra:** 18px + Gọn + Tối trên Khách hàng, Công việc định kỳ (Kanban), Phân quyền (ma trận), mobile 390px: không
  tràn ngang toàn trang, nút không chồng chữ.

### GĐ D - Sidebar nâng cao (#5, #6, #7, #8) (2.5 ngày)

**#5 Sidebar Tối / Sáng / Theo màu chủ đạo**
- `sidebar_theme` (cột ở GĐ C). Layout: `Sider theme` + `Menu theme` = 'dark' | 'light'; 'primary' = `theme="dark"`
  bọc `ConfigProvider components.Menu { darkItemBg, darkSubMenuItemBg, darkItemSelectedBg, … }` tính từ `colorPrimary`
  (đậm hơn 2 bậc bằng `@ant-design/colors` `generate()`), nền Sider tương ứng.
- Thay 9 chỗ `#001529` (layout Sider, Drawer mobile header/body, tiêu đề "AZWorkbase", khung xem trước ở Cài đặt) bằng
  hằng số/hàm `sidebarColors(sidebarTheme, token)`.
- Ở chế độ Sáng + sidebar 'light': thêm viền phải `colorBorderSecondary` để tách khỏi nội dung.

**#6 Ẩn mục menu ít dùng**
- `SidebarSettings`: mỗi dòng thêm nút 👁 (ẩn/hiện); mục ẩn chuyển vào khối **"Đã ẩn (N)"** ở cuối, bấm để hiện lại.
  Không cho ẩn `cai-dat` (nút disabled + tooltip "Luôn hiện để quay lại chỉnh").
- `resolveSidebar` loại mục trong `hidden` khỏi Sider/Drawer. Mục ẩn **vẫn** ở Trang chủ (thẻ) và Ctrl+K → không bao giờ
  "mất đường vào trang".
- Trang chủ: (tuỳ chọn) thêm nhãn nhỏ "Đã ẩn khỏi menu" trên thẻ trang bị ẩn.

**#7 Ghim trang hay dùng (Yêu thích)**
- `SidebarSettings`: nút ⭐ mỗi dòng (tối đa 8); khối **"Yêu thích"** riêng có kéo thả sắp xếp.
- Sidebar thật: ngay dưới "Trang chủ" là nhóm **"Yêu thích"** (type `group` - tiêu đề nhỏ, không thu gọn; khi Sider
  thu gọn hiện như icon thường + Divider). Mục ghim không lặp lại ở dưới.
- Ghim nhanh ngoài trang Cài đặt (tuỳ chọn, cùng GĐ): Ctrl+K có hành động "⭐ Ghim trang hiện tại" / "Bỏ ghim".
- Trang chủ: thẻ các trang Yêu thích lên đầu.

**#8 Nhớ trạng thái mở/đóng nhóm**
- `localStorage['az-sidebar-open:<userId>']` = mảng id nhóm đang mở (theo thiết bị, KHÔNG gửi BE - tránh request khi
  bấm mở/đóng). Khởi tạo: có giá trị lưu → dùng; chưa có → mở nhóm chứa trang hiện tại (như bản 1). Vào trang thuộc
  nhóm đang đóng → tự mở thêm nhóm đó (không đóng các nhóm khác). Xoá khi đăng xuất cùng `reset()`.
- Tuỳ chọn trong Cài đặt > Sidebar: **"Chỉ mở 1 nhóm một lúc"** (accordion) - lưu chung localStorage.

**BE cho D:** mở rộng `sanitizeSidebarConfig` (v2: `hidden` ≤ 120, `favorites` ≤ 8, ghim thắng ẩn, `cai-dat` không bị ẩn)
+ test; DTO `sidebarTheme`.

**FE test:** `sidebar.test.ts` thêm: ẩn mục, không ẩn được `cai-dat`, ghim không lặp, ghim mục không có quyền → bị bỏ,
cấu hình v1 vẫn đọc được, nhóm rỗng sau khi ẩn hết mục → ẩn nhóm.

**Kiểm tra:** 3 kiểu sidebar × Sáng/Tối × mở/thu gọn × mobile Drawer; F5 giữ nhóm đang mở; tài khoản quyền thấp không
thấy mục ẩn/ghim của quyền cao (cùng máy, đổi tài khoản).

### GĐ E - Font: kiểm tra tiếng Việt (#12) + Font dùng chung (#10) (2.5 ngày)

**#12 Kiểm tra đủ dấu tiếng Việt khi upload**
- BE dùng thư viện **`fontkit`** (MIT; đọc được TTF/OTF/WOFF/WOFF2) - kiểm `font.hasGlyphForCodePoint(cp)` cho bộ ký tự
  tiếng Việt chuẩn: 134 ký tự = 67 chữ thường + 67 chữ hoa có dấu (ă â ê ô ơ ư; 12 nguyên âm a ă â e ê i o ô ơ u ư y
  với 5 dấu thanh sắc/huyền/hỏi/ngã/nặng; đ), hằng
  số `VIETNAMESE_CHARS` trong `user-preferences.constants.ts`.
- Kết quả lưu `vi_coverage` (0-100) + `vi_missing` (≤ 255 ký tự); trả trong response upload và danh sách font.
- Hành vi: coverage < 100 **không chặn** - FE hiện cảnh báo "Font thiếu N ký tự tiếng Việt: ặ ẫ …" kèm nút **Vẫn dùng** /
  **Xoá font**; coverage 100 → nhãn xanh "Đủ dấu tiếng Việt". Font parse lỗi (hỏng file) → 400 như hiện tại.
- An toàn: parse trong try/catch, file đã giới hạn 2MB; ghi log cảnh báo nếu parse > 500ms.
- Font upload trước GĐ E (cột NULL): FE hiện "Chưa kiểm tra" + nút **Kiểm tra lại** (`POST /me/fonts/:id/check`, tính và lưu).

**#10 Font dùng chung**
- Migration 4.3 (bảng `shared_fonts`, quyền `shared_fonts.manage` → admin). `PERMISSIONS.md` + `RESOURCE_LABEL`
  ('shared_fonts' → "Font dùng chung") + contract test quyền (theo mẫu `fanpage-kpi-permissions.contract.spec.ts`).
- Module BE `shared-fonts` (controller/service/spec): giới hạn 10 font dùng chung, 2MB/file, tên UNIQUE, kiểm tiếng Việt
  như #12, ghi Audit (`CREATE_SHARED_FONT`, `DELETE_SHARED_FONT`, `RENAME_SHARED_FONT`) qua `AuditService`.
- Xoá font dùng chung → `UPDATE user_preferences SET font_family='default' WHERE font_family='shared:<id>'` trong cùng
  transaction; trả số người bị ảnh hưởng để FE báo "N người đang dùng font này sẽ về mặc định" (hỏi xác nhận trước:
  `GET /fonts/shared/:id/usage`).
- `font_family` chấp nhận `shared:<id>` nếu font còn tồn tại (service user-preferences gọi `SharedFontsService.exists`).
- FE: `FontSettings` thêm khối **"Font của công ty"** (ai cũng thấy & chọn); người có `shared_fonts.manage` thấy thêm
  nút Upload / Đổi tên / Xoá. Loader tổng quát `loadFont({ kind: 'custom' | 'shared', id })`, family name
  `AZ Shared Font <id>`. Cache file: `Cache-Control: private, max-age=86400` + `ETag` (hash) để trình duyệt không tải lại.
- Cập nhật `guides-content/cai-dat.md` (mục Font của công ty, ý nghĩa nhãn kiểm tra tiếng Việt).

**Kiểm tra:** upload font thiếu dấu (vd font Latin thuần) → cảnh báo đúng số ký tự; Admin upload font chung → user
thường thấy & dùng được, không thấy nút quản lý; xoá font chung đang dùng → user đó tự về mặc định ở lần tải sau; quyền
bị thu hồi → 403 ở API quản lý.

### GĐ F - Xuất / nhập cài đặt (#11) (0.5 ngày)

- **Xuất**: nút "Xuất cài đặt" (tab mới **"Sao lưu"** ở trang Cài đặt) →
  - Tải file `azworkbase-giao-dien-<ten>-<yyyyMMdd>.json`:
    `{ "app": "azworkbase", "type": "ui-settings", "v": 2, "exportedAt": "…", "data": { themeMode, primaryColor, fontFamily, fontSize, density, sidebarTheme, sidebarConfig } }`.
  - Hoặc **"Sao chép mã"**: chuỗi base64 (UTF-8 an toàn) để dán qua Zalo/Slack.
  - Font tự upload (`custom:<id>`) **không mang theo được** (file thuộc tài khoản) → ghi `fontFamily: "default"` + cờ
    `customFontName` để báo người nhập.
- **Nhập**: chọn file / dán mã → kiểm tra (`app`, `type`, `v ≤ 2`, kiểu từng trường - hàm thuần `parseSettingsExport`
  + test) → màn **xem trước thay đổi** (bảng Hiện tại → Sau khi nhập) + checkbox chọn phần áp dụng
  (Giao diện & màu / Chữ & mật độ / Font / Sidebar) → `PUT /me/preferences`.
- Mục Sidebar không có quyền ở tài khoản nhập → tự bỏ qua (resolveSidebar lọc quyền như mọi lúc) + dòng thông báo
  "N mục không áp dụng vì bạn không có quyền".
- Không thêm API; BE đã validate mọi trường.
- **Kiểm tra:** xuất ở tài khoản Admin → nhập ở tài khoản Employee: giao diện đổi đúng, mục quản trị không hiện; file
  hỏng/sai định dạng → báo lỗi rõ, không gọi API.

---

## 6. Phụ thuộc & thứ tự

```
GĐ 0 ──► A ──► B (B1…B7)
          └──► C ──► D
                └──► E ──► F
```

- B cần A (kiểm Dark không bị nháy) và bảng token GĐ 0.
- D dùng migration của C (`sidebar_theme`).
- F xuất cả trường của C, D, E → làm cuối.
- B có thể chạy song song với C/D nếu 2 người làm (khác file); 1 người làm thì theo thứ tự trên.

---

## 7. Chiến lược kiểm thử (3 tầng)

1. **Unit / service**
   - BE (jest): `sanitizeSidebarConfig` v2, DTO mở rộng, `detectFontFormat` + kiểm tiếng Việt (fixture: 1 font đủ dấu,
     1 font Latin thuần - lấy từ `@fontsource`, file nhỏ), `SharedFontsService` (giới hạn, quyền, xoá → reset người dùng).
   - FE (vitest): `resolveThemeMode`, `resolveSidebar` (ẩn/ghim/v1), `parseSettingsExport`, map font boot script khớp
     `FONT_OPTIONS`, test bánh cóc màu ghi cứng.
2. **Trình duyệt tự động** (Playwright, API giả lập có trạng thái như bản 1): mỗi GĐ 1 script - thao tác thật (bấm,
   kéo thả, upload) + chụp 1366px/390px × Sáng/Tối; kiểm `getComputedStyle(body)`, `document.fonts`, khung hình đầu.
3. **Kiểm tay** trên máy bạn với dữ liệu thật: theo checklist mục 8; riêng Dark mode mở từng trang theo đợt B.

---

## 8. Checklist chi tiết theo giai đoạn

### 8.1 GĐ 0
- [ ] Script đếm màu in đúng số liệu mục 1.3
- [ ] Test bánh cóc chạy và đang xanh với baseline hiện tại
- [ ] Quyết định gộp `/me/preferences` vào `/users/me` (có/không + lý do) ghi vào mục 12

### 8.2 GĐ A
- [ ] F5 ở chế độ Tối: không chớp trắng (màn chờ, /login, nội dung)
- [ ] Font đã chọn có hiệu lực ngay khung hình đầu (font builtin)
- [ ] 'Theo hệ thống': đổi Windows/macOS sang Tối → app đổi theo không cần F5
- [ ] Đăng xuất → trang /login về Sáng mặc định (không lộ giao diện người trước)
- [ ] Không có cảnh báo hydration mismatch trong console

### 8.3 GĐ B (mỗi đợt)
- [ ] Mọi trang trong đợt: Sáng không đổi so với trước; Tối không có mảng trắng/viền chói
- [ ] Modal/Drawer/Popover/Dropdown/Tooltip của trang đều tối
- [ ] Biểu đồ đọc được (trục, lưới, tooltip)
- [ ] Tương phản chữ ≥ 4.5:1 ở các trang đại diện
- [ ] Baseline bánh cóc giảm, test xanh

### 8.4 GĐ C
- [ ] 5 cỡ chữ × 2 mật độ áp ngay, lưu, F5 giữ nguyên
- [ ] 18px + Gọn: không tràn ngang toàn trang ở 390px, bảng/Kanban/ma trận quyền dùng được
- [ ] Migration chạy & revert sạch trên DB thử

### 8.5 GĐ D
- [ ] 3 kiểu Sidebar × Sáng/Tối × thu gọn/mở rộng × mobile Drawer
- [ ] Ẩn mục: biến mất khỏi Sidebar, vẫn có ở Trang chủ + Ctrl+K; không ẩn được "Cài đặt"
- [ ] Ghim: tối đa 8, sắp xếp được, không lặp, mục mất quyền tự biến mất khỏi Yêu thích
- [ ] Mở/đóng nhóm giữ sau F5; đổi tài khoản không mang trạng thái theo
- [ ] Cấu hình v1 cũ của người đã lưu ở bản 1 vẫn hiển thị đúng

### 8.6 GĐ E
- [ ] Font đủ dấu → nhãn xanh; font thiếu → cảnh báo đúng ký tự, vẫn cho dùng nếu chọn
- [ ] Font cũ (trước GĐ E) → "Chưa kiểm tra" + Kiểm tra lại hoạt động
- [ ] Admin: upload/đổi tên/xoá font chung; Audit ghi đủ
- [ ] User thường: thấy & chọn font chung, không thấy nút quản lý, gọi API quản lý → 403
- [ ] Xoá font chung đang được dùng: hỏi xác nhận với số người ảnh hưởng; người đó về mặc định
- [ ] Phân quyền: "Font dùng chung" hiện đúng nhãn trong ma trận quyền

### 8.7 GĐ F
- [ ] Xuất file + sao chép mã; nhập lại ở cùng tài khoản → không có thay đổi
- [ ] Nhập chéo Admin → Employee: mục không có quyền bị bỏ qua, có thông báo
- [ ] File hỏng / sai `type` / `v` cao hơn → báo lỗi, không gọi API
- [ ] Chọn từng phần (chỉ Sidebar...) hoạt động

### 8.8 Chung mọi giai đoạn (trước khi báo "xong")
- [ ] `tsc --noEmit` BE + FE sạch; jest/vitest liên quan xanh; eslint không thêm lỗi mới ở file đã sửa
- [ ] Patch dựng trên `origin/main` mới nhất, `git am` thử trên bản clone sạch
- [ ] Ảnh chụp desktop + mobile × Sáng/Tối gửi kèm
- [ ] Cập nhật `guides-content/cai-dat.md` nếu đổi hành vi người dùng thấy
- [ ] Đánh dấu tiến độ mục 12

---

## 9. Rủi ro & lưu ý

| Rủi ro | Ảnh hưởng | Cách xử lý |
|---|---|---|
| Hydration mismatch khi áp theme trước mount | Cảnh báo console, React vẽ lại cây | Antd vẫn áp sau mount; script chỉ đụng `html`/`body`/CSS var (ngoài cây React) |
| Script inline bị CSP chặn khi siết CSP sau này (bỏ `'unsafe-inline'`) | Quay lại nháy | Khi siết CSP chuyển sang nonce (Next middleware) - ghi chú trong `next.config.js` cạnh dòng `script-src` |
| Dark mode sót chỗ ở trang ít dùng | Mảng trắng | Test bánh cóc + rà theo đợt; người dùng báo → sửa nhanh |
| Màu do người dùng chọn (Role/Phòng ban/Tag) quá tối trên nền tối | Khó đọc | Antd Tag tự xử lý nền/viền; tag màu tuỳ chỉnh → cân nhắc tăng sáng khi Dark (đợt B7) |
| `fontSize` ghi cứng trong trang không phóng to (#4) | Cỡ chữ không đồng đều | Chấp nhận ở GĐ C; đợt sau đổi `fontSize: 12` → `token.fontSizeSM` |
| `compactAlgorithm` làm chật ma trận quyền / Kanban | Khó bấm trên mobile | Mobile tối thiểu vùng bấm 32px; kiểm 8.4 |
| Font dùng chung làm DB phình (MEDIUMBLOB) | Dung lượng DB | Giới hạn 10 × 2MB = 20MB; theo dõi ở trang Sức khoẻ hệ thống (bảng `shared_fonts`) |
| `fontkit` tăng cold start BE | CPU/thời gian khởi động | `require` lười trong hàm kiểm (giống `aws-s3-loader`), chỉ nạp khi có upload |
| Bản quyền font upload | Pháp lý | Hướng dẫn đã nêu "chỉ dùng font có quyền"; font dùng chung do Admin chịu trách nhiệm |
| Xuất/nhập bị dùng để chèn dữ liệu rác | Lỗi hiển thị | BE validate toàn bộ như PUT thường; FE `parseSettingsExport` chặn sớm |

---

## 10. Rollback

- Mỗi GĐ 1 commit/patch riêng → `git revert` từng GĐ độc lập.
- Migration C, E có `down()`; lỗi → `migration:revert`. FE đọc trường mới kiểu "có thì dùng" nên revert BE không vỡ FE.
- GĐ A: lỗi script → xoá thẻ `<script>` (1 dòng) là về hành vi bản 1.
- Người dùng có cấu hình hỏng: nút **Khôi phục mặc định** (đã có) hoặc Admin `DELETE FROM user_preferences WHERE user_id = ?`
  (dữ liệu, không đổi cấu trúc).

---

## 11. Definition of Done

Một giai đoạn được coi là xong khi: đủ checklist mục 8 của GĐ đó + mục 8.8; người dùng (bạn) kiểm tay trên dữ liệu thật
và xác nhận; patch đã push lên `main`; mục 12 được đánh dấu.

---

## 12. Tiến độ

- [x] GĐ 0 - Nền tảng (2026-12-03): `lib/user-settings/theme-tokens.ts` (bảng hex → token), `scripts/find-hardcoded-colors.mjs`
  (+ `.d.mts`), test bánh cóc `lib/user-settings/hardcoded-colors.test.ts` (BASELINE 25/31/36).
  **Quyết định gộp `/users/me`: KHÔNG gộp** - thay bằng đưa `['me','preferences']` vào whitelist `query-persist`
  + staleTime 15 phút (bằng ME_MAX_AGE_MS) → F5 trong 15 phút **0 request** (đo bằng Playwright), không phải sửa BE,
  không ghép module users với user-preferences.
- [x] GĐ A - #2 Chống nháy · #3 Theo hệ thống (2026-12-03): `lib/user-settings/boot-script.ts` (script inline trong
  `<head>`, `<html suppressHydrationWarning>`), biến CSS `--az-bg/--az-text/--az-text-secondary/--az-font` ở `globals.css`
  (bỏ khối `prefers-color-scheme` cũ), màn chờ dashboard theo biến CSS; `lib/user-settings/theme-mode.ts`
  (`resolveThemeMode`, `SHELL_COLORS`) + `lib/hooks/useResolvedThemeMode.ts`; BE `THEME_MODES` thêm 'system'
  (không migration) + DTO spec; thẻ "Theo hệ thống" ở Cài đặt. Trang /login, /register… giữ Sáng (đăng xuất xoá cài
  đặt - đúng thiết kế). Kiểm: khung hình đầu sau F5 đã Tối + đúng font, đổi chế độ máy → app đổi không F5, 0 cảnh báo hydration.
- [x] GĐ B - #1 Dark mode (2026-12-03, làm gộp B1-B7 trong 1 patch):
  - Hạ tầng: `lib/user-settings/themed-colors.ts` - `themeBg/themeText/themeBorder(hex)` trả chuỗi CSS dùng được Ở BẤT KỲ
    ĐÂU (không cần hook): màu trung tính -> `var(--az-c-<token>, hex)`; màu có sắc -> `color-mix(... var(--az-tint-mix) / var(--az-ink-mix))`
    (Tối giữ ~14% sắc nền nhấn, pha sáng chữ màu 45%). AppThemeProvider gắn `--az-c-*` lên `<html>` từ `theme.getDesignToken()`
    (trộn sẵn token trong suốt thành màu ĐẶC - an toàn cho phần tử sticky; Sáng ra đúng mã cũ #fafafa/#595959/#f0f0f0, có test).
  - Script đếm đọc cả biểu thức (ternary, template, gradient có dấu phẩy) + nền `rgba(255,255,255,≥0.5)`; số thật trước khi
    sửa: nền 36 · chữ 33 · viền 41 (47 file) -> **0 · 0 · 0**; BASELINE test bánh cóc = 0 (màu mới phải đi qua 3 hàm trên).
  - Ngoài style inline: `globals.css` (highlight thông báo, nhóm trùng SĐT, chỉ dẫn cuộn ngang theo biến CSS; recharts trục/
    lưới/tooltip/legend ở Tối), Tailwind `dark:` theo `data-theme` (`@custom-variant`) cho trang lỗi / 404 / global-error,
    nền thẻ Task theo màu (`getTaskCardBackground` bọc `themeBg` ở 3 nơi gọi), `bg-white` ở Duyệt phép.
  - Kiểm: chụp 36 trang × (1366px + 390px) ở Tối; Sáng chụp lại không đổi. Trang /login, /register giữ Sáng (đăng xuất xoá cài đặt).
- [x] GĐ C - #4 Cỡ chữ + mật độ (migration `1786525000000`)
  - BE: migration thêm `font_size` (TINYINT NULL), `density` (VARCHAR 12, 'comfortable'), `sidebar_theme` (VARCHAR 10,
    'dark' - **cột cho GĐ D**, API đã nhận/trả). DTO `IsIn`; giá trị lạ trong DB -> mặc định; test BE.
  - FE `lib/user-settings/display.ts`: **không** dùng thẳng `compactAlgorithm` (nó giảm luôn chữ 2px: 18px + Gọn = 14px) mà
    dùng `compactKeepFontAlgorithm` = compact nhưng giữ token `fontSize*/lineHeight*/fontHeight*`. `fontSizeSM = max(12, fs-2)`
    (cỡ 13 mặc định antd ra SM 10px - quá nhỏ). Test: mặc định đúng như cũ (14/32/16), Gọn giữ chữ, kết hợp Tối.
  - Script chống nháy **không** cần đọc `fontSize`: antd chỉ vẽ sau mount và CSS gốc không đặt `font-size` cho body, nên
    không có bước nhảy cỡ chữ đáng kể - bỏ bước này so với kế hoạch.
  - Trang Cài đặt: thẻ "Chữ & mật độ hiển thị" (Segmented cỡ chữ có "Aa" theo cỡ thật, Segmented mật độ + mô tả, khung xem
    trước ô nhập/Select/nút/bảng 3 dòng). Hướng dẫn `guides-content/cai-dat.md` cập nhật.
- [x] GĐ D - #5 Sidebar theme · #6 Ẩn mục · #7 Yêu thích · #8 Nhớ mở/đóng nhóm (không cần migration - dùng cột `sidebar_theme` của GĐ C + JSON `sidebar_config` v2)
  - BE `sanitizeSidebarConfig` v2: `favorites` ≤ 8 giữ thứ tự, `hidden` ≤ 120, ghim thắng ẩn, `cai-dat` không ẩn được, luôn trả
    `v: 2`; bản v1 đọc bình thường. Test.
  - FE `lib/user-settings/sidebar.ts`: `resolveSidebar` trả thêm `favorites`, bỏ mục ẩn/ghim khỏi thân menu, nhóm hết mục thì
    ẩn; `toggleFavorite`. `sidebar-theme.ts` (`sidebarColors`: Tối = `#001529` như cũ, Sáng = nền nội dung + viền, Theo màu
    chủ đạo = trộn màu chủ đạo với đen 60% + token `components.Menu`) - dùng chung Sider, Drawer mobile, khung xem trước,
    vòng nền số đếm (CountBadge qua `--az-sider-bg`). Không thêm phụ thuộc `@ant-design/colors` (tự trộn màu `mixHex`).
  - `sidebar-open.ts`: nhóm đang mở lưu `localStorage['az-sidebar-open:<userId>']`, xoá khi đăng xuất (`reset()`); "Chỉ mở 1
    nhóm" lưu ở `az-ui-prefs.sidebarAccordion` (chỉ trên máy, không gửi BE). Vào trang ở nhóm đang đóng -> tự mở thêm.
  - Cài đặt > Sidebar: thẻ Kiểu Sidebar (áp ngay), công tắc Chỉ mở 1 nhóm, khối Yêu thích (kéo thả trong khối), nút ☆/👁
    mỗi dòng, khối Đã ẩn (bấm để hiện lại). Ctrl+K: "Ghim trang hiện tại" (hoặc phím `*`). Trang chủ: trang ghim lên đầu
    (ngôi sao), trang ẩn có nhãn "Đã ẩn khỏi menu".
- [x] GĐ E - #12 Kiểm tra tiếng Việt · #10 Font dùng chung (migration `1786526000000`, quyền `shared_fonts.manage`)
  > ⚠️ **Cần rà soát lại (22/12/2026, commit 2d6f74e):** `shared-fonts.service.ts` được sửa: tên file tiếng Việt bị multer đọc nhầm latin1 nay giải mã lại đúng (S5, `decodeMultipartFileName`); upload/đổi tên song song cùng tên trả 409 thay vì 500 (S6). Còn mở (S11, chưa sửa): giới hạn 10 font dùng chung đếm `count()` rồi mới insert, 2 Admin upload cùng lúc có thể vượt 10.
  - BE thêm phụ thuộc `fontkit` (+ `@types/fontkit` dev). `font-coverage.ts` kiểm 134 ký tự (`VIETNAMESE_CHARS`), file đúng
    magic bytes nhưng hỏng -> 400; log cảnh báo nếu > 500ms. Font mẫu test tự dựng bằng fontTools ở
    `user-preferences/__fixtures__/` (đủ dấu / Latin thuần, < 10KB).
  - `POST /me/fonts/:id/check` cho font cũ (cột NULL). `font_family` nhận `shared:<id>` nếu font còn tồn tại.
  - Module `shared-fonts`: list/file (ai đăng nhập cũng được, file có `ETag` + 304), usage/upload/rename/delete
    (`shared_fonts.manage`); 10 font, 2MB, tên UNIQUE (409), Audit `CREATE/RENAME/DELETE_SHARED_FONT`; xoá = đưa người
    đang dùng về 'default' trong cùng transaction. Contract test quyền; nhãn `shared_fonts` + nhãn Audit ở FE; PERMISSIONS.md.
  - FE: loader chung `loadFont({kind,id})`, family `AZ Shared Font <id>`; Font chữ: khối "Font của công ty", nhãn
    Đủ dấu / Thiếu N ký tự / Chưa kiểm tra + Kiểm tra lại, hộp thoại "Vẫn dùng / Xoá font" sau khi upload font thiếu dấu.
- [x] GĐ F - #11 Xuất / nhập cài đặt (chỉ FE, không thêm API / migration)
  - `lib/user-settings/settings-export.ts` (thuần + test): `buildSettingsExport` (font `custom:` -> 'default' + `customFontName`;
    font `shared:` giữ nguyên), mã base64 UTF-8, `exportFileName` không dấu, `parseSettingsExport` (nhận cả JSON lẫn mã; sai
    app/type, v > 2, JSON hỏng -> lỗi; trường lẻ sai kiểu -> bỏ + cảnh báo), `changedSections` (Sidebar v1/v2 tương đương
    không tính là đổi), `buildImportPayload` theo phần chọn, `countUnavailableSidebarKeys`.
  - Tab **Sao lưu** (`SettingsBackup`): Tải file / Sao chép mã; Nhập file hoặc dán mã -> bảng Hiện tại → Sau khi nhập + chọn
    4 phần -> `PUT /me/preferences`. Font công ty trong file đã bị xoá -> về mặc định kèm cảnh báo.
- [x] Sau GĐ F (2026-12-04) - **Xem trước rồi mới lưu** (chống spam request): màu / chế độ / font / cỡ chữ / mật độ / kiểu
  Sidebar ghi vào `ui-prefs.store.preview` (KHÔNG persist) -> `AppThemeProvider`, `useResolvedThemeMode`, layout đọc qua
  `useEffectivePref` nên toàn giao diện đổi ngay nhưng 0 request; thanh nổi "Đang xem trước N thay đổi" + **Lưu thay đổi**
  (1 `PUT` gộp) / **Huỷ**. Rời trang (unmount) hoặc F5 = bỏ nháp (`beforeunload` hỏi trước). Chọn lại đúng giá trị đã
  lưu -> tự bỏ khỏi nháp. Không đổi: Lưu Sidebar (sắp xếp/nhóm/ghim/ẩn), upload/xoá font, Khôi phục mặc định, Nhập cài đặt
  (đều đã là thao tác có nút xác nhận riêng). Test: store + trang (`cai-dat/page.test.tsx`: nhiều lần bấm = 0 request, Lưu = 1).
- [x] Sau GĐ F (2026-12-04) - **Rà soát Dark mode lần 2 (Tag màu + chữ đen bán trong suốt)**
  - Nguyên nhân Tag sáng chói: antd 6.3.5 tô Tag có màu HEX (phòng ban, trạng thái, vai trò, tiêu đề Task...) bằng nền
    nhạt tính sẵn gắn vào style inline (vd `rgb(254,246,230)`), KHÔNG theo chế độ Tối. Sửa gốc: `components/common/ThemedTag.tsx`
    (`Tag` dùng chung, 165 file đổi import từ 'antd' sang đây): Sáng = y hệt antd; Tối + màu hex/rgb = nền màu đó 18% trong
    suốt, viền 45%, chữ pha trắng tới độ sáng ≥ 0.35. Preset antd / `variant="solid"` / style người dùng truyền: giữ nguyên.
  - Chữ `rgba(0,0,0,a)` (nhãn "Mô tả:", "Ghi chú:", "Lọc nhanh:", "Tạo 11:08"...) -> `themeText(...)` (bảng quy đổi thêm
    rgba đen -> colorText / Secondary / Tertiary / Quaternary). Script quét màu bắt thêm `rgba(0,0,0,≥0.25)` ở thuộc tính chữ
    (bánh cóc = 0).
  - Kiểm tra: script Playwright dò trên MỌI trang dashboard ở Tối (35 trang + 4 kiểu xem Công việc): phần tử nền sáng
    (độ sáng ≥ 0.8) + chữ tương phản < 3:1 với nền thật bên dưới. Trước sửa: Kanban/Bảng 8 chữ lỗi, /users 13 nền sáng,
    /phong-ban 9 nền sáng...; sau sửa: 0 (trừ minh hoạ thẻ "Sáng" ở Cài đặt - cố ý).
- [ ] Cập nhật `PLAN_MOBILE_SIDEBAR.md` mục 12: S2/S3 → "Thay bằng bản 1 Cài đặt (bảng user_preferences) + plan này"
