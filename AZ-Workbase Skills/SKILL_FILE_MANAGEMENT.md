# SKILL: FILE MANAGEMENT PROTOCOL
**Version:** 1.0.0 | **Ngày tạo:** 2026-04-01 | **Author:** AI Agent

---

## 1. QUY TẮC ĐỌC/GHI TỔNG QUÁT

### 1.1 Quy tắc BẮT BUỘC trước khi sửa bất kỳ file nào:
1. **Kiểm tra Schema Database TRƯỚC**: Mở các file `*.entity.ts` tại `backend/src/database/entities/` để xác nhận kiểu dữ liệu, tên cột thực tế (snake_case), và các quan hệ (@ManyToOne/@OneToMany).
2. **Kiểm tra DTO TRƯỚC**: Đọc `create-*.dto.ts` và `update-*.dto.ts` tương ứng tại `backend/src/modules/<module>/dto/` để biết Backend chấp nhận trường gì, kiểu gì.
3. **Kiểm tra API Contract**: Xác nhận Controller `*.controller.ts` đang expose endpoint nào, nhận Params/Body gì, trả về format ra sao.
4. **Chỉ sau 3 bước trên** mới được phép chạm vào file Frontend.

### 1.2 Thứ tự ưu tiên khi sửa bug:
```
DB Schema (entity.ts) → DTO → Service → Controller → Frontend API → Hook → Page Component
```

### 1.3 Quy tắc kiểu dữ liệu quan trọng:
| Kiểu DB (MySQL) | Kiểu TypeORM Entity | Kiểu Frontend |
|---|---|---|
| `TINYINT(1)` | `boolean` (có thể ra 0/1) | Luôn dùng `Number(val) === 1` hoặc `Boolean(val)` |
| `INT` | `number` | Luôn `Number(val)` khi gửi lên API |
| `ENUM` | `string` | Luôn `.toLowerCase()` để match Enum Backend |
| `DATE` / `TIMESTAMP` | `Date` | Format bằng `dayjs` trước khi hiển thị |

---

## 2. GIAO THỨC WORKFLOW LOG

### 2.1 Điều kiện ghi log:
- Agent **CHỈ ĐƯỢC GHI** vào `WORKFLOW_LOG.md` khi người dùng ra lệnh rõ ràng:
  - `"Log this action"` hoặc `"Ghi nhận quy trình này"` (tiếng Việt/Anh đều chấp nhận).
  - Hoặc sau khi hoàn thành một Task lớn và muốn đánh dấu mốc lịch sử.

### 2.2 Quy tắc BẤT BIẾN khi ghi log:
- ❌ **NGHIÊM CẤM** ghi đè hoặc xóa các entry cũ.
- ✅ **CHỈ ĐƯỢC APPEND** (Viết thêm vào cuối file).
- Không được chỉnh sửa timestamp của entry cũ.

### 2.3 Định dạng entry log chuẩn:
```markdown
## [YYYY-MM-DD HH:mm] | [Tên Task/Action] | [Status: Success/Failed/In-Progress]

**Actor:** Agent / User
**Files Changed:**
- `path/to/file.ts` — Mô tả thay đổi ngắn gọn

**Root Cause (nếu là bug fix):**
> Nguyên nhân gốc rễ...

**Solution:**
> Giải pháp đã áp dụng...

**Notes:**
> Ghi chú thêm nếu có...

---
```

---

## 3. QUY TẮC AN TOÀN (SAFETY RULES)

### 3.1 NGHIÊM CẤM:
- Bao giờ cũng `delete` hoặc`drop` bất kỳ bảng DB hoặc cột nào mà không có lệnh tường minh từ người dùng.
- Không tự ý thay đổi file `*.env` hoặc `*.env.development`.
- Không tự ý thay đổi `database.config.ts` hay Migration files.
- Không bao giờ commit file `hash.txt` hoặc bất kỳ file chứa thông tin nhạy cảm.

### 3.2 Luôn backup logic cũ bằng comment trước khi thay thế:
```typescript
// [AGENT] OLD CODE (giữ lại để rollback):
// const isActive = record.isActive === 1;
// [AGENT] NEW CODE:
const isActive = Number(record.isActive) === 1;
```

---

## 4. CẤU TRÚC THƯ MỤC DỰ ÁN

```
AZ-Workbase/
├── backend/                        # NestJS API Server (Port 3001)
│   ├── src/
│   │   ├── common/                 # Guards (JwtAuth/Permission/RootAdmin/ThrottlerBehindProxy/ThrottlerDirectIp), Filters, Decorators, Interceptors,
│   │   │                            #    security/ (IP, helmet headers, cron-secret, adms-source), validators/, observability/
│   │   ├── config/                 # TypeORM config
│   │   ├── database/
│   │   │   ├── entities/           # ⭐ NGUỒN SỰ THẬT - Luôn đọc trước
│   │   │   ├── migrations/         # Schema version history
│   │   │   └── seeds/              # Dữ liệu mẫu
│   │   ├── modules/                 # ⚠️ 37 module (22/12/2026) — luôn `ls backend/src/modules`. Nhóm chính: customers, users, auth,
│   │   │                            #    RBAC (roles, permissions, positions, ui-visibility), periodic-tasks, notifications, utms,
│   │   │                            #    guides, reports, storage/uploads, retention/system/sidebar-badges, zk-device, audit...
│   │   └── integrations/zk-device/  # Giao thức TCP thô, chạy ĐỘC LẬP không qua NestJS DI
│   ├── scripts/                     # ⚠️ Nằm ở backend/scripts (NGANG HÀNG src/, KHÔNG lồng trong src/)
│   │                                 #    Script test/tiện ích độc lập (vd test-b2-presign.ts, guides-sync.ts, sim-cross-delete.mjs,
│   │                                 #    security-loadtest/ — chỉ chạy local)
│   └── .env.development            # Config môi trường dev (KHÔNG commit — xem .env.development.example)
│
├── frontend/                       # Next.js 16 App (Port 3000)
│   ├── src/
│   │   ├── app/
│   │   │   ├── (auth)/             # login, register, account-status, change-password-required
│   │   │   └── (dashboard)/        # Các trang chính sau login — route tên tiếng Việt, luôn `ls "frontend/src/app/(dashboard)"`
│   │   ├── components/             # Shared UI components
│   │   └── lib/
│   │       ├── api/                # Axios instance + API methods
│   │       ├── hooks/              # React Query hooks
│   │       ├── stores/             # Zustand state stores
│   │       ├── doc-tools/          # Xử lý PDF/Word/Excel/OCR trên trình duyệt cho trang /cong-cu-tai-lieu
│   │       └── types/              # TypeScript interfaces
│   └── src/proxy.ts                # Route protection (Next.js 16 đổi tên từ middleware.ts)
│
└── AZ-Workbase Skills/             # 🤖 Tài liệu hướng dẫn cho Agent
    ├── SKILL_FILE_MANAGEMENT.md    # (file này) — Giao thức thao tác
    ├── SKILL_DATABASE_MANAGEMENT.md
    ├── SKILL_NESTJS_BACKEND.md
    ├── SKILL_NEXTJS_FRONTEND.md
    ├── PERMISSIONS.md               # Nguồn chân lý RBAC — cập nhật liên tục
    ├── PLAN_*.md                    # Kế hoạch theo từng tính năng (xem trạng thái ở đầu mỗi file)
    ├── *_CASES.md                   # SYSTEM_AUDIT_CASES / CROSS_DELETE_CASES: case đã rà + mã spec bảo vệ
    ├── README_AZWORKBASE_PROJECT.md # ⚠️ Lịch sử/roadmap gốc, KHÔNG phản ánh tiến độ thật
    └── WORKFLOW_LOG.md             # Nhật ký tư duy & hành động
```

> Cây thư mục trên chỉ minh hoạ các cấp quan trọng — không liệt kê hết mọi file. Khi cần danh sách đầy
> đủ, luôn `ls`/`find` trực tiếp thay vì tin cây này (đã từng lỗi thời khi mới có 5 module, thực tế đã
> lên ~30 module tính tới lần rà soát 2026-10-16, 37 module tính tới 22/12/2026).

---

## 6. GIAO THỨC LOGGING & ERROR HANDLING (MANDATORY)

### 6.1 Backend Logging (NestJS):
- **Tuyệt đối KHÔNG** dùng `console.log()` hay `console.warn()`.
- **BẮT BUỘC** dùng `Logger` từ `@nestjs/common`.
- Cách khai báo: `private readonly logger = new Logger(AuthService.name);`
- Cách dùng:
  - `this.logger.log('User signed in: ' + email);` (Sự kiện bình thường)
  - `this.logger.warn('[SECURITY] Token reuse detected!');` (Cảnh báo bảo mật)
  - `this.logger.error('Failed to process payment', error.stack);` (Lỗi hệ thống)
- **Cấm log chuỗi Token nguyên bản** (Access/Refresh Token) ra console/file log.

### 6.2 Frontend Error Handling (Axios):
- **Silent Handling**: Các lỗi 401 (Unauthorized) phải được xử lý ngầm (Refresh Token) hoặc chuyển hướng im lặng về trang Login.
- **Console Cleanup**: Xóa bỏ các dòng log "NO TOKEN", "REQUEST FAILED" rác trong `axios-instance.ts` và Stores.
- **User Notification**: Chỉ hiện thông báo lỗi (Toast/Message) khi là lỗi mạng thực sự hoặc lỗi 500 từ server mà người dùng cần biết.

---

## 7. CÁCH RA LỆNH CHO AGENT

| Bạn muốn... | Câu lệnh ví dụ |
|---|---|
| Đọc & hiểu module | `"Audit module Customers cho tôi"` |
| Sửa bug | `"Fix lỗi X tại file Y, nguyên nhân là Z"` |
| Ghi nhận vào log | `"Log this action"` hoặc `"Ghi nhận quy trình này"` |
| Đồng bộ DB & UI | `"Đồng bộ trường X từ entity sang Frontend"` |
| Kiểm tra trước khi deploy | `"Review toàn bộ thay đổi trước khi commit"` |