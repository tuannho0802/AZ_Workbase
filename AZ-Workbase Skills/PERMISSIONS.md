# 🔐 PERMISSIONS.md — Quy tắc phân quyền chuẩn (RBAC) toàn hệ thống AZ-Workbase

> **Đây là NGUỒN CHÂN LÝ DUY NHẤT (single source of truth) cho mọi quyết định phân quyền trong dự án.**
> Bất kỳ module/endpoint/trang UI nào xử lý quyền theo role phải tuân theo đúng bảng dưới đây.
> Nếu code hiện tại (BE hoặc FE) khác với tài liệu này → **tài liệu này đúng, code là bug cần sửa**,
> trừ khi tài liệu chưa được cập nhật theo quyết định nghiệp vụ mới nhất (luôn hỏi lại nếu nghi ngờ).
>
> **Cập nhật lần cuối:** 2026-10-16 (rà soát lại sau các phase Security/Retention P3–P8: thêm §2.16–§2.19, cập nhật §2.15 và §4,
> đối chiếu trực tiếp controller). Trước đó 2026-09-08 (sửa bug 403 thật: 2 route sub-resource của Customer -
> `group-memberships` PATCH và `deposits` POST - còn sót permission key cũ `customers.manage` sau cú tách
> `customers.create`/`customers.edit`; cập nhật lại bảng permission catalogue mục 1.7 cho khớp. Trước đó,
> 2026-09-04: migrate TOÀN BỘ 9+1 module sang `PermissionGuard`/`@RequirePermission()` — không còn module
> nào dùng `@Roles()` tĩnh. Đọc mục 1.7 + 3 (dòng 2026-09-08) + 4 để biết chi tiết.)
> **Người xác nhận rule:** Chủ dự án (qua chat trực tiếp với Agent)
>
> **Rà soát 22/12/2026 (commit 2d6f74e - đợt vá lỗi/race/bảo mật + trang Công cụ tài liệu):** đối chiếu lại từng permission
> key với migration seed + `@RequirePermission` trong code; bổ sung key còn thiếu ở bảng §1.7, ghi các luật mới (Admin/Root
> Admin, chống khoá trang Phân quyền, chặn tự duyệt đơn nghỉ...) và đánh dấu `⚠️ Cần rà soát lại` ở các mục §2 có hành vi bị
> 2d6f74e đổi. Xem dòng 2026-12-22 ở mục 3.

---

## 1. Nguyên tắc cốt lõi (áp dụng cho MỌI module, MỌI API, MỌI trang UI — không có ngoại lệ ngầm)

| Role | Phạm vi XEM (View) | Phạm vi SỬA (Create/Update) | XOÁ (Delete) |
|---|---|---|---|
| **Admin** | Toàn bộ dữ liệu, mọi phòng ban | Toàn bộ | ✅ Được |
| **Assistant** | Toàn bộ dữ liệu, **bất chấp phòng ban** (ngang Admin) | Toàn bộ (ngang Admin) | ❌ **Không** — ẩn hẳn nút xoá, khoá endpoint |
| **Manager** | Chỉ dữ liệu thuộc **phòng ban mình quản lý** (`department.manager_user_id = mình`) | Chỉ trong phạm vi phòng ban mình quản lý | ❌ **Không** — ẩn hẳn nút xoá, khoá endpoint |
| **Employee** | Chỉ dữ liệu **của bản thân** (tự tạo / đang là người phụ trách chính / đang được gán) | Chỉ trong phạm vi trên | ❌ **Không** |

### Diễn giải quan trọng (đúng nguyên văn yêu cầu nghiệp vụ, áp dụng cho MỌI module — kể cả Profile/User)

> ⚠️ **Cần rà soát lại (22/12/2026, commit 2d6f74e):** commit này thêm ngoại lệ cho tài khoản **Admin / Root Admin** và cho
> **đơn nghỉ phép của chính mình** (xem khối "Ngoại lệ bổ sung 22/12/2026" ngay dưới) - Assistant/Manager KHÔNG còn "ngang Admin" khi
> đích là tài khoản Admin. Chủ dự án xác nhận lại các diễn giải bên dưới có còn là ý muốn nghiệp vụ không
> (`backend/src/modules/users/users.service.ts`, `leave-requests/leave-requests.service.ts`).

- **Assistant = Admin trừ Xoá, không có ngoại lệ nào khác.** Không chỉ riêng module Khách hàng — điều
  này áp dụng cho **TẤT CẢ** hành động quản trị, bao gồm cụ thể (liệt kê rõ vì đã từng gây hiểu nhầm):
  - Khoá/mở tài khoản (`isActive`)
  - Đặt lại mật khẩu (`reset-password`) của bất kỳ user nào *(từ 22/12/2026: TRỪ tài khoản Admin và chính mình - xem ngoại lệ bên dưới)*
  - Sửa thông tin User: tên, SĐT, phòng ban, role, email...
  - Duyệt/từ chối đăng ký tài khoản mới (`approve`/`reject`)
  - Quản lý chấm công: map user máy chấm công, đồng bộ log (`sync`), sửa/gán log chấm công
  - Quản lý Category/Group liên kết, Nguồn Media (media-sources)
  - Toàn bộ CRUD Khách hàng, Chia data, Deposit, Nghỉ phép...

  Assistant **KHÔNG bị giới hạn theo phòng ban** — xem/sửa được mọi phòng ban giống hệt Admin. Điểm
  khác biệt DUY NHẤT với Admin là **không có quyền xoá/gỡ bỏ bất kỳ thứ gì** (xoá user, xoá khách hàng,
  xoá phòng ban, xoá category/group, xoá log chấm công, hard-delete dưới mọi hình thức).

- **Manager = Assistant nhưng bị khoanh vùng theo phòng ban mình quản lý.** Được xem và làm **mọi
  hành động** (trừ xoá) giống Assistant — bao gồm cả các mục liệt kê ở trên (khoá tài khoản, đổi mật
  khẩu, sửa thông tin user, chấm công...) — nhưng giới hạn phạm vi tác động là phòng ban mà chính họ là
  `manager_user_id` (không phải phòng ban họ *thuộc về* — 1 Manager có thể được xếp vào phòng ban A
  nhưng đang **quản lý** phòng ban B, thì phạm vi hành động là phòng ban B).

- **Employee** chỉ xem/sửa (trừ xoá) dữ liệu của **chính mình**: do mình tạo ra, mình đang là người
  phụ trách chính (primary), hoặc đang được gán (assignment/quản lý còn hiệu lực) — bao gồm cả **Profile
  bản thân** và **các nhóm (Group) được gán cho mình** (chính hoặc phụ). Employee không có quyền quản
  trị bất kỳ ai khác, không xem được thông tin nhạy cảm (lương, chấm công, profile...) của người khác.

**Ngoại lệ bổ sung 22/12/2026 (commit 2d6f74e, có test khoá hành vi):**
- **Đích là Admin:** người KHÔNG phải `admin` (kể cả Assistant scope `all`, Manager) bị 403 khi đặt lại mật khẩu, sửa (đổi
  role / `isActive`) hay mở khoá đăng nhập của tài khoản có role `admin` (`UsersService.assertNotAdminTargetForNonAdmin()`).
- **Đích là Root Admin:** chỉ Root Admin mới đặt lại mật khẩu hoặc vô hiệu hoá được 1 Root Admin khác; Admin thường bị 403
  (`resetPassword()` nhận thêm `callerIsRootAdmin`).
- **Tự đặt lại mật khẩu của chính mình qua `PATCH /users/:id/reset-password`** bị 403 với MỌI role - phải dùng
  "Đổi mật khẩu" trong hồ sơ (`PATCH /users/me/password`, cần mật khẩu hiện tại).
- **Chuyển phòng ban** khi sửa nhân viên: mọi scope hẹp hơn `all` (không chỉ role `manager`) chỉ chuyển được sang phòng ban
  mình quản lý; gửi `departmentId: null` cũng bị chặn.
- **Đơn nghỉ phép của chính mình:** người không phải `admin` không tự duyệt, tự sửa hộ, tự đưa đơn đã duyệt vào thùng rác
  (`LeaveRequestsService.assertNotOwnRequest()`); Admin giữ lối thoát hiểm.
- Phạm vi "phòng ban mình quản lý" hiện đọc từ bảng `department_managers` (1 phòng ban có thể nhiều quản lý); cột
  `departments.manager_user_id` nhắc ở bảng trên đã DEPRECATED.

### Quy tắc kỹ thuật bắt buộc khi implement

1. **BE luôn là nơi chặn thật sự.** FE chỉ ẩn UI cho gọn mắt (UX) — không bao giờ được coi FE filter
   là lớp bảo mật. Mọi endpoint list/get/update/delete đều phải tự áp lại đúng bảng phân quyền, kể cả
   khi FE đã lọc trước đó.
2. **1 nguồn áp filter duy nhất cho cả Xem lẫn Sửa trong từng module** — tránh viết 2 bộ điều kiện
   riêng rẽ rồi bị lệch nhau theo thời gian. Pattern chuẩn tham khảo:
   `backend/src/modules/customers/helpers/customer-access.helper.ts`
   (`CustomerAccessHelper.applyViewFilter()` dùng chung cho `findAll`/`findOne`/`getAssigned`/
   `getUnassigned`/`getStats*`, và `update()`/`remove()` đều gọi `findOne()` làm cổng gác trước khi
   sửa/xoá — không cần bộ điều kiện "canUpdate" riêng dễ lệch khỏi filter Xem).
3. **Xoá luôn là 1 hàm/điều kiện tách riêng, cực kỳ đơn giản** (`role === ADMIN`), không có ngoại lệ,
   không có logic "trừ khi là người tạo ra bản ghi" — vì Assistant/Manager/Employee **không bao giờ**
   được xoá dù là dữ liệu của chính họ.
   *(Thực tế code hiện tại: Xoá đi qua permission riêng `<resource>.delete` / `.hard_delete` trong `role_permissions`
   - mặc định seed chỉ Admin, Admin có thể cấp thêm qua `/phan-quyen`; vài key xoá có scope như `leave_requests.delete`,
   `periodic_tasks.delete`. VD `CustomerAccessHelper.canDelete()` đã bị xoá, `customers.delete` + phạm vi xem quyết định.)*
4. **Khi thêm module mới có khái niệm "phòng ban"**, viết 1 helper tương tự
   `CustomerAccessHelper.applyViewFilter()` cho module đó — không copy-paste điều kiện role rải rác
   trong nhiều file (dễ quên 1 chỗ — bug gốc `getAssigned()` thiếu hẳn filter chính là do không tái
   dùng 1 helper chung, xem mục 3 "Lịch sử" bên dưới).
5. **FE**: nút Xoá chỉ hiện khi `user.role === 'admin'` — không viết điều kiện phức tạp kiểu
   `role === 'admin' || (role === 'assistant' && isOwner)`. *(Thực tế hiện tại: FE dùng `can('<resource>.delete')` của
   `useMyPermissions()`, VD `chia-data/page.tsx`: `canDelete = can('customers.delete')`.)* Dropdown/filter phụ (không phải nút hành
   động) có thể lọc theo phạm vi Xem để UX gọn hơn, nhưng đây chỉ là tối ưu trải nghiệm, không phải
   yêu cầu bảo mật bắt buộc.
6. **Ngoại lệ có chủ đích, KHÔNG tính là vi phạm rule ở mục 1:** vài tính năng có mô hình quyền riêng vì
   bản chất nghiệp vụ khác (không phải "xem theo phòng ban") — ví dụ "Quản lý chính/phụ" của từng
   LinkGroup (xem mục 2.4) cho phép 1 Employee được gán làm quản lý XEM/THAO TÁC trên đúng group đó dù
   không phải Admin/Assistant/Manager phòng ban. Đây là quyền **theo tài nguyên cụ thể** (resource-level
   ownership), KHÁC với RBAC theo role ở mục 1 — 2 tầng quyền này hoạt động **song song, không thay thế
   nhau**: Admin/Assistant vẫn luôn full quyền; Manager vẫn theo phòng ban; còn cơ chế "chính/phụ" chỉ
   mở thêm 1 lối truy cập hẹp cho đúng Employee được gán, không nới quyền chung của Employee.
7. **Hệ thống Permission tuỳ chỉnh (Dynamic RBAC) — MỚI, xem mục 1.7 ngay dưới đây.** Đây KHÔNG thay thế
   rule tĩnh ở mục 1-6 (rule đó vẫn là "hợp đồng" nghiệp vụ, thể hiện qua seed mặc định) — đây là 1 TẦNG BỔ SUNG.
   *(Đính chính 22/12/2026: câu cũ "hiện chỉ áp dụng cho đúng module `roles`/`permissions`... mới chỉ 1 module" đã lỗi thời -
   từ 2026-09-04 MỌI module đều enforce qua `@RequirePermission()` + `PermissionGuard`, xem mục 1.7.)* Đọc kỹ mục 1.7
   trước khi thêm permission mới.

### 1.7. Hệ thống Permission tuỳ chỉnh (Dynamic RBAC) — cơ chế MỚI, đọc kỹ phạm vi áp dụng

> Thêm 2026-08-28 (sau khi merge nhánh `Feat: Add module, service for role and permission and also
> guard dynamic for it` → `Feat: Wiring endpoints for UI to use` → `Feat: create hooks to use Role and
> page for it`). Đây là thay đổi kiến trúc LỚN NHẤT kể từ khi tài liệu này ra đời — đọc hết mục này
> trước khi động vào bất kỳ thứ gì liên quan `roles`/`permissions`/`RolePermission`.

**Mục tiêu nghiệp vụ (nguyên văn yêu cầu chủ dự án):** Admin (end-user, không cần dev) tự tạo Role mới,
tự bật/tắt từng quyền cho từng Role qua UI — không cần sửa code/deploy lại. Khi Admin đổi ma trận quyền,
**API và UI phải đồng bộ ngay** (BE thật sự chặn, FE thật sự ẩn/disable — không phải chỉ 1 trong 2).

**3 khái niệm cốt lõi (đọc entity gốc để hiểu đầy đủ — `database/entities/{role,permission,
role-permission}.entity.ts`):**

| Khái niệm | Là gì | Ai sửa được |
|---|---|---|
| `RoleEntity` (bảng `roles`) | 1 vai trò — gồm 4 role hệ thống (`admin/manager/assistant/employee`, `isSystem=true`, không xoá được, `code` bất biến) + role tuỳ chỉnh Admin tự tạo (vd `mkt_manager`) | Admin (qua `roles.manage`) — tạo/sửa tên/xoá (role tuỳ chỉnh, chưa gán ai) |
| `Permission` (bảng `permissions`) | 1 quyền **THẬT SỰ được code enforce**, dạng `resource.action` (vd `customers.assign`) | **KHÔNG ai sửa qua UI** — chỉ mở rộng khi dev thêm tính năng mới có kiểm tra quyền tương ứng, kèm migration seed. Cố ý chặn Admin tự đặt permission tuỳ ý — tránh tạo "quyền ảo" không ai enforce, Admin tưởng đã khoá nhưng thực ra không có tác dụng gì |
| `RolePermission` (bảng `role_permissions`) | Ma trận thật: "Role X có Permission Y, phạm vi Z (`own`/`department`/`all`)". KHÔNG có dòng = không có quyền | Admin (qua `roles.manage`), chỉnh qua Drawer ở trang `/phan-quyen` |

**✅ PHẠM VI ÁP DỤNG THỰC TẾ (2026-09-04 — ĐÃ MIGRATE HOÀN TOÀN):**

Cơ chế Dynamic RBAC **ĐÃ ENFORCE cho TOÀN BỘ 10 module** (2026-09-04). Không còn module nào
dùng `@Roles()` enum tĩnh. Danh mục permission trong DB (tích luỹ qua nhiều migration `Add*/Seed*/Split*Permission`;
bảng dưới đã đối chiếu lại 22/12/2026 với migration + `@RequirePermission` / `can()` trong code - key thiếu ở bảng gốc
được liệt kê ở bảng **"Bổ sung 22/12/2026"** ngay sau):

| Permission key | Resource | Mô tả ngắn |
|---|---|---|
| `customers.view` | customers | Xem KH (scope: own/department/all) |
| `customers.assign` | customers | Chia data KH |
| `customers.note` | customers | ⚠️ **LEGACY** - đã tách thành `customer_notes.create/edit/delete` (migration `1779200000000-SplitCustomerNotesPermissions`); key cũ còn trong DB nhưng không route nào dùng |
| `customers.create` | customers | Tạo mới KH (tách từ `customers.manage` cũ - xem cảnh báo dưới bảng) |
| `customers.edit` | customers | Sửa thông tin KH — **đồng thời gate luôn 1 sub-resource**: `POST /customers/:id/deposits` (nạp tiền). ⚠️ KHÔNG còn gate `PATCH .../group-memberships/:groupId` nữa kể từ 2026-09-08 — xem `customer_group_memberships.set` bên dưới |
| `customer_group_memberships.set` | customer_group_memberships | **MỚI (2026-09-08).** Bật/tắt trạng thái "đã tham gia nhóm" của 1 khách hàng (`PATCH /customers/:id/group-memberships/:groupId`) — permission RIÊNG, tách khỏi `customers.edit` để Admin cấu hình độc lập qua `/phan-quyen` và cho phép use case tick nhóm ngay lúc tạo mới KH không phụ thuộc `customers.edit`. Mặc định seed: Admin/Assistant `all`, Manager `department`, Employee `own`. `GET .../group-memberships` (xem checklist) vẫn dùng `customers.view`, không đổi |
| `customers.manage` | customers | ⚠️ **LEGACY - KHÔNG dùng cho route mới.** Còn sót lại trong DB chỉ vì lịch sử (trước khi tách thành `create`/`edit`), hiện KHÔNG route nào của module `customers` còn dùng key này. Không seed mặc định cho Employee — nếu vô tình bật lại permission này ở `/phan-quyen` cũng không có tác dụng gì thêm ngoài các quyền admin/assistant/manager gốc đã có sẵn |
| `customers.import` | customers | Import từ Excel |
| `customers.delete` | customers | Xoá KH — chỉ Admin |
| `customers.invalid_report` | customers | Report data lỗi |
| `customers.trash_manage` | customers | Thùng rác KH |
| `leave_requests.request` | leave_requests | Tạo/xem đơn của mình |
| `leave_requests.view` | leave_requests | Xem đơn của người khác |
| `leave_requests.approve` | leave_requests | Duyệt/từ chối đơn |
| `leave_requests.delete` | leave_requests | Huỷ (xoá mềm) đơn đã duyệt/từ chối + xoá vĩnh viễn đơn trong Thùng rác — **có scope** (`all`/`department`), mặc định chỉ Admin |
| `attendance.view` | attendance | Xem bảng chấm công |
| `attendance.manage` | attendance | Đồng bộ/map chấm công |
| `attendance.delete` | attendance | Xoá log — chỉ Admin |
| `reports.view` | reports | Xem báo cáo doanh số |
| `users.view` | users | Xem danh sách nhân viên |
| `users.manage` | users | Tạo/sửa/duyệt nhân viên. Cũng gate `/security/ip-blocks`, `/security/ip-whitelist`, `/security/ip-blacklist` (chặn IP chủ động, P3.7), `/security/ip-geo`, `/security/ip-access` — các endpoint IP đòi thêm scope `all` (hoặc `role === admin`); **không có permission key mới** cho blacklist |
| `users.delete` | users | Xoá mềm (vào thùng rác) + khôi phục nhân viên + thấy tab "Đã xoá" — mặc định chỉ Admin |
| `users.hard_delete` | users | Xoá VĨNH VIỄN nhân viên trong thùng rác (không hoàn tác) — mặc định chỉ Admin; cần kèm `users.delete` để thấy thùng rác (migration `1786533000000`) |
| `users.sessions` | users | Xem thiết bị đang đăng nhập của người khác + đăng xuất cưỡng bức — mặc định chỉ Admin (scope `all`; hỗ trợ `all`/`department` + override phòng ban); `canManageUser` vẫn chặn Manager đụng Admin. `sessionCount` trong `GET /users` chỉ trả khi có quyền này (migration `1786335000000`). Tab **Theo dõi IP** và `PUT/DELETE /security/ip-geo/:ip` dùng `users.manage` scope `all`. |
| `departments.view` | departments | Xem phòng ban |
| `departments.manage` | departments | Tạo/sửa phòng ban |
| `departments.delete` | departments | Xoá phòng ban — chỉ Admin |
| `link_groups.view` | link_groups | Xem nhóm liên kết |
| `link_groups.manage` | link_groups | Tạo/sửa nhóm |
| `link_groups.delete` | link_groups | Xoá nhóm — chỉ Admin |
| `link_groups.my_managed` | link_groups | **MỚI (2026-09-11).** Xem trang "Nhóm tôi quản lý" (`/nhom-toi-quan-ly` — nhóm liên kết bản thân là quản lý chính/phụ). Permission RIÊNG, KHÔNG dùng chung `link_groups.view` (trang CRUD chung `/nhom-lien-ket` của Admin/Assistant) — đây là trang CÁ NHÂN theo mô hình quyền tài nguyên cụ thể (xem mục 1.6/2.4), 1 Employee có thể được gán quản lý 1 group dù không có `link_groups.view`. `supportsScope=false` (nhị phân — dữ liệu bên trong đã tự lọc theo user đăng nhập ở `GET /link-groups/managed-by-me`, không cần thêm scope). Seed mặc định CẢ 4 role = bật, đúng hành vi cũ (`roles: null` trước khi có permission này) |
| `utms.view` | utms | **MỚI (2026-09-29, PLAN_UTM_MANAGEMENT Phần 2).** Xem tab "Tất cả UTM" (`GET /utms/scoped`). **Có scope**: own = UTM mình là chính/phụ, department = UTM có Quản lý CHÍNH thuộc phòng ban mình quản lý (`department_managers`) + UTM của mình, all = tất cả. Seed: Admin/Assistant=`all`, Manager=`department`, Employee=KHÔNG (chỉ override phòng ban Marketing = `own`) |
| `utms.create` | utms | Tạo UTM (người tạo = Quản lý chính). Nhị phân. Seed: Admin/Assistant/Manager; Employee chỉ override Marketing |
| `utms.edit` | utms | Sửa UTM. Có scope. Tên/visibility/chuyển chính: chỉ Quản lý CHÍNH hoặc scope rộng; mô tả/màu/khoá-mở: cả Quản lý phụ. Seed như `utms.view` |
| `utms.assign` | utms | Thêm/gỡ Quản lý phụ (assignee) + chuyển chính. Có scope, chỉ chính hoặc scope rộng. Seed như `utms.view`. **Bổ sung (2026-09-29):** người có `utms.edit` với scope RỘNG (`all`/`department` phủ tới UTM) cũng sửa lại được Quản lý chính/phụ dù không có `utms.assign` (đặt nhầm thì đặt lại được); `utms.edit` scope `own` KHÔNG đủ. Logic ở `UtmManagersService.canManageManagers()` |
| `utms.delete` | utms | Xoá UTM khi 0 KH tham chiếu (tính cả Thùng rác). Có scope. Seed: CHỈ Admin=`all` (Employee Marketing KHÔNG có) |
| `utms.my_managed` | utms | Vào trang "Quản lý UTM" (tab "UTM tôi quản lý"). **FE còn đòi thêm `customers.view`** (guard AND: `requireAll` ở `nav-config.tsx` + route guard ở `quan-ly-utm/page.tsx`) — role không xem được khách hàng thì không thấy/không vào được trang UTM; BE `GET /utms/managed-by-me` vẫn cố ý không gate. Nhị phân. Seed: Admin/Assistant/Manager; Employee chỉ override Marketing |
| `fanpages.view` | fanpages | **MỚI (2026-11-10).** Xem danh sách/chi tiết Fanpage (`GET /fanpages`, `/:id`, bài đăng, ghi chú, nền tảng). **Có scope theo NGƯỜI PHỤ TRÁCH Page** (`fanpages.owner_id`): own = Page mình phụ trách, department = + Page của người thuộc phòng ban mình quản lý, all = tất cả. Seed: Admin/Assistant=`all`, Manager=`department`, Employee=`own` |
| `fanpages.create` | fanpages | Thêm Page (người tạo mặc định là người phụ trách). Nhị phân. Seed: cả 4 role |
| `fanpages.edit` | fanpages | Sửa Page (tên/link/nền tảng/trạng thái). Có scope. **Đổi/giao người phụ trách chỉ khi scope RỘNG** (`all`/`department`; department chỉ giao trong phòng ban mình quản lý). Seed như `fanpages.view` |
| `fanpages.delete` | fanpages | Xoá Page (kèm bài đăng + ghi chú, FK CASCADE). Có scope. Seed: CHỈ Admin=`all` |
| `fanpage_posts.manage` / `fanpage_posts.delete` | fanpage_posts | ⚠️ **ĐÃ GỠ** (migration `1786521000000-RemoveFanpageManualDataPermissions`): bài đăng / số liệu Page chỉ do bot quét ghi, không còn route thêm/sửa/xoá tay. *(Cũ: thêm-sửa / xoá bài đăng của Page, có scope)* |
| `fanpage_notes.manage` / `fanpage_notes.delete` | fanpage_notes | Thêm-sửa / xoá ghi chú tiến trình. Có scope. Seed: manage như `fanpages.view`; delete CHỈ Admin |
| `fanpage_platforms.manage` | fanpage_platforms | Thêm/sửa/khoá-mở nền tảng (KHÔNG xoá). Nhị phân. Seed: Admin, Assistant |
| `fanpages.export` | fanpages | **MỚI (PLAN_FANPAGE_ANALYTICS, migration `1786391000000`).** Xuất Excel danh sách Fanpage. Có scope (theo người phụ trách). Seed như `fanpages.view` (Admin/Assistant=`all`, Manager=`department`, Employee=`own`). *GĐ6 (2026-11-12): `GET /fanpages/export` gate key này; Page xuất = scope `fanpages.export`, nhưng Bài đăng/Số liệu/Follower chỉ lấy Page nằm trong scope `fanpages.view` của người xuất.* |
| `fanpage_metrics.manage` / `fanpage_metrics.delete` | fanpage_metrics | `manage` nay CHỈ còn nghĩa "đặt mục tiêu follower theo tháng" cho Page (1 route ở `fanpages.controller.ts`). `delete` **ĐÃ GỠ** (migration `1786521000000`). *(Cũ: nhập-sửa / xoá số liệu định kỳ Page, GĐ4)* |
| `fanpage_stats.view` | fanpage_stats | Mở tab Thống kê Fanpage (GĐ4-5). Có scope. Seed như `fanpages.view`. Số khách theo Page còn bị giới hạn bởi scope `customers.view` |
| `fanpage_rankings.view` | fanpage_rankings | Xếp hạng đóng góp người phụ trách (GĐ6). Có scope: own = chỉ dòng mình, department = người thuộc phòng ban mình quản lý. Seed: Admin/Assistant=`all`, Manager=`department`, **Employee KHÔNG có** |
| `fanpage_revenue.view` | fanpage_revenue | Xem **Tổng nạp** quy theo Page (GĐ5). Có scope, nhưng là GIAO của 3 lớp: key này ∩ phạm vi khách `customers.view` ∩ không bị ẩn UI `tab:deposits`. Seed: Admin/Assistant=`all`, Manager=`department`, **Employee KHÔNG có** |
| `fanpage_statuses.manage` / `fanpage_post_types.manage` | fanpage_statuses / fanpage_post_types | Thêm/sửa/khoá-mở danh mục Tình trạng Page (KHÔNG xoá). Nhị phân. Seed: Admin, Assistant. ⚠️ `fanpage_post_types.manage` + route `/fanpage-post-types` **ĐÃ GỠ** (migration `1786522000000-RemoveFanpagePostTypes`). |
| `fanpage_kpi.view` / `fanpage_kpi.manage` | fanpage_kpi | `view`: xem trang Báo cáo KPI Fanpage (`GET /fanpage-kpi/{report,dates,settings,bot,pages/last-scans}`) + cột/khối "Bot quét" ở trang Fanpage. `manage`: `PUT settings`, `POST/DELETE bot/scan`. Nhị phân. Seed (migration `1786510000000`): CHỈ role admin (thay `AdminRoleGuard` cũ đã xoá). Bot gửi số liệu (`/fanpage-kpi/bot/*`) vẫn dùng secret, không qua quyền. |
| `shared_fonts.manage` | shared_fonts | Font dùng chung của công ty (Cài đặt > Font chữ > "Font của công ty"): `POST /fonts/shared` (upload), `PATCH /fonts/shared/:id` (đổi tên), `DELETE /fonts/shared/:id` (xoá - người đang dùng về font mặc định), `GET /fonts/shared/:id/usage`. Nhị phân. Seed (migration `1786526000000`): CHỈ role admin. Xem danh sách + tải file (`GET /fonts/shared`, `GET /fonts/shared/:id/file`) KHÔNG cần quyền - ai đăng nhập cũng chọn được font chung. Audit: `CREATE_SHARED_FONT`, `RENAME_SHARED_FONT`, `DELETE_SHARED_FONT`. |
| `periodic_task_supervisors.manage` | periodic_task_supervisors | Phân **Người giám sát Công việc định kỳ** (nút "Người giám sát" ở trang Công việc định kỳ): `GET /periodic-task-supervisors`, `PUT /periodic-task-supervisors/:userId` (phạm vi `all` / `departments` + `departmentIds` / `users` + `userIds`, bật/tạm dừng, ghi chú), `DELETE /periodic-task-supervisors/:userId`, `POST /periodic-task-supervisors/:userId/check-access` (chỉ đọc - cảnh báo ở Modal). Nhị phân. Seed (migration `1786528000000`): CHỈ role admin. Người giám sát nhận thông báo Task (relation `TASK_SUPERVISOR`, câu chữ "[Giám sát] ...", từ 2026-12-07 GỒM cả nhắc hạn / quá hạn / chuyển phòng ban) - KHÔNG được thêm quyền xem Task, không hiện trên giao diện Task. **Bổ nhiệm (đang bật) bị CHẶN nếu người đó không xem được đủ Task trong phạm vi** (`evaluateSupervisorAccess`: thiếu `periodic_tasks.view`; phạm vi `all` mà quyền xem không phải all; phòng ban không nằm trong phòng mình + phòng mình quản lý; "theo người" mà không xem được phòng ban của người đó) - lỗi 400 với câu "… không có quyền truy cập phòng ban "X", bạn hãy setup lại quyền truy cập trước khi bổ nhiệm giám sát viên." Tạm dừng thì vẫn lưu được. Audit: `CREATE/UPDATE/DELETE_TASK_SUPERVISOR`. |
| `guides.manage` | guides | **MỚI (PLAN_HARDENING P7).** Quản lý Hướng dẫn sử dụng: tạo/sửa/xoá/xuất bản + chọn role được xem + thứ tự. Nhị phân, KHÔNG scope. Seed Toàn cục: CHỈ role `admin` (Root Admin luôn bypass ở `PermissionGuard`). Cấp cho người khác qua ma trận quyền (Toàn cục hoặc override phòng ban). **Xem guide KHÔNG cần permission**: `GET /guides`, `GET /guides/:slug` cố ý không gác, tự lọc ở service |
| `market_news.view` | market_news | **MỚI (2026-12-14).** Xem trang Tin tức thị trường (tin vn.investing.com, lịch kinh tế Forex Factory, biểu đồ TradingView). Nhị phân. Seed: Toàn cục cho MỌI role + override phòng ban `scope='none'` (từ chối) cho mọi role trừ `admin` ở các phòng ban có tên chứa "media". Phòng Media tạo sau migration phải tự thêm override |
| `market_news.sync` | market_news | **MỚI (2026-12-14).** Bấm "Đồng bộ ngay" (lấy tin + lịch ngay từ nguồn). Nhị phân. Seed: CHỈ `admin` |
| `document_tools.use` | document_tools | **MỚI (2026-12-22).** Dùng trang Công cụ tài liệu `/cong-cu-tai-lieu` (gộp/tách/xoay PDF, PDF ↔ ảnh/Word, Word/Excel → PDF, OCR, xoá thông tin ẩn). Nhị phân. Seed: Toàn cục cho MỌI role (migration `SeedDocumentToolsPermission1786560000000`). Gate THUẦN FE: không có API (file xử lý trong trình duyệt, không lên server) |
| `media_sources.view` | media_sources | Xem nguồn media |
| `media_sources.manage` | media_sources | Tạo/sửa nguồn media |
| `media_sources.delete` | media_sources | Xoá nguồn — chỉ Admin |
| `audit.view` | audit | Xem nhật ký hệ thống |
| `audit.manage` | audit | Cấu hình/dọn dẹp audit log |
| `roles.view` | roles | Xem trang Phân quyền |
| `roles.manage` | roles | Chỉnh ma trận quyền — chỉ Admin |
| `positions.manage` | positions | **MỚI (2026-09-10).** Tạo/sửa Vị trí (POST/PATCH /positions) — bảng cấu hình toàn cục, không có scope (mọi user thấy chung 1 danh mục, không theo phòng ban). Seed mặc định: Admin/Assistant = `all` (thực chất là quyền nhị phân vì `supportsScope=false`, giá trị scope luôn NULL). **KHÔNG còn bao gồm xoá** (xem `positions.delete`). Xem mục 1.8 để biết Position dùng để làm gì |
| `positions.view` | positions | **MỚI (2026-09-10, fix bug audit).** Xem danh mục Vị trí (GET /positions, GET /positions/:id) — tách riêng khỏi `positions.manage` giống cặp `departments.view`/`departments.manage`. Seed mặc định: CẢ 4 role (admin/assistant/manager/employee) = quyền nhị phân, vì đây chỉ là danh mục tham chiếu dùng cho dropdown khi tạo/sửa/đăng ký tài khoản, không phải hành động nhạy cảm. `GET /positions/public` (không cần đăng nhập, chỉ id/name) dùng riêng cho form `POST /auth/register` |
| `positions.delete` | positions | **MỚI (2026-09-10, fix bug audit lần 2).** Xoá Vị trí (DELETE /positions/:id) — tách riêng khỏi `positions.manage`, mirror đúng cặp `departments.manage`/`departments.delete`. Seed mặc định: CHỈ `admin` (giống `departments.delete`), KHÔNG gán cho Assistant dù Assistant có `positions.manage` |
| `assignment_groups.manage` | assignment_groups | ⚠️ *(Đính chính 22/12/2026: key gộp này KHÔNG được seed - ngay trong migration `1781100000000-CreateAssignmentGroupConfigs` đã tách thành `assignment_groups.view/create/update/delete`, xem bảng bổ sung dưới; FE hiện đã dùng `GET /assignment-groups/:key/users` ở form khách hàng, lọc nhanh, quản lý nhóm liên kết - câu "CHƯA có nơi nào ở FE gọi" bên dưới đã lỗi thời.)* **MỚI (2026-09-10, Phase 4 PLAN Assignment Group).** CRUD "Quản lý phụ trách" (`/assignment-groups`) — bảng cấu hình toàn cục "nhóm phụ trách X gồm N Phòng ban (BẮT BUỘC ≥1) + N Vị trí (TUỲ CHỌN)", thay thế hardcode FE dò tên phòng ban. `supportsScope=false`. Seed mặc định: Admin/Assistant = `all`. Riêng `GET /assignment-groups/:key/users` KHÔNG cần permission này — chỉ cần đăng nhập (data hỗ trợ dropdown, giống triết lý `my-permissions`). Seed sẵn 2 config hệ thống `sales`/`marketing` (migration `1781100000000-CreateAssignmentGroupConfigs.ts`, auto map phòng ban theo tên chứa "kinh doanh"/"marketing", không xoá được). ⚠️ **CHƯA có nơi nào ở FE gọi `resolveUsers()` này** — `customers/page.tsx` vẫn đang dùng hardcode cũ, API mới chỉ tồn tại song song, chờ quyết định chuyển đổi riêng |

**Bổ sung 22/12/2026 - key có trong migration + code nhưng bảng trên chưa liệt kê:**

| Permission key | Resource | Mô tả ngắn (seed mặc định theo migration) |
|---|---|---|
| `customer_notes.create` / `.edit` / `.delete` | customer_notes | Thêm / sửa / xoá ghi chú khách (có scope). `create` copy scope từ `customers.note` cũ; edit/delete seed chặt hơn, Manager/Employee chỉ sửa/xoá ghi chú mình tạo (`CustomerNoteAccessHelper`). Migration `1779200000000` |
| `customers.export` | customers | Xuất Excel danh sách khách, có scope, seed cùng scope với `customers.view` cho 4 role. Migration `1783800000000` |
| `customers.hard_delete` | customers | Xoá VĨNH VIỄN khách khỏi thùng rác, nhị phân, mặc định chỉ Admin; `customers.trash_manage` chỉ còn xem + khôi phục. Migration `1783000000000` |
| `customer_statuses.view` / `.manage` / `.delete` | customer_statuses | Danh mục Trạng thái khách: view 4 role, manage Admin/Assistant, delete chỉ Admin. Migration `1781400000000` |
| `leave_types.view` / `.manage` / `.delete` | leave_types | Danh mục Loại đơn nghỉ phép: view 4 role, manage Admin/Assistant, delete chỉ Admin. Migration `1781500000000` |
| `periodic_task_statuses.view` / `.manage` / `.delete` | periodic_task_statuses | Danh mục Trạng thái công việc định kỳ: view 4 role (gate thuần FE), manage Admin/Assistant, delete chỉ Admin. Migration `1781900000000` |
| `assignment_groups.view` / `.create` / `.update` / `.delete` | assignment_groups | Trang "Quản lý phụ trách" (`/quan-ly-phu-trach`): seed Admin/Assistant. BE `GET /assignment-groups` (+`:id`, `:key/users`) cố ý chỉ cần đăng nhập; `view` gate nav + route FE. Migration `1781100000000` |
| `profile.edit_info` / `.change_password` / `.edit_avatar` / `.edit_email` | profile | Tự sửa hồ sơ của chính mình (`PATCH /users/me/profile|password|avatar|email`): edit_info, change_password, edit_avatar seed 4 role; edit_email chỉ Admin. Migration `1779700000000`, `1779800000000` |
| `uploads.manage_limits` | uploads | Chỉnh giới hạn số lượng / dung lượng ảnh upload (avatar, đính kèm nghỉ phép), nhị phân, seed Admin/Assistant. Migration `1780000000000` |
| `periodic_tasks.audit_view` | periodic_tasks | Trang Lịch sử Công việc (log gộp), có scope, copy nguyên trạng từ `periodic_tasks.view`. Migration `1783200000000` |
| `periodic_tasks.approve` / `.edit_locked` | periodic_tasks | Bật/tắt khoá Task (có scope, seed Admin/Assistant/Manager) / sửa Task đang khoá (nhị phân, chỉ Admin). Migration `1782600000000` |
| `periodic_tasks.performance_view` | periodic_tasks | Phạm vi xem trang Hiệu suất công việc (thiếu = chỉ của mình). Migration `1784500000000` |
| `periodic_tasks.feedback_history_view` | periodic_tasks | Xem lịch sử sửa feedback, nhị phân, seed Admin/Manager. Migration `1786519000000` |
| `fanpage_teams.manage` | fanpage_teams | Phân nhân sự vào Team Fanpage, thêm/sửa/xoá team, nhị phân, chỉ Admin. Migration `1786523000000` |

Nghĩa là: Admin vào trang Phân quyền **BẬT/TẮT bất kỳ permission nào ở bảng trên** → BE **thật sự
chặn/mở** ngay (không cần deploy; cache quyền ở BE tối đa ~30 giây), FE **tự ẩn/hiện** sau tối đa khoảng 5 phút
(đính chính 22/12/2026: không còn "60 giây" - xem gạch đầu dòng FE bên dưới).

→ **Việc cần làm tiếp:** Không còn backlog migration cho các key trên. *(22/12/2026: migration mới nhất
`1786560000000-SeedDocumentToolsPermission` phải chạy tay trên DB thật thì trang Công cụ tài liệu mới hiện.)*

**Cách hoạt động kỹ thuật (đúng nguyên tắc "API và UI đồng bộ" — mục 1, quy tắc kỹ thuật #1):**

- **BE**: `PermissionGuard` (`common/guards/permission.guard.ts`) đọc metadata từ decorator
  `@RequirePermission('resource.action')`, tra `role_permissions` theo `user.role` — 403 nếu không có
  dòng khớp. Đây là nơi chặn THẬT SỰ, y hệt nguyên tắc cũ với `@Roles()`, chỉ khác nguồn dữ liệu (DB thay
  vì hardcode).
- **FE**: `GET /roles/my-permissions` (mở cho MỌI user đã đăng nhập, không cần quyền gì — tự hỏi "quyền
  của chính tôi" không thể bị chính cơ chế phân quyền chặn, nếu không sẽ tự khoá luôn UI của chính mình)
  trả về `{ [permissionKey]: scope | null }`. Hook `useMyPermissions()` (`lib/hooks/useMyPermissions.ts`)
  là **hook DUY NHẤT** toàn app dùng để quyết định hiện/ẩn UI cho phần đã migrate — `can(key)` trả
  true/false, `scope(key)` trả phạm vi. *(Đính chính 22/12/2026: `staleTime` nay là 30 phút; UI người khác cập nhật
  nhờ chữ ký `permSig` trong `/notifications/poll` (nhịp 300s) -> `usePermissionChangeSignal` invalidate `my-permissions`,
  tức trễ tối đa ~5 phút. Câu gốc: "`staleTime=60s` — UI người khác tự cập nhật trong tối đa 60s".)* Admin đổi ma trận quyền
  không cần F5 (riêng chính Admin vừa đổi thì cập nhật ngay, do
  `useUpdateRolePermissions` tự invalidate `my-permissions` sau khi lưu).
- **`nav-config.tsx`** hỗ trợ SONG SONG 2 cơ chế trên cùng 1 mảng `NAV_ITEMS`: field `roles: string[] |
  null` (tĩnh) và field `permission?: string` (động). *(Đính chính 22/12/2026: hiện ~31 mục nav đã dùng `permission`
  (kèm `requireAll` khi cần AND), không còn "CHỈ mục Phân quyền".)* Item nào có `permission` thì BỎ QUA `roles` — xem comment
  trong chính file đó để biết quy tắc chọn dùng field nào khi thêm mục nav mới.
- **Trang `/phan-quyen`** (`app/(dashboard)/phan-quyen/page.tsx`) tự áp dụng ĐÚNG cơ chế nó quản lý:
  chặn cả ở mức route (redirect + toast nếu thiếu `roles.view`, phòng trường hợp gõ thẳng URL bỏ qua
  sidebar) lẫn từng nút hành động (`roles.manage` quyết định hiện nút Tạo/Sửa/Xoá/Lưu ma trận, thiếu thì
  chỉ xem read-only).

**Endpoint đầy đủ (`roles.controller.ts`, tất cả qua `JwtAuthGuard` + `PermissionGuard`):**

| Endpoint | Quyền cần | Ghi chú |
|---|---|---|
| `GET /roles/my-permissions` | Không cần gì (chỉ cần đăng nhập) | Self-referential fix — không thể đòi `roles.view` để hỏi "tôi có quyền gì", vì FE cần gọi API này TRƯỚC KHI biết mình có `roles.view` hay không |
| `GET /roles` | `roles.view` | Danh sách Role kèm ma trận quyền đầy đủ |
| `GET /permissions` | `roles.view` | Danh mục permission hệ thống (để UI vẽ ma trận theo `resource`) |
| `POST /roles` | `roles.manage` | Tạo Role tuỳ chỉnh |
| `PATCH /roles/:id` | `roles.manage` | Sửa tên/mô tả (không đổi được `code`) |
| `DELETE /roles/:id` | `roles.manage` | Không xoá được role hệ thống. *(Đính chính 22/12/2026: role tuỳ chỉnh ĐANG có người dùng vẫn xoá được - user của role đó tự chuyển về `employee`, trả `usersReassigned`. Từ 2d6f74e: bị chặn nếu đây là role DUY NHẤT giữ `roles.manage` ở ma trận Toàn cục.)* |
| `PATCH /roles/:id/permissions` | `roles.manage` | Ghi đè TOÀN BỘ ma trận quyền của 1 Role. Key trùng / key không tồn tại -> 400 (2d6f74e) |
| `GET /roles/colors` | Không cần gì (chỉ cần đăng nhập) | id/code/name/màu của mọi Role, để FE tô Tag màu - không lộ ma trận quyền |
| `GET/PUT/DELETE /roles/:id/department-overrides[/:departmentId]` | `roles.manage` | Override theo Phòng ban (xem §1.8). Phòng ban không tồn tại -> 404; key trùng / lạ -> 400 (2d6f74e) |

**An toàn đã cài sẵn (đọc `roles.service.ts` để xác nhận):** không cho xoá 4 role hệ thống, không cho
xoá role đang có user gán, không cho đổi `code` sau khi tạo (tránh mồ côi `users.role` — cột này giờ là
`VARCHAR(50)` + FK tới `roles.code`, không còn ENUM cứng). ~~**Chưa có** cơ chế chặn Admin tự khoá hết
quyền `roles.manage` của chính role mình đang mang (tự khoá cửa) — xem mục 4.~~ *(Đính chính 22/12/2026: ĐÃ CÓ luật
"chống khoá trang Phân quyền" - `RolesService.assertGuardianNotOrphaned()`: không cho gỡ `roles.manage` khỏi / xoá role
DUY NHẤT còn giữ quyền này ở ma trận **Toàn cục**. 2d6f74e sửa: chỉ đếm dòng Toàn cục của role KHÁC (trước đây đếm cả
override Phòng ban/Vị trí, kể cả dòng từ chối), chạy trong transaction có khoá `SELECT ... FOR UPDATE` (2 Admin gỡ song
song không cùng lọt), và áp cho cả `DELETE /roles/:id`. Root Admin luôn vào được trang Phân quyền.)*

---

### 1.8. Position (Vị trí) — tầng override THỨ 3, ưu tiên CAO NHẤT (thêm 2026-09-10, ĐANG TRIỂN KHAI)

> Kế hoạch đầy đủ:
> `AZ-Workbase Skills/PLAN_POSITION_FIELD_VISIBILITY_ASSIGNMENT_GROUPS.md`. Trạng thái tại thời điểm
> cập nhật mục này: **Phase 1 + Phase 2 (Position nền tảng + Override Action Permission theo Position)
> đã code + build + test xong CẢ BE lẫn FE** — FE: trang `/phan-quyen`, Drawer "Ma trận quyền" giờ có
> đủ 3 tab `Toàn cục` / `Theo phòng ban` / `Theo Vị trí` (component `PositionOverridesPanel.tsx`, wire
> vào `RolePermissionsDrawer` trong `page.tsx`, gate bằng `can('positions.view')` giống hệt
> `canManageDepartments`/`departments.view`). Xem WORKFLOW_LOG.md ngày 2026-09-10 (2 entry, entry sau
> cùng là bản audit+FE-wiring mới nhất). ~~**Phase 3 (UI Visibility Rules - ẩn field/tab theo
> Role×Phòng ban×Vị trí) và Phase 4 (Assignment Group Config) CHƯA làm**~~
>
> **Đính chính trạng thái (đối chiếu code 22/12/2026):** Phase 3 và Phase 4 ĐÃ có code - module `ui-visibility`
> (bảng `ui_visibility_rules`, `GET /ui-visibility/my-hidden`, `GET/PUT/DELETE /roles/:id/ui-visibility-rules`, key
> `tab:*` / `field:*` dùng ở Chi tiết khách hàng, xem §2.19 và `CUSTOMER_HISTORY.md`) và module `assignment-groups`
> (bảng `assignment_group_configs`, trang `/quan-ly-phu-trach`, xem §2.19 + bảng bổ sung §1.7). Mức độ hoàn thành chi tiết
> theo PLAN xem `PLAN_POSITION_FIELD_VISIBILITY_ASSIGNMENT_GROUPS.md`.

**Khái niệm:** `Position` (bảng `positions`) là 1 lớp phân quyền chi tiết hơn Role, đặt DƯỚI Role (vd
Role `employee` + Position `content`/`editor`/`media`, hoặc Role `admin` + Position `hr`/`it`/`director`/
`ceo`). 1 User có 1 Role (bắt buộc) + tối đa 1 Position (`users.position_id`, **luôn nullable, KHÔNG bắt
buộc**). `positions.department_id` **chỉ mang tính gợi ý hiển thị**, KHÔNG ràng buộc user phải thuộc
đúng phòng ban đó mới chọn được Position tương ứng.

**Thứ tự ưu tiên override — TUYẾN TÍNH 3 TẦNG (không phải ma trận tổ hợp Phòng ban × Vị trí):**

```
Override theo Vị trí (position_id ≠ NULL, department_id = NULL)
        ▼ (nếu không có dòng)
Override theo Phòng ban (department_id ≠ NULL, position_id = NULL)
        ▼ (nếu không có dòng)
Toàn cục / Global (cả hai đều NULL)
```

1 dòng `role_permissions` chỉ được set `department_id` HOẶC `position_id`, không cả hai. Dòng override
Position **không lọc theo `departmentId` của user** — áp dụng bất kể user đang thuộc phòng ban nào (đây
là điểm dễ nhầm nhất khi đọc code `PermissionsService.loadRolePermissionMap()`).

**Endpoint mới (`roles.controller.ts`, quyền `roles.manage`, mirror y hệt `department-overrides` đã có
ở mục 1.7):**

| Endpoint | Ghi chú |
|---|---|
| `GET /roles/:id/position-overrides` | Danh sách override theo Vị trí của Role này |
| `PUT /roles/:id/position-overrides/:positionId` | Ghi đè toàn bộ quyền của Role cho 1 Vị trí cụ thể |
| `DELETE /roles/:id/position-overrides/:positionId` | Xoá override |

`GET /roles/my-permissions` giờ tính CẢ override Position của chính user gọi (BE tự đọc
`user.positionId` từ JWT/DB, FE không cần truyền gì thêm).

**Module CRUD Position mới:** `positions/` (`GET/POST/PATCH/DELETE /positions`, quyền
`positions.manage`) — chặn xoá nếu Position đang có User gán hoặc `isSystem=true` (KHÔNG dựa vào FK
`ON DELETE SET NULL` để âm thầm gỡ Position khỏi User, dù kỹ thuật vẫn an toàn — chặn tường minh để
Admin chủ động xử lý trước).

**⚠️ Bug đã phát hiện & sửa khi audit lại BE (2026-09-10, trước khi làm FE):**
1. `GET /positions`/`GET /positions/:id` trước đây gate CHUNG với `positions.manage` (chỉ Admin/Assistant)
   — Manager (scope='department' trên `users.manage`) không list được Position để chọn khi tạo nhân viên
   (403). Đã tách permission `positions.view` riêng (xem bảng permission ở trên), gán cho cả 4 role, giữ
   nguyên `positions.manage` chỉ Admin/Assistant cho CUD.
2. `POST /auth/register` (đăng ký công khai) hoàn toàn không có field `positionId` lẫn endpoint public để
   lấy danh mục — đã thêm `GET /positions/public` (mirror `GET /departments/public`, không cần đăng nhập,
   chỉ id/name) + field `positionId` (tuỳ chọn) vào `RegisterDto`/`AuthService.register()`/
   `UsersService.createPendingRegistration()` (có validate tồn tại, ném `NotFoundException` nếu ID bịa,
   giống hệt cách `departmentId` đang được validate ở luồng này).
3. `CreateUserDto`/`UpdateUserDto` (Admin/Manager tạo/sửa nhân viên) trước đây cũng thiếu field
   `positionId` — `ValidationPipe` global (`whitelist: true`) tự strip field này nếu client gửi lên, khiến
   KHÔNG CÓ CÁCH NÀO gán Position cho User qua bất kỳ luồng nào. Đã thêm vào cả 2 DTO.
4. `JwtStrategy.validate()` (`request.user`) trước đây thiếu `positionId` — `PermissionGuard` đọc đúng
   `user.positionId` nhưng luôn nhận `undefined`, khiến MỌI override theo Position (Phase 2) không có
   hiệu lực trên request thật dù DB cấu hình đúng. Đã thêm `positionId: user.positionId` vào object trả
   về của `validate()`.

**⚠️ Bug/thiếu sót phát hiện thêm khi rà soát lần 2 (2026-09-10, trước khi làm FE) — đã sửa:**
5. `DELETE /positions/:id` trước đây gate CHUNG với `positions.manage` (cùng permission với tạo/sửa) —
   không tách được quyền "được sửa nhưng không được xoá" như pattern `departments.manage`/
   `departments.delete` đã có sẵn. Đã thêm permission `positions.delete` riêng (migration
   `AddPositionsDeletePermission1780600000000`, seed CHỈ cho `admin`, giống hệt cách `departments.delete`
   đang được seed), đổi `@RequirePermission` của endpoint DELETE sang `positions.delete`.
   `positions.manage` (POST/PATCH) giữ nguyên không đổi.
6. Các query load `User` (`UsersService.findOne`/`findAll`/`listTrash`/`findPendingApprovals`) chỉ join
   quan hệ `department`, KHÔNG join `position` — dù entity đã khai quan hệ `position` đầy đủ, response
   của GET /users, GET /users/:id, GET /users/trash, GET /users/pending-approvals đều thiếu object
   `position` (chỉ có `positionId` thô), khiến FE không thể hiển thị tên Vị trí ở bảng Nhân viên/Chi tiết/
   Thùng rác/Duyệt đăng ký. Đã thêm `'position'` vào relations/`leftJoinAndSelect` ở cả 4 chỗ.
   **CHƯA sửa** `UsersService.findById()` (dùng bởi `JwtStrategy.validate()` MỌI request + `GET /users/me`)
   — đây là bug CŨ, có SẴN từ trước với cả `department` (không load relation nào), CỐ TÌNH không đụng vào
   vì `findById()` chạy trên mọi request đã đăng nhập (thêm JOIN ở đây ảnh hưởng hiệu năng toàn hệ thống,
   không riêng gì Position) — nếu muốn Trang Profile tự xem chính mình hiển thị đúng Department/Position,
   cần sửa RIÊNG ở `UsersController.getProfile()` (dùng 1 query có relations khác, không tái sử dụng
   `findById()`), không nằm trong phạm vi đợt sửa Position này.

Xem chi tiết đầy đủ ở `WORKFLOW_LOG.md` 2 entry ngày 2026-09-10 ("Audit BE Phase 1+2 Position" và bản ghi
tiếp theo về `positions.view`).

**⚠️ Bug đã phát hiện & sửa trong lúc code phase này:** `PermissionsService.invalidate(roleCode,
departmentId)` (dùng để xoá cache sau khi Admin lưu override) trước đây dựng lại đúng 1 cacheKey khớp
CHÍNH XÁC — sau khi cache key có thêm chiều `positionId`, cách này bỏ sót các user cùng phòng ban nhưng
có Position khác nhau (cache stale tối đa 30s). Đã sửa thành quét + so khớp đúng 1 dimension được
truyền, bỏ qua dimension còn lại — có test khoá hành vi ở `permissions.service.spec.ts` (nhóm
`invalidate - BUG FIX`).

---



## 2. Đối chiếu theo từng module (trạng thái thực tế — đọc trực tiếp code tại thời điểm cập nhật)

> Chú thích: ✅ = đã khớp đúng rule ở mục 1 (hoặc, riêng mục 2.10, khớp đúng cơ chế riêng của chính nó -
> xem mục 1.7). ⚠️ = chưa rà soát/chưa khớp — cần 1 phiên riêng để sửa. 🟦 = có mô hình quyền riêng theo
> chủ đích (xem mục 1.6), không thuộc thang ✅/⚠️ thông thường.
>
> **⚠️ Cập nhật 2026-10-16:** các đoạn nhắc `@Roles(...)` ở §2.1→§2.9 bên dưới là **lịch sử đối chiếu** (lúc rà soát 2026-08/09). Từ
> 2026-09-04 toàn bộ module đã chuyển sang `@RequirePermission()` + `PermissionGuard` (xem mục 1.7); `@Roles()`/`RolesGuard` không còn
> trong code. Phần BỀN VỮNG của mỗi mục con là **rule nghiệp vụ** (ai được làm gì); decorator cụ thể luôn kiểm tra lại bằng
> `grep -n RequirePermission backend/src/modules/<module>/*.controller.ts` trước khi dựa vào.

### 2.1. Khách hàng / Chia Data (`modules/customers`) — ✅ ĐÃ KHỚP (6 sub-resource đã vá xong)

> ⚠️ **Cần rà soát lại (22/12/2026, commit 2d6f74e):** `DELETE /customers/deposits/:id` trước đây chỉ gate theo key (IDOR B1-01: xoá được
> phiếu nạp của khách ngoài phạm vi) - nay kiểm phạm vi khách trong service (ngoài phạm vi -> 404); phiếu nạp/rút gửi giống hệt
> trong 10 giây trả lại phiếu cũ (`customers/helpers/double-submit.guard.ts`); chia data khoá dòng chống trùng phân công. Dòng
> "Xoá" / "FE — nút Xoá" ở bảng dưới còn mô tả cơ chế `role === ADMIN` cũ (`customers.controller.ts`, `customers.service.ts`,
> `customers-withdrawals.service.ts`).

| Hành động | File chịu trách nhiệm |
|---|---|
| Filter Xem (View) | `CustomerAccessHelper.applyViewFilter()` — dùng chung cho `findAll`, `findOne`, `getAssigned`, `getUnassigned`, `getStats*` |
| Filter Sửa (Update) | Gián tiếp qua `findOne()` (dùng lại `applyViewFilter`) — không có bộ điều kiện riêng |
| Xoá | *(Đính chính 22/12/2026: `CustomerAccessHelper.canDelete()` đã bị xoá.)* Xoá mềm = `@RequirePermission('customers.delete')` + khách phải nằm trong phạm vi xem (`findOne()`); xoá vĩnh viễn trong thùng rác = `customers.hard_delete`. Mặc định seed chỉ Admin. *(Cũ: `role === ADMIN`, `@Roles(Role.ADMIN)`)* |
| Gán data (`bulkAssign`) | Có rule chặt hơn 1 chút cho Employee (chỉ gán được KH mình tạo & chưa ai nhận, hoặc đang là sales chính của mình) — xem chú thích trong `customer-access.helper.ts` |
| FE — nút Xoá | `chia-data/page.tsx`: `canDelete = can('customers.delete')`; `customers/page.tsx` truyền `canDeleteCustomer` theo cùng key. *(Cũ: `user?.role === 'admin'`)* |
| Spec test khoá hành vi | `customer-access.helper.spec.ts`, phần mở rộng trong `customers.service.spec.ts` |

**✅ ĐÃ VÁ (2026-08-28, đối chiếu trực tiếp từng dòng code, xác nhận sau khi merge) — cả 6 endpoint
sub-resource phát hiện thiếu filter ở lần rà soát trước đã được sửa:**

| Endpoint | File/hàm | Đã sửa thành |
|---|---|---|
| `POST /customers/:id/notes` | `createNote()` | Gọi `assertCustomerAccessible(customerId, userId, userRole)` trước khi ghi |
| `GET /customers/:id/deposits` | `getDeposits()` | Gọi `assertCustomerAccessible()` trước khi đọc |
| `POST /customers/:id/deposits` | `createDeposit()` | Gọi `assertCustomerAccessible()` — Manager không còn tạo được deposit ngoài phòng ban quản lý |
| `DELETE /customers/deposits/:id` | Controller | Đổi `@Roles(ADMIN, MANAGER)` → `@Roles(Role.ADMIN)` — đúng rule Xoá tuyệt đối ở mục 1 |
| `GET /customers/:id/assignment-history` | `getAssignmentHistory()` | Gọi `assertCustomerAccessible()` |
| `GET/PATCH /customers/:id/group-memberships*` | `customer-group-memberships.service.ts` | Thêm `assertCustomerAccessible()` riêng (dùng `customerRepo.createQueryBuilder()` + `CustomerAccessHelper.applyViewFilter()`) — có spec test riêng khoá hành vi (`customer-group-memberships.service.spec.ts`). **Cập nhật 2026-09-08:** `PATCH` đổi permission key sang `customer_group_memberships.set` (tách riêng khỏi `customers.edit`) — xem mục 1.7 và mục 3 |

**Rút tiền (PLAN_WITHDRAWAL_LEAVE_EXPORT, W1–W5) — sub-resource mới, KHÔNG thêm permission key/migration seed nào** (dùng lại `customers.view/edit/delete`; `customers-withdrawals.service.ts`):

| Endpoint | Permission | Ghi chú |
|---|---|---|
| `POST /customers/:id/withdrawals` | `customers.edit` | Qua `assertCustomerAccessible()` (ngoài phạm vi → 404). Audit `CREATE_WITHDRAWAL` |
| `GET /customers/:id/withdrawals` | `customers.view` | Tối đa 50 phiếu mới nhất; cùng cổng phạm vi |
| `GET /customers/:id/finance-summary` | `customers.view` | Tổng nạp / Đã rút / Nạp thực TOÀN THỜI GIAN (SUM trong DB) |
| `PATCH /customers/withdrawals/:id` | `customers.edit` | Chỉ sửa ghi chú. Audit `UPDATE_WITHDRAWAL_NOTE` |
| `DELETE /customers/withdrawals/:id` | `customers.delete` | Cũng kiểm tra phạm vi khách (từ 2d6f74e `deleteDeposit` cũng vậy - trước đó chỉ gate theo key). Audit `DELETE_WITHDRAWAL` (lưu snapshot) |

- Route 2 đoạn `withdrawals/:id` khai TRƯỚC `@Patch(':id')`/`@Delete(':id')` (có spec khoá thứ tự + key quyền).
- `GET /customers/stats` trả thêm `totalWithdrawalAmount`, `netDepositAmount` (cùng phạm vi xem + bộ lọc + khung ngày với Tổng nạp; Nạp thực có thể ÂM).
- UI visibility: key `tab:withdrawals` (`ui-visibility.constants.ts`). FE ẩn 2 thẻ Đã rút/Nạp thực và khối 3 chỉ số ở Drawer khi Admin ẩn `tab:withdrawals` **hoặc** `tab:deposits` (Nạp thực = nạp − rút, để lộ sẽ suy ra được số đã ẩn).
- Xoá khách: xoá mềm giữ nguyên phiếu rút (thẻ thống kê dùng `innerJoin` nên không cộng phiếu của khách đã xoá mềm); xoá vĩnh viễn → FK `ON DELETE CASCADE` xoá phiếu rút cùng khách (giống phiếu nạp). Audit FE: nhãn `CREATE/UPDATE_WITHDRAWAL_NOTE/DELETE_WITHDRAWAL` + entity `withdrawal` ở `audit-meta.ts` (có test lưới an toàn đối chiếu BE).

Toàn bộ 6 điểm trên giờ đi qua đúng "1 nguồn áp filter duy nhất" (`assertCustomerAccessible`/
`applyViewFilter`), không còn endpoint nào bỏ sót.

### 2.2. Nhân viên (`modules/users`) — ✅ ĐÃ KHỚP

> ⚠️ **Cần rà soát lại (22/12/2026, commit 2d6f74e):** hành vi đổi: người không phải Admin không còn reset mật khẩu / sửa role / khoá / mở
> khoá tài khoản Admin; Admin thường không làm vậy với Root Admin; không ai tự reset mật khẩu mình qua endpoint quản trị;
> `GET /users/all` chỉ trả tài khoản đã duyệt; duyệt/từ chối song song -> request thua nhận 409. Bảng dưới còn dùng cột
> `@Roles(...)` lịch sử và có 2 dòng lỗi thời đã đính chính (`users.controller.ts`, `users.service.ts`).

Đối chiếu trực tiếp `users.controller.ts` + `UsersAccessHelper` (`helpers/users-access.helper.ts`,
pattern giống hệt `CustomerAccessHelper`):

| Endpoint | Guard hiện tại |
|---|---|
| `GET /users/all` (dropdown rút gọn) | `ADMIN, MANAGER, ASSISTANT, EMPLOYEE` — ✅ đúng, không nhạy cảm. Từ 2d6f74e chỉ trả tài khoản **đã duyệt** (`approvalStatus='approved'`) |
| `GET /users` (danh sách đầy đủ) | `ADMIN, ASSISTANT, MANAGER` + `UsersAccessHelper.applyViewFilter()` (Manager chỉ thấy phòng ban mình quản lý + chính mình) |
| `GET /users/:id` | Như trên |
| `GET /users/me` | Không giới hạn role (tự xem bản thân) — ✅ đúng |
| `GET /users/pending-approvals` | `ADMIN, ASSISTANT, MANAGER` — Manager chỉ thấy user đăng ký vào phòng ban mình quản lý (`getManagedDepartmentIds`) |
| `POST /users` (tạo mới) | `ADMIN, ASSISTANT, MANAGER` — Manager chỉ tạo được trong phòng ban mình quản lý |
| `PATCH /users/:id` (sửa) | `ADMIN, ASSISTANT, MANAGER` + `UsersAccessHelper.canManageUser()` |
| `PATCH /users/:id/approve`, `.../reject` | `ADMIN, ASSISTANT, MANAGER` — Manager chỉ duyệt/từ chối đúng phòng ban mình quản lý (khớp rule §2.8) |
| `PATCH /users/:id/reset-password` | `ADMIN, ASSISTANT, MANAGER` + `canManageUser()`. Từ 2d6f74e: đích là Admin -> chỉ Admin; đích là Root Admin -> chỉ Root Admin; đích là chính mình -> 403 (dùng `PATCH /users/me/password`) |
| `PATCH /users/:id/unlock-login` | `users.manage` + `canManageUser()` (cùng phạm vi với reset-password) — mở khoá sớm tài khoản bị khoá đăng nhập do sai mật khẩu quá 5 lần; `GET /users` trả thêm `loginLockSeconds`. Từ 2d6f74e: đích là Admin -> chỉ Admin |
| ~~`GET/PUT /users/:id/profile`~~ | *(Đính chính 22/12/2026: không có route này.)* Tự sửa hồ sơ: `PATCH /users/me/profile` (`profile.edit_info`), `me/avatar` (`profile.edit_avatar`), `me/email` (`profile.edit_email`), `me/password` (`profile.change_password`) |
| `PATCH /users/:id/soft-delete`, `PATCH /users/trash/:id/restore`, `GET /users/trash` | `users.delete` |
| `DELETE /users/trash/:id/hard-delete` | `users.hard_delete` |
| `GET/DELETE /users/:id/sessions[/:sid]` | `users.sessions` (xem §2.16) |

~~Không có endpoint Xoá user (đúng thiết kế — chỉ có `isActive=false` qua `update()`).~~ *(Đính chính 22/12/2026: đã có
xoá mềm / khôi phục / xoá vĩnh viễn ở 3 dòng cuối bảng trên. Rủi ro còn mở, chưa sửa - cần chủ dự án quyết: `users.delete` /
`users.hard_delete` không chặn đích là Admin nếu Admin cấp 2 quyền này cho role khác; người có `users.manage` không phải Admin
vẫn gán được role tuỳ chỉnh có nhiều quyền hơn mình - xem báo cáo nhóm A.)* Spec test:
`users.service.spec.ts` (cover approve/reject/create/update/resetPassword theo từng role; khối `[A1] rà soát lỗi auth/users`
khoá các luật mới của 2d6f74e).

### 2.3. Máy chấm công (`modules/zk-device`) — ✅ ĐÃ KHỚP

> ⚠️ **Cần rà soát lại (22/12/2026, commit 2d6f74e):** phạm vi `attendance.view` từng bị bỏ qua ở 2 chỗ - đã vá: (1) xuất chấm công
> (`attendance-export.controller.ts`) không truyền scope nên Manager phạm vi phòng ban xuất được toàn công ty (C-ATT-1); (2) scope
> `own` rơi vào "không giới hạn" ở `getAttendanceLogs`/`getAttendanceSummary` (`zk-device.service.ts`, C-ATT-2). Xuất chấm công
> nay giới hạn tối đa 366 ngày. `/iclock/*` (ADMS) có thể chặn theo IP nguồn bằng biến môi trường `ZK_ADMS_ALLOWED_IPS`
> (tuỳ chọn, `common/security/adms-source.ts`). Cần xác nhận lại trên dữ liệu thật.

Đối chiếu trực tiếp `zk-device.controller.ts`: `@Roles(ADMIN, ASSISTANT, MANAGER)` áp ở mức class, Manager
bị giới hạn theo phòng ban ngay trong từng service method (`mapUser`, `unmapUser`, `getAttendanceLogs`,
`getAttendanceSummary` — lọc theo `matchedUser.departmentId IN (:...deptIds)`). Riêng
`DELETE /attendance-logs/cleanup` (xoá vĩnh viễn log) tách decorator riêng `@Roles(Role.ADMIN)` — đúng
rule Xoá tuyệt đối. `zk-device-cron.controller.ts` (nội bộ) và `adms.controller.ts` (`/iclock/*`, máy
chấm công gọi thẳng, không qua JWT) không thuộc phạm vi rule RBAC người dùng.

### 2.4. Nhóm liên kết (`modules/link-groups`) — ✅ ĐÃ KHỚP (CRUD chung) / 🟦 Quản lý chính-phụ (mô hình riêng, không đổi)

- `link-categories.controller.ts`, `link-groups.controller.ts` (CRUD Category/Group nói chung — tạo,
  sửa, khoá/mở): **✅ đối chiếu trực tiếp từng dòng decorator, xác nhận đúng 100%** — toàn bộ mutation
  (`create`, `update`, `lock`/`unlock`, `activate`/`deactivate`) đã là `@Roles(ADMIN, ASSISTANT)`; riêng
  `Delete` đã tách decorator độc lập `@Roles(ADMIN)`, không gộp chung với các hành động sửa khác — đúng
  rule Xoá ở mục 1.
  **Quyết định đã chốt (chủ dự án, 2026-08-28):** Manager **KHÔNG** có quyền ghi ở module này (không
  giống Customer/ZK Device — Manager không bị giới hạn theo phòng ban ở đây, mà bị loại hẳn khỏi quyền
  ghi). Lý do: module này chưa có khái niệm phòng ban gắn với Category/Group (câu hỏi thiết kế treo từ
  trước) — thay vì chờ thiết kế xong mới xử lý, chủ dự án chốt luôn hướng an toàn: chỉ Admin/Assistant
  được CRUD, Manager chỉ có quyền Xem (giống Employee, qua `GET /link-groups` mở cho mọi user đã đăng
  nhập — xem gạch đầu dòng tiếp theo). Nếu sau này có nhu cầu phân quyền Category/Group theo phòng ban,
  cần 1 quyết định thiết kế riêng, không suy ra ngầm từ rule mục 1.
- `GET /link-groups` (danh sách group cho checklist "tham gia nhóm" khi tạo/sửa khách hàng): **cố ý mở
  cho MỌI user đã đăng nhập**, không áp rule mục 1 — đây là dữ liệu tham chiếu (danh mục), không phải
  dữ liệu cần phân quyền xem. Không đổi.
- `customer-group-memberships.controller.ts` (checklist khách hàng đã-join nhóm nào): ✅ đã áp
  `CustomerAccessHelper.applyViewFilter()` qua `assertCustomerAccessible()` (xem mục 2.1) — đúng hướng
  self-view/phòng ban theo đúng phạm vi Customer liên quan. Spec test đã cập nhật khớp implementation
  thật (`customer-group-memberships.service.spec.ts` — trước đó mock sai `findOne`, nay dùng đúng
  `createQueryBuilder`).
- **`link-group-managers.controller.ts` + `link-group-managers.service.ts` (MỚI — "Quản lý chính/phụ"
  theo từng Group cụ thể) — 🟦 mô hình quyền riêng theo chủ đích, xem mục 1.6:**
  - `GET /link-groups/managed-by-me`: Admin thấy TẤT CẢ group; user thường CHỈ thấy group mình là quản
    lý chính hoặc phụ.
  - `GET /link-groups/:id/managers`: chỉ Admin/quản lý chính/quản lý phụ của group đó mới xem được.
  - `POST /link-groups/:id/managers`, `DELETE /link-groups/:id/managers/:userId` (thêm/xoá quản lý phụ):
    chỉ Admin hoặc **chính quản lý chính** của group đó — quản lý phụ KHÔNG được thêm/xoá quản lý phụ
    khác.
  - Logic thuần tách riêng ở `helpers/link-group-access.helper.ts` (`canManage`, `canEditSecondaryManagers`),
    có spec test riêng (`link-group-access.helper.spec.ts`, `link-group-managers.service.spec.ts`).
  - **Lưu ý:** đây KHÔNG phải "Xoá" theo nghĩa mục 1 (xoá bản ghi dữ liệu) — chỉ là gỡ 1 quan hệ phân
    công quản lý, tương đương "bỏ gán sales" ở Customer, nên quản lý chính (dù không phải Admin) vẫn
    được phép gỡ quản lý phụ mà không vi phạm rule "Employee không bao giờ được xoá".
  - **FE — trang `/nhom-toi-quan-ly` (MỚI, fix 2026-09-11):** trước đây trang này KHÔNG có route guard
    nào (hiện với MỌI role đã đăng nhập bất kể Admin tắt quyền gì qua `/phan-quyen`) — khác biệt so với
    MỌI trang khác trong app. Đã thêm gate `permission: 'link_groups.my_managed'` ở `nav-config.tsx` +
    `useEffect` redirect ở chính `page.tsx` (cùng pattern `attendance-device/page.tsx`). Đây CHỈ là
    permission "được thấy trang", KHÔNG thay thế mô hình quyền tài nguyên cụ thể ở trên (dữ liệu bên
    trong trang vẫn luôn lọc đúng theo `managed-by-me`, nút "Quản lý" thêm/xoá quản lý phụ vẫn luôn gate
    bằng `canManage`/`canEditSecondaryManagers` ở BE, không đổi).

### 2.5. Nguồn Media (`modules/media-sources`) — ✅ ĐÃ KHỚP

**Đối chiếu trực tiếp từng dòng decorator, xác nhận đúng 100%** — `media-sources.controller.ts`: toàn bộ
mutation (`create`, `update`, `lock`, `unlock`) đã là `@Roles(ADMIN, ASSISTANT)`; `remove` (Xoá) đã tách
riêng `@Roles(ADMIN)`. `GET /media-sources` (danh sách để chọn "Nguồn" khi tạo khách hàng) cố ý mở cho
mọi user — không đổi.

**Quyết định đã chốt (chủ dự án, 2026-08-28):** giống hệt §2.4 — Manager **KHÔNG** có quyền ghi ở module
này, chỉ Admin/Assistant CRUD (Assistant không Xoá). Cùng lý do: module chưa có khái niệm phòng ban gắn
với Media Source, chủ dự án chốt hướng an toàn thay vì để treo.

### 2.6. Nghỉ phép (`modules/leave-requests`) — ✅ ĐÃ KHỚP

> ⚠️ **Cần rà soát lại (22/12/2026, commit 2d6f74e):** (1) người không phải Admin KHÔNG còn tự duyệt / tự sửa hộ / tự đưa đơn đã duyệt
> của chính mình vào thùng rác (`assertNotOwnRequest()`, C-LEAVE-2); (2) duyệt 2 đơn phép năm song song không còn làm số dư âm,
> duyệt bị từ chối khi số dư không đủ (C-LEAVE-3); (3) giới hạn khoảng ngày: `GET /leave-requests/approved-range` tối đa 62 ngày,
> Thống kê tối đa 731 ngày; (4) `attachmentKeys` khi tạo đơn chỉ nhận key trong `leave-attachments/{người tạo}/`, key đã gắn đơn
> khác -> 400; huỷ / xoá đơn không xoá file đơn khác còn dùng (IDOR C-LEAVE-1 / S9). Bảng role-cặp bên dưới vốn đã lỗi thời
> (xem cảnh báo giữa mục). File: `leave-requests.service.ts`, `leave-requests-stats.service.ts`.

> **Lịch tháng (2026-10-16):** `GET /leave-requests/mine/calendar` (`leave_requests.request`, chỉ đơn của chính mình) và
> `GET /leave-requests/calendar` (`leave_requests.view`, scope + rule `applyApproverScope` y hệt tab Lịch sử). Đơn **pending** CHỈ trả
> khi người gọi là Admin hoặc có thêm `leave_requests.approve` (controller tra `PermissionsService`); người chỉ có `view` chỉ thấy
> approved/rejected. Cả hai bỏ đơn đã huỷ/thùng rác (`cancelled_at IS NOT NULL`), chặn khoảng xem > 45 ngày, trả bản nhẹ (không email).
> Khác `GET /approved-range` (không lọc theo người xem, chỉ phục vụ bảng chấm công) — KHÔNG dùng route đó cho lịch.

> **Xuất Excel thống kê (2026-11-02, PLAN_WITHDRAWAL_LEAVE_EXPORT L3):** `POST /leave-requests/export/preview` và
> `POST /leave-requests/export` gate `leave_requests.approve` và dùng **scope của chính key `approve`** (KHÔNG phải `view`).
> Chọn đơn bằng cùng `buildRowsQuery()` của `GET /stats` (cùng kỳ/bộ lọc/loại Thùng rác) nên tổng đơn khớp tab Thống kê.
> `LeaveRequestsExportService.assertCanExport()` chặn 403 khi không phải Admin và `hasApproverScope()` = false (scope `own`/null
> sẽ KHÔNG bị `applyApproverScope` lọc nên bắt buộc chặn trước). ⚠️ Hệ quả đã biết: assistant mặc định `view`=department nhưng
> `approve`=all ⇒ xuất được phạm vi RỘNG hơn tab Thống kê họ đang xem. Muốn thu hẹp (min của view/approve) chỉ cần sửa
> `LeaveRequestsExportService.resolveScope()` — nguồn duy nhất. Audit `EXPORT_LEAVE_REQUESTS` (form, kỳ, bộ lọc, scope, số dòng).
> FE: nút "Xuất Excel" ở tab Thống kê hiện khi `can('leave_requests.approve')`.
>
> **Form E/F + biểu đồ (2026-11-02, L5):** body nhận `form` ∈ A–F (`E` = KPI + bảng + 3 chart gốc; `F` = A–E). Chart KHÔNG thêm
> quyền/endpoint/migration: dùng đúng số liệu `getStats()` đã qua scope của `approve`, chỉ khác cách ghi file
> (`leave-export.excel.ts` → `injectCharts`). Form E không kéo danh sách đơn (chỉ B/D/F kéo `getExportRequests`). Kỳ rỗng → không chart.
> Mọi ô/nhãn chart là text người dùng nhập đều qua `guardFormula` (chống formula injection). Người chỉ có `view` vẫn 403 ở cả 2 route.

**Đối chiếu trực tiếp `leave-requests.service.ts` (2026-08-28) — xác nhận cơ chế `RolePriority` chéo
phòng ban cũ đã bị THAY THẾ HOÀN TOÀN** bằng 2 bảng tra cứu cố định đúng rule đã chốt, không còn tồn tại
bất kỳ tham chiếu `RolePriority` nào ngoài comment giải thích lịch sử:

```ts
const ELIGIBLE_APPROVER_ROLES: Record<string, string[]> = {
  [Role.ADMIN]: [Role.ADMIN],
  [Role.ASSISTANT]: [Role.ADMIN],
  [Role.MANAGER]: [Role.ASSISTANT, Role.ADMIN],
  [Role.EMPLOYEE]: [Role.MANAGER, Role.ASSISTANT, Role.ADMIN],
};
```

| Người xin nghỉ có role | Ai được duyệt đơn này |
|---|---|
| `admin` | Chỉ `admin` |
| `assistant` | Chỉ `admin` |
| `manager` | `assistant` hoặc `admin` |
| `employee` | `manager` **CÙNG phòng ban với employee đó** (`department.manager_user_id = approverId`), hoặc `assistant`, hoặc `admin` |

- `approve()`/`reject()` đều gọi chung 1 hàm `isEligibleApprover()` — đúng nguyên tắc kỹ thuật #2 (1
  nguồn áp filter duy nhất). Khi `approverRole === MANAGER`, kiểm tra thêm
  `department.findOne({ id: requesterDepartmentId, managerUserId: approverId })` — nếu không khớp,
  ném `ForbiddenException` ngay (không có ngoại lệ "priority cao hơn thì vẫn duyệt được" như cơ chế cũ).
- `findPending()`/`findHistory()` dùng bảng ngược `VIEWER_SEES_REQUESTER_ROLES` (suy trực tiếp từ bảng
  trên) + áp thêm `departmentId IN (:...managedIds)` khi viewer là Manager — đối xứng đúng với
  `approve()`/`reject()`, tránh trường hợp thấy được trong danh sách nhưng bấm duyệt lại bị chặn (hoặc
  ngược lại).
- Manager chưa quản lý phòng ban nào (`managedIds.length === 0`) → trả về `[]` ngay, không query thêm.

**Spec test mới (2026-08-28, trước đó module này hoàn toàn chưa có file spec nào):**
`leave-requests.service.spec.ts` — 19 test, cover đủ toàn bộ ma trận role-cặp (bao gồm case dễ hiểu nhầm
nhất: `assistant` KHÔNG tự duyệt được cho `assistant` khác dù cùng "priority" theo cách hiểu cũ; `manager`
khác phòng ban bị chặn dù đúng role).

> ⚠️ **Bảng `ELIGIBLE_APPROVER_ROLES`/`VIEWER_SEES_REQUESTER_ROLES` ở trên đã LỖI THỜI** — đọc trực tiếp
> `leave-requests.service.ts` (comment đầu file, mục "PERMISSIONS.md mục 2.6 - ĐÃ ĐƯỢC GENERALIZE") xác
> nhận cơ chế role cứng này đã được thay bằng scope động (`leave_requests.approve` với `scope='all'` hoặc
> `scope='department'` qua bảng `department_managers`, cộng ngoại lệ `leave_approver_id` gán tay) từ trước
> — mục này chưa được viết lại cho khớp, chỉ mới cập nhật 2 điểm mới bên dưới. Không dùng bảng trên làm căn
> cứ khi audit module này — đọc code thật.

**[2026-09-22] 2 thay đổi mới theo yêu cầu chủ dự án:**
1. **Bỏ chặn trùng lịch khi tạo đơn (`create()`)** — TRƯỚC ĐÂY chặn "Bạn đã có đơn nghỉ trong khoảng thời
   gian này" nếu đơn mới overlap ngày với BẤT KỲ đơn PENDING/APPROVED nào khác của cùng người, kể cả khác
   hẳn loại phép (vd đã có đơn "Không lương" nguyên tháng thì không tạo được đơn "Gặp khách" 1 ngày bất kỳ
   trong tháng đó). Chủ dự án xác nhận đây không phải rule mong muốn → đã bỏ hẳn bước validate này (xem
   comment "BYPASS" trong `create()`). Không còn conflict check nào ở `create()` nữa.
2. **Permission mới `leave_requests.edit`** (`supports_scope=TRUE`, seed mặc định mirror `leave_requests.approve`:
   admin=all, manager=department, assistant=all, employee=không có) — endpoint `PATCH /leave-requests/:id`,
   cho phép người có quyền này (dùng chung rule `isEligibleApprover` với approve/reject) sửa
   `leaveType`/`startDate`/`endDate`/`duration`/`reason` của 1 đơn đang PENDING hoặc APPROVED. Dùng khi User
   báo lỡ set sai ngày sau khi đã gửi/đã duyệt. Nếu đơn đang APPROVED, `update()` tự cân bằng lại
   `annualLeaveBalance` (hoàn số ngày cũ, trừ lại số ngày mới) để không lệch số dư phép năm. KHÔNG check
   overlap/conflict khi sửa (đối xứng với bypass ở `create()`).

**[2026-09-28] Thùng rác + xoá mềm/xoá cứng đơn nghỉ phép (`leave_requests.delete` NAY CÓ SCOPE):**
- Xoá mềm = `status='cancelled'` + `cancelled_at` (không có cột `deleted_at`). **Đơn PENDING chỉ CHỦ ĐƠN huỷ được**
  (`PATCH :id/cancel`, quyền `request`, ở /nghi-phep) — `PATCH :id/trash` từ chối đơn pending với MỌI role kể cả Admin.
  Người khác chỉ huỷ được đơn ĐÃ duyệt/từ chối, từ nút "Huỷ" ở tab Lịch sử (`leave_requests.delete` + scope, cùng rule
  `isEligibleApprover` với duyệt/sửa hộ). Huỷ đơn APPROVED hoàn lại `annualLeaveBalance` (UPDATE có điều kiện, chỉ hoàn khi `affected=1`).
- Xoá vĩnh viễn (`DELETE :id`, `POST trash/bulk-delete`) CHỈ áp dụng đơn có `cancelled_at` (đơn trong Thùng rác), kể cả đơn
  từng pending do chủ đơn huỷ. Không có khôi phục. Dọn ảnh B2 best-effort.
- Xem tab Thùng rác dùng `leave_requests.view` (cùng phạm vi Lịch sử); mọi nút xoá gate `leave_requests.delete`.
- Bulk (`POST bulk-trash`, `POST trash/bulk-delete`, tối đa 100 id/lần): từng đơn độc lập, trả `{succeeded, failed[{id,reason}]}`.
- Migration `1784700000000-MakeLeaveRequestsDeleteScoped`: `supports_scope=TRUE`, dòng `role_permissions` cũ scope NULL → `all`.

**[2026-09-30] Tab "Thống kê" trang Duyệt phép (`GET /leave-requests/stats`):** gate `leave_requests.view`, cùng phạm vi với Lịch sử/Thùng rác.
Scope dùng ĐÚNG `LeaveRequestsService.applyApproverScope()` cho đơn và bản đối xứng `applyApproverScopeToUsers()` cho QUÂN SỐ
(mẫu số tỷ lệ xin nghỉ) — 2 hàm này PHẢI giữ cùng rule (phòng ban đang quản lý HOẶC `leaveApproverId = viewer`; admin/`all` không lọc).
Không có permission key mới, không migration. Không có scope hợp lệ → trả bộ số 0, không query DB.

### 2.7. Audit Logs (`modules/audit`) — ✅ ĐÃ KHỚP


**Đối chiếu trực tiếp `audit.controller.ts` (2026-08-28) — xác nhận cả 6/6 endpoint đã đồng nhất
`@Roles(Role.ADMIN, Role.ASSISTANT)`** (`GET /`, `GET /actions`, `GET /settings`, `POST /settings`,
`DELETE /cleanup`, `DELETE /bulk`) — không còn endpoint nào dùng `MANAGER` như trước. `manager` và
`employee` bị chặn hoàn toàn (403), không có ngoại lệ theo phòng ban — đúng rule đã chốt: audit log là dữ
liệu nhạy cảm mức hệ thống, không phải dữ liệu nghiệp vụ theo phòng ban. Có comment trong code tham chiếu
thẳng tới mục này của tài liệu, giải thích rõ đây là ngoại lệ có chủ đích cho việc `DELETE` (cleanup vận
hành hệ thống, khác với rule Xoá=chỉ-Admin áp cho dữ liệu nghiệp vụ ở mục 1).

**Retention tự động (`modules/retention`, PLAN_RETENTION_SECURITY_ROADMAP Phase 1) — KHÔNG tạo permission key mới,
tái dùng `audit.view`/`audit.manage`:**

| Endpoint | Guard | Ghi chú |
|---|---|---|
| `GET /system/retention-settings` | `audit.view` | Cấu hình + lần chạy gần nhất/tiếp theo (số giây theo đồng hồ DB) |
| `PUT /system/retention-settings` | `audit.manage` | Đổi cấu hình **chấm công** chỉ `role === 'admin'` (service ném 403) |
| `POST /system/retention/run-now` | `audit.manage` | `dryRun=true` cho mọi người có quyền; chạy THẬT toàn bộ hoặc `target=attendance_logs` chỉ `admin` |
| `GET /system-cron/retention` | **không JWT** — `CRON_SECRET` qua header (`Authorization: Bearer` hoặc `x-cron-secret`), `timingSafeEqual`, KHÔNG nhận `?secret=` | Vercel Cron; tự thoát `NOT_DUE` nếu chưa đủ chu kỳ |

Spec khoá hợp đồng: `retention-cron.controller.spec.ts` (guard class + đúng key từng route + secret).

**Thay đổi hành vi 22/12/2026 (2d6f74e, không đổi key):** `DELETE /audit-logs/cleanup` (route 1-khoảng cũ) nay cũng GIỮ LẠI các
action trong `RETENTION_PROTECTED_AUDIT_ACTIONS` (trước đây xoá cả, đi vòng qua lớp bảo vệ) và trả `count` = số dòng xoá thật;
muốn xoá cả sự kiện bảo mật dùng `cleanup-ranges` với `includeSecurityEvents=true`. `DELETE /audit-logs/bulk` nhận 1–1000 id.
Cấu hình số ngày giữ nhật ký (`POST /audit-logs/settings`) phải là số nguyên 7–3650. Ô tìm tên khách escape `%`/`_`.

**Xoá nhiều khoảng ngày (PLAN_RETENTION Phase 2 / A2) — KHÔNG permission key mới, KHÔNG migration; mỗi route
dùng ĐÚNG key + rule của route 1-khoảng cũ (có spec khoá `audit-cleanup-ranges.spec.ts`):**

| Endpoint | Guard | Ghi chú |
|---|---|---|
| `POST /audit-logs/cleanup-ranges` | `audit.manage` (= `DELETE /audit-logs/cleanup` cũ) | Body `{ranges:[{from,to}] (1–20), includeSecurityEvents?}`; `?dryRun=true` chỉ đếm, không xoá/không ghi log. Mặc định KHÔNG xoá action trong `RETENTION_PROTECTED_AUDIT_ACTIONS` (`UNLOCK_LOGIN`) |
| `POST /periodic-tasks/audit-logs/cleanup-ranges` | `periodic_tasks.delete` + `assertCanManageAuditLogs` (admin hoặc scope `all`) (= `DELETE /periodic-tasks/audit-logs/cleanup` cũ) | Cùng body/`dryRun`, không có `includeSecurityEvents` |

Ngày là `YYYY-MM-DD` theo giờ VN; BE đổi sang cận UTC (lùi 7h, cùng quy ước `report-range.util.ts`) vì `created_at` do DB
tự sinh theo session UTC. `to` bị cắt về hôm qua (VN) để không xoá dấu vết của chính lần xoá. Mỗi lần xoá thật ghi
đúng 1 dòng `ADMIN_CLEANUP_AUDIT_LOGS_RANGES` / `ADMIN_CLEANUP_TASK_AUDIT_LOGS_RANGES` vào `audit_logs`. Cả 2 route khai
TRƯỚC route `:id` của controller.

### 2.8. Xác thực & Đăng ký tài khoản (`modules/auth`) — ✅ ĐÃ KHỚP

Employee/nhân viên mới có thể tự đăng ký (`POST /auth/register`, không cần token — luôn tạo
`role=EMPLOYEE`, `approvalStatus=PENDING` bất kể input, xem `UsersService.createPendingRegistration()`),
tài khoản ở trạng thái chờ duyệt cho tới khi được xử lý qua `PATCH /users/:id/approve`/`.../reject`.

**Rule ĐÚNG đã chốt — xác nhận code khớp 100% (đối chiếu trực tiếp `users.service.ts`,
2026-08-28):** `manager` **CŨNG được duyệt đăng ký mới**, nhưng **CHỈ khi phòng ban người đăng ký chọn
TRÙNG với phòng ban mà chính manager đó đang quản lý** (`department.manager_user_id = manager đang
duyệt`). `admin`/`assistant` vẫn duyệt được mọi phòng ban, không đổi.

- `PATCH /users/:id/approve`, `.../reject`, `GET /users/pending-approvals`: cả 3 đều
  `@Roles(ADMIN, ASSISTANT, MANAGER)` — đúng như yêu cầu.
- `approveUser()`/`rejectUser()`: khi `approverRole === MANAGER`, kiểm tra
  `user.departmentId` (phòng ban người đăng ký ĐÃ chọn lúc tự đăng ký) có nằm trong
  `getManagedDepartmentIds(approverId)` không — nếu không khớp, ném `ForbiddenException` ngay (chặn cứng
  trên 1 bản ghi cụ thể, khác `findPendingApprovals` chỉ ẩn khỏi danh sách). Nếu Manager đổi
  `departmentId` ngay lúc duyệt (`overrides.departmentId`), phòng ban MỚI đó cũng phải nằm trong phạm vi
  Manager quản lý — không cho "lách" chuyển sang phòng ban khác không phải của mình.
- `findPendingApprovals()`: Manager chỉ thấy user đăng ký vào đúng phòng ban mình quản lý; nếu chưa quản
  lý phòng ban nào thì trả `[]` ngay.
- Toàn bộ logic dùng chung `UsersAccessHelper.getManagedDepartmentIds()` — không viết lại điều kiện riêng
  (đúng nguyên tắc kỹ thuật #2/#4 ở mục 1).

**Spec test:** đã bổ sung 9 test case mới vào `users.service.spec.ts` (trước đó hoàn toàn chưa che phủ
nhánh Manager dù code đã đúng) — cover đủ: duyệt đúng phòng ban, sai phòng ban, override sang phòng ban
không quản lý, user chưa có `departmentId`, và cùng bộ case cho `rejectUser`/`findPendingApprovals`.

*(Mục này mô tả chi tiết rule "duyệt đăng ký" theo góc nhìn nghiệp vụ auth/registration; xem mục 2.2 để
có bức tranh đầy đủ toàn bộ module Users bao gồm cả các hành động quản trị khác.)*

**Bổ sung 22/12/2026 (2d6f74e):** route đã chuyển sang `@RequirePermission('users.manage')` (phạm vi phòng ban theo scope, không
còn so `approverRole === MANAGER`); duyệt và từ chối dùng `UPDATE ... WHERE approval_status='pending'` nguyên tử - 2 request
song song thì request thua nhận **409**, không ghi audit. `POST /auth/register` giới hạn 5 lần / 10 phút / IP; BE chỉ tin
header IP do FE chuyển tiếp khi kèm secret khớp biến `FIREWALL_BYPASS_SECRET` (xem §2.16). Trùng email do race -> 409.

### 2.9. Phòng ban (`modules/departments`) — ✅ ĐÃ KHỚP (blocker đã được giải quyết)

**Đối chiếu trực tiếp `departments.controller.ts`, `departments.service.ts`, 2 DTO (2026-08-28):**

| Endpoint | Guard hiện tại | Đúng theo rule mục 1 |
|---|---|---|
| `GET /departments/public` | Không cần đăng nhập (chỉ trả `id`, `name`) — dùng cho dropdown ở trang tự đăng ký | ✅ Đúng, cố ý mở công khai |
| `GET /departments` | Mọi role đã đăng nhập (không có `@Roles`) | ✅ Đúng — danh mục tham chiếu, không phải dữ liệu cần phân quyền xem |
| `GET /departments/:id` | Mọi role đã đăng nhập | ✅ Đúng, cùng lý do trên |
| `POST /departments` (tạo mới) | `@Roles(ADMIN, ASSISTANT)` | ✅ Đúng |
| `PATCH /departments/:id` (sửa, gồm gán Manager) | `@Roles(ADMIN, ASSISTANT)` | ✅ Đúng |
| Xoá phòng ban | *(Đính chính 22/12/2026: ĐÃ CÓ `DELETE /departments/:id`, `@RequirePermission('departments.delete')`, mặc định chỉ Admin. Từ 2d6f74e: chạy trong transaction, không cho dời nhân viên sang phòng ban đang vô hiệu hoá.)* | ✅ |

**🎉 Blocker trước đây ĐÃ ĐƯỢC GIẢI QUYẾT** — `UpdateDepartmentDto` giờ có field `managerUserId?: number
| null`, và `DepartmentsService.update()` validate chặt trước khi gán:

1. `managerUserId = null` → gỡ Manager, không cần validate thêm.
2. `managerUserId` là số → bắt buộc user đó phải **tồn tại**, có `role === MANAGER`, và đang
   `isActive === true` — nếu sai bất kỳ điều kiện nào, ném lỗi rõ ràng (`NotFoundException`/
   `BadRequestException`), không cho gán nhầm.
3. Field này được `destructure` riêng trước khi `merge()` phần còn lại của DTO — tránh TypeORM merge đè
   nhầm giá trị đã validate.

Nhờ đó, cột `department.manager_user_id` (nguồn chân lý duy nhất cho phạm vi Manager, dùng bởi
`CustomerAccessHelper`, `UsersAccessHelper`, `leave-requests.service.ts`, `zk-device.service.ts`) giờ **có
thể set qua API chính thức** (`PATCH /departments/:id`), không còn phải sửa tay qua DB nữa — rule "Manager
theo phòng ban" ở TẤT CẢ module khác giờ vận hành được đầy đủ trong thực tế.

**Spec test mới:** `departments.service.spec.ts` (11 test) — cover đủ: gỡ Manager, gán hợp lệ, user không
tồn tại, sai role, bị khoá tài khoản, và không đụng `managerUserId` nếu DTO không truyền field này.

**Đính chính 22/12/2026:** phạm vi Manager hiện đọc từ bảng `department_managers` (1 phòng ban nhiều quản lý,
`departments.service.ts`); cột `department.manager_user_id` nhắc ở trên đã DEPRECATED. FE trang `/phong-ban` đã có thao tác
gán quản lý (mục 4 xác minh 2026-10-16), nên đoạn "Còn thiếu" dưới đây đã lỗi thời.

~~**Còn thiếu (không phải bug, chỉ là chưa làm — thuộc phạm vi FE, chủ dự án nói tính sau):** Frontend hiện
chưa có UI chọn Manager cho phòng ban~~ (trang quản lý Department nói chung còn chưa có, chỉ dùng
`GET /departments/public` ở trang đăng ký) — Admin/Assistant hiện phải gọi thẳng API `PATCH
/departments/:id` (qua Swagger hoặc công cụ khác) để gán Manager cho tới khi có UI.

### 2.10. Phân quyền tuỳ chỉnh (`modules/roles`, `modules/permissions`) — ✅ ĐÃ KHỚP (module TỰ enforce chính nó)

> ⚠️ **Cần rà soát lại (22/12/2026, commit 2d6f74e):** luật "chống khoá trang Phân quyền" đổi cách đếm (chỉ dòng Toàn cục của role KHÁC,
> khoá `FOR UPDATE` trong transaction) và nay áp cả cho `DELETE /roles/:id`; danh sách permission có key trùng / key lạ trả 400
> (trước đây âm thầm bỏ qua hoặc 500); override cho phòng ban không tồn tại -> 404; tạo trùng mã/tên song song -> 409. Nếu FE
> từng gửi key đã bị migration gỡ thì giờ nhận 400 (`roles/roles.service.ts`, xem mục 1.7 "An toàn đã cài sẵn").

Xem mục 1.7 để hiểu đầy đủ kiến trúc. Đối chiếu nhanh trạng thái tuân thủ của chính module này:

| Hành động | File chịu trách nhiệm |
|---|---|
| Guard | `PermissionGuard` + `@RequirePermission()` — KHÔNG dùng `@Roles()` tĩnh *(câu cũ "module duy nhất trong 10 module" đã lỗi thời: từ 2026-09-04 mọi module đều vậy)* |
| FE — ẩn/hiện mục nav "Phân quyền" | `nav-config.tsx` (`permission: 'roles.view'`) + `getVisibleNavItems()` trong `layout.tsx`/`page.tsx` (trang chủ) |
| FE — chặn vào thẳng URL | `phan-quyen/page.tsx` — `useEffect` redirect + `message.warning` nếu thiếu `roles.view`, cùng pattern `audit-logs/page.tsx` nhưng dùng permission động thay vì role tĩnh |
| FE — ẩn nút Tạo/Sửa/Xoá/Lưu ma trận | `canManage = can('roles.manage')` — thiếu thì Drawer chuyển read-only (`Segmented`/`Checkbox` disabled), có `Alert` báo rõ "Chỉ xem" |
| Xoá | Không áp rule "chỉ Admin" tuyệt đối như mục 1 — thay vào đó chặn theo nghiệp vụ riêng: không xoá được role hệ thống, không xoá được role DUY NHẤT giữ `roles.manage`; role đang có user gán VẪN xoá được, user tự chuyển về `employee` (đính chính 22/12/2026, xem `roles.service.ts` `deleteRole()`). Đây là **ngoại lệ có chủ đích** (mục 1.6) vì bản chất "xoá 1 Role" khác hẳn "xoá 1 bản ghi dữ liệu nghiệp vụ" |
| Spec test | `roles.service.spec.ts`, `permissions.service.spec.ts` |

### 2.11. Công việc định kỳ (`modules/periodic-tasks`) — ✅ ĐÃ KHỚP (Phase 1-3/7, xem `PLAN_PERIODIC_TASKS_MODULE.md`)

Module mới (bắt đầu 2026-09-14), theo đúng `PLAN_PERIODIC_TASKS_MODULE.md` — dùng chung Dynamic RBAC
(mục 1.7) với permission key riêng resource `periodic_tasks`, KHÔNG có ngoại lệ hardcode nào ngoài Root
Admin (đồng bộ mục 1).

| Permission | supports_scope | Seed mặc định (admin/assistant/manager/employee) | Ghi chú |
|---|---|---|---|
| `periodic_tasks.view/create/edit` | true (own/department/all) | all/all/department/own | Mirror đúng khuôn `customers.view/create/edit` |
| `periodic_tasks.delete` | true (own/department/all) | all/_(không seed)_/_(không seed)_/_(không seed)_ | Xoá mềm THEO SCOPE (đổi 2026-09-24): own = Task mình tạo/phụ trách chính; bulk-xoá/dọn dẹp log lịch sử chỉ Admin hoặc scope `all` |
| `periodic_tasks.trash_manage` | false (nhị phân) | bật/tắt/tắt/tắt | Thùng rác Task: xem Task đã xoá mềm + KHÔI PHỤC + xoá VĨNH VIỄN + dọn sạch (mặc định chỉ Admin, migration `1784300000000`) |
| `periodic_tasks.link_customer` | false (nhị phân) | bật/bật/tắt/tắt | Bật/tắt tính năng gắn Khách hàng vào Task — xem mục 2.4 của PLAN |
| `periodic_tasks.approve` / `periodic_tasks.edit_locked` | true / false | approve: Admin/Assistant/Manager; edit_locked: chỉ Admin | *(bổ sung 22/12/2026)* Bật/tắt khoá Task / sửa Task đang khoá (migration `1782600000000`) |
| `periodic_tasks.audit_view`, `periodic_tasks.performance_view`, `periodic_tasks.feedback_history_view` | xem bảng bổ sung §1.7 | xem bảng bổ sung §1.7 | *(bổ sung 22/12/2026)* Trang Lịch sử Công việc / Hiệu suất / lịch sử sửa feedback |
| `periodic_task_statuses.*`, `periodic_task_supervisors.manage` | false | xem §1.7 | *(bổ sung 22/12/2026)* Danh mục trạng thái Task / Người giám sát |

**Phase 1 (nền tảng CRUD)** — `PeriodicTaskAccessHelper.applyViewFilter()` mirror 1-1
`CustomerAccessHelper` (dùng bảng `department_managers`, KHÔNG dùng cột đơn đã deprecated). Mọi
`update()`/`remove()` đều gọi `findOne()` trước ("1 cổng gác").

**Phase 2 (liên kết DAG cha-con + rollup %)** — dùng chung `periodic_tasks.edit`, không cần permission
mới. `PeriodicTaskLinksService` tự validate rank kỳ hạn + chống chu trình (BFS ngược từ parent) trước khi
lưu cạnh — không đụng gì tới RBAC ngoài gọi lại `findOne()` làm cổng gác cho cả 2 đầu cạnh (child + parent).

**Phase 3 (gắn Customer vào Task) — điểm khác biệt quan trọng nhất so với các module khác:** đây là module
ĐẦU TIÊN trong repo cố tình dùng **2 lớp permission độc lập cho cùng 1 endpoint**
(`POST/DELETE .../customers`), vì `@RequirePermission()` chỉ nhận đúng 1 key/route (xem JSDoc decorator):
- Lớp 1: `periodic_tasks.edit` — gate ở Controller/`PermissionGuard` như mọi endpoint sửa Task khác.
- Lớp 2: `periodic_tasks.link_customer` — permission nhị phân, `PeriodicTaskCustomersService` tự inject
  `PermissionsService` và gọi `hasPermission()` trực tiếp (KHÔNG qua Guard) để check thêm lớp này, thiếu
  thì 403 dù đã qua lớp 1.
- Danh sách Customer hợp lệ để chọn/xem lại **KHÔNG tự viết bộ lọc riêng** — tự tra scope thật của
  `customers.view` (permission của MODULE KHÁC, độc lập hoàn toàn với scope `periodic_tasks.*`) rồi chạy
  qua đúng `CustomerAccessHelper.applyViewFilter()` — đúng nguyên tắc "1 nguồn áp filter duy nhất" (mục 1
  quy tắc kỹ thuật) dù đây là 2 module khác nhau.
- Response `GET /periodic-tasks/:id` — field `linkedCustomers` bị **xoá hẳn khỏi object** (không trả mảng
  rỗng `[]`) nếu người xem không có `customers.view` — tránh lộ "trường này tồn tại" (yêu cầu tường minh
  của chủ dự án, xem PLAN mục 2.4 bước 4). Có quyền thì mảng trả về được lọc lại theo ĐÚNG phạm vi
  `customers.view` của người đang xem (không phải phạm vi của người đã gắn Customer vào Task).
- Root Admin bypass đúng chuẩn hiện tại (`role === 'admin' && isRootAdmin === true`), tự implement lại ở
  `PeriodicTaskCustomersService` vì lớp check thứ 2 này KHÔNG đi qua `PermissionGuard`.

**Spec test:** `periodic-tasks.service.spec.ts`, `periodic-task-links.service.spec.ts`,
`periodic-task-customers.service.spec.ts` (10 test — 403 thiếu `link_customer`, 403 thiếu `customers.view`,
400 customer ngoài scope, ẩn field đúng cách khi thiếu quyền, idempotent add, Root Admin bypass),
`periodic-task-access.helper.spec.ts`. Verify (2026-09-15): `tsc --noEmit` sạch, `nest build` sạch,
**33/33 suite / 613/613 test pass** (toàn bộ, không regression).

~~**Còn lại (Phase 4-7, chưa code):** phụ trách chính/phụ (`periodic_task_secondary_assignees`),
approve/lock (`periodic_tasks.approve`/`edit_locked`), checklist con kiểu Trello, audit log riêng — xem
`PLAN_PERIODIC_TASKS_MODULE.md` mục 6.~~ *(Đính chính 22/12/2026: các phần này ĐÃ có code - bảng
`periodic_task_secondary_assignees`, `periodic_task_checklist_items`, `periodic_task_audit_logs`, route khoá/mở khoá
`@RequirePermission('periodic_tasks.approve')` ở `periodic-tasks.controller.ts`, xem các dòng bổ sung ở bảng trên. Trạng thái
từng phase xem `PLAN_PERIODIC_TASKS_MODULE.md`.)* Từ 2d6f74e (không đổi key): lưu cả Task không còn ghi đè thay đổi của người
khác (C-TASK-1); endpoint cron nhắc việc định kỳ vẫn CHƯA có throttle (ghi chú nhóm C).

---

### 2.12. Thông báo (`modules/notifications`) — ✅ ĐÃ KHỚP (Phase 1 hộp thư cá nhân + Phase 2 Task + M1 Thông báo thủ công BE + M2 FE)

Module có 2 controller tách biệt hoàn toàn về mô hình quyền — KHÔNG dùng chung 1 bộ rule:

- **`NotificationsController` (`/notifications/*`, hộp thư cá nhân)** — CỐ Ý chỉ `JwtAuthGuard`, không
  `@RequirePermission` nào (mọi user đăng nhập đều có hộp thư của CHÍNH MÌNH). Chốt chặn thay thế:
  `recipientId` luôn lấy từ JWT (`@GetUser('id')`), không nhận từ param/body/query — đọc/sửa/xoá thông báo
  của người khác → 404. Xem mục lịch sử 2026-09-21 (Phase 1).
- **`NotificationBroadcastsController` (`/notification-broadcasts/*`, Thông báo THỦ CÔNG, thêm M1)** — dùng
  Dynamic RBAC đầy đủ (mục 1.7), `@RequirePermission()` riêng cho từng hành động CRUD (bảng bên dưới).
- **`PushController` (`/me/push/*`, Thông báo đẩy - PLAN_PUSH_NOTIFICATIONS, 2026-12)** — như hộp thư: CỐ Ý chỉ
  `JwtAuthGuard`, KHÔNG permission mới. `userId` luôn từ JWT; thiết bị / cài đặt của người khác → 404. Quyền chỉ
  dùng để LỌC: `/me/push/config` chỉ trả Module người đó có quyền xem (`periodic_tasks.view`, `customers.view`,
  `fanpages.view`; "Thông báo từ quản lý" ai cũng có) và lúc gửi kiểm tra lại quyền (vừa bị thu hồi → không đẩy nữa).
  Root Admin = mọi Module. **`PushCronController` (`GET /push-cron/catch-up`)** — không JWT, chỉ `CRON_SECRET`
  (so sánh `timingSafeEqual`), như các endpoint cron khác.


| Permission | supports_scope | Seed mặc định (admin/manager) | Ý nghĩa scope |
|---|---|---|---|
| `notification_broadcasts.view` | true | all / own | `own` = chỉ lần DO CHÍNH MÌNH gửi (KHÔNG có `department` cho module này) |
| `notification_broadcasts.create` | true | all / department | ⚠️ Khác mọi module khác: scope ở đây là phạm vi **NGƯỜI NHẬN** được phép chọn, không phải phạm vi dữ liệu xem/sửa — `department` = chỉ chọn được người nhận thuộc phòng ban mình quản lý, không có tuỳ chọn "Toàn bộ nhân viên" |
| `notification_broadcasts.edit` | true | all / own | Sửa `title`/`body` 1 lần đã gửi — mirror `view` |
| `notification_broadcasts.delete` | true, chỉ seed Admin | all / _(không seed)_ | Xoá HẲN khỏi mọi hộp thư người nhận — chỉ Admin, đúng quy ước "chỉ Admin xoá cứng" của các module khác |

**Cố ý lệch nguyên tắc chung "Assistant = Admin trừ Xoá" (mục 1):** module này KHÔNG seed mặc định cho
Assistant/Employee ở bất kỳ permission nào (kể cả `view`/`edit`) — vì `create` ở đây cho phép chọn người
nhận hàng loạt (tối đa "Toàn bộ nhân viên"), cấp mặc định rộng cho Assistant tương đương rủi ro spam toàn
công ty, khác hẳn bản chất "xem được toàn bộ khách hàng" ở các module khác. Admin vẫn có thể tự bật qua
trang "Phân quyền" nếu thực sự muốn — xem JSDoc đầu file migration
`1783500000000-SeedNotificationBroadcastPermissions.ts`.

**Hành vi Sửa/Xoá (theo đúng yêu cầu chủ dự án — khác PLAN v2 gốc):**
- **Sửa** (`PATCH /notification-broadcasts/:id`) — set `notification_broadcasts.updated_at`, đồng bộ lại
  `title` vào từng dòng `notifications` (denormalized, `body` luôn đọc qua bảng gốc nên không cần đụng).
  Người nhận thấy nhãn "Đã chỉnh sửa" dựa vào `updatedAt != null`.
- **Xoá** (`DELETE /notification-broadcasts/:id`) — xoá CỨNG toàn bộ dòng `notifications` fan-out liên
  quan (mất khỏi MỌI hộp thư người nhận ngay lập tức), còn dòng `notification_broadcasts` gốc chỉ
  soft-delete (`deletedAt`) để giữ audit ai đã gửi gì. `findAccessible()` dùng làm "1 cổng gác" chung cho cả
  `update`/`remove`/`getOne`/`listRecipients` — ngoài scope hoặc đã xoá → 404 (không lộ tồn tại).
- Root Admin bypass đúng chuẩn hiện tại (`role === 'admin' && isRootAdmin === true`) — hoạt động tự nhiên
  qua `PermissionGuard`/`GetPermissionScope`, module KHÔNG tự implement lại check nào khác (không có logic
  hardcode `role === 'admin'` trong service/resolver).

**Spec test:** `notifications.controller.spec.ts` (đã có, hộp thư cá nhân), `notifications.service.spec.ts`,
`broadcast-audience.resolver.spec.ts`, `notification-broadcasts.service.spec.ts`,
`notification-broadcasts.controller.spec.ts` (mới — khoá hợp đồng: đúng `@RequirePermission()` cho từng
route, `JwtAuthGuard`+`PermissionGuard` ở mức class, không endpoint "lạ" nào ngoài 7 route đã khai). Verify
LẠI (2026-09-22, sau khi sửa route FE + audit-meta bên dưới): `tsc --noEmit` sạch, `nest build` sạch,
**46/46 suite / 862/862 test pass** — con số này KHÔNG đổi so với M1 (thay đổi Phase 2/M2 chỉ là service
Task + FE, không đụng backend Thông báo), tức Phase 2 (móc Task) chính thức đã verify sạch, không regression.
Mutation check: đổi key `notification_broadcasts.delete` → `.edit` ở 1 route ⇒ spec tương ứng đỏ ngay, đã
revert.

**FE (M2 — đã sửa lại route bị lẫn, 2026-09-22):** `/thong-bao/gui` (gate `notification_broadcasts.create`,
mở `SendBroadcastModal`) và `/thong-bao/da-gui` (gate `notification_broadcasts.view`, bảng lịch sử + Drawer
chi tiết + Sửa/Xoá inline theo đúng `canEdit`/`canDelete`). ⚠️ **Bug đã sửa:** ở lượt code trước, toàn bộ nội
dung trang "đã gửi" (bảng lịch sử) bị ghi nhầm vào file `thong-bao/gui/page.tsx` thay vì
`thong-bao/da-gui/page.tsx` (route `/thong-bao/da-gui` do đó 404 — không có `page.tsx`), khiến nav "Gửi
thông báo" mở nhầm sang trang "Thông báo đã gửi". Đã `git mv` đúng file về `da-gui/`, viết lại
`gui/page.tsx` thành trang gate đơn giản mở `SendBroadcastModal` (đúng thiết kế ban đầu), `onSent` điều
hướng sang `/thong-bao/da-gui`. `next build` xác nhận cả 2 route đều lên đúng (`○ /thong-bao/gui`,
`○ /thong-bao/da-gui`). Nav 2 mục mới trong `nav-config.tsx` dùng field `permission` động (không hardcode
role) — tự ẩn/hiện đúng khi Admin đổi ma trận quyền, khớp nguyên tắc "API và UI đồng bộ" của dự án.
`SendBroadcastModal` tự ẩn tuỳ chọn "Toàn bộ nhân viên" khi `scope('notification_broadcasts.create') !==
'all'` (BE vẫn kiểm lại ở `BroadcastAudienceResolver` — FE chỉ là UX).

**Audit label (mới thêm, 2026-09-22):** 3 action `SEND_/UPDATE_/DELETE_NOTIFICATION_BROADCAST` +
entityType `notification_broadcast` chưa có nhãn hiển thị ở `frontend/src/lib/api/audit-meta.ts` (test
"lưới an toàn" `audit-meta.test.ts` bắt được — trước đó sẽ lộ tên kỹ thuật ra trang "Nhật ký hệ thống"). Đã
thêm nhóm `notification` + 3 nhãn action + 1 nhãn entityType. `npx vitest run` (frontend): **10/10 file,
78/78 test pass**.

**⚠️ Cấu hình bắt buộc để dùng được tính năng (lỗi 400 "Tính năng thông báo đang tắt"):** endpoint
`POST /notification-broadcasts` (và toàn bộ `emit()` tự động) phụ thuộc biến môi trường
`NOTIFICATIONS_ENABLED=true` (chuỗi, không phải boolean) — mặc định TẮT nếu không set. File
`backend/.env.development.example` trước đây KHÔNG có dòng này (thêm module sau khi ví dụ env đã tồn tại)
→ máy nào copy `.env.development` từ trước sẽ thiếu, gây đúng lỗi 400 trong ảnh chụp màn hình chủ dự án gửi.
Đã bổ sung dòng này (kèm comment) vào `.env.development.example`. **Chủ dự án cần tự thêm dòng
`NOTIFICATIONS_ENABLED=true` vào `backend/.env.development` thật (file này không nằm trong repo) rồi
restart backend** — Agent không có quyền/không nên tự sửa file `.env*` thật (SKILL_FILE_MANAGEMENT.md
§3.1). Xác nhận thêm: RBAC/permission KHÔNG phải nguyên nhân — lỗi 400 xảy ra sau khi `PermissionGuard` đã
cho qua (nếu thiếu quyền sẽ là 403), đúng với message "Tính năng thông báo đang tắt" khớp 100%
`BadRequestException` ở `notification-broadcasts.service.ts` dòng `isEnabled()`.

**Bổ sung 22/12/2026 (2d6f74e, không đổi key):** gửi lại thông báo thủ công Y HỆT (cùng người gửi, nội dung, người nhận)
trong 60 giây trả lại lần gửi trước thay vì tạo bản mới (`BROADCAST_DUPLICATE_WINDOW_SECONDS`); `POST /notification-broadcasts`
vẫn giới hạn 10 lần / giờ.

**Còn lại:** không còn phần nào của module `notifications` theo PLAN v2 đang "chưa code" — chỉ còn các
mục tuỳ chọn Phase 5/6/M3 (deep-link highlight tự động, `notification_preferences` UI, cron dọn dẹp, "Nhắc
người chưa đọc") — xem `PLAN_NOTIFICATION_SYSTEM.md` mục 10.

---

### 2.13. UTM (`modules/utms`) — ✅ BE xong (CRUD/quản lý chính-phụ + tích hợp Customers); FE ở các phần sau

- Bảng `utms` + `utm_secondary_managers` (migration `1785000000000`), backfill từ `customers.campaign` (`1785100000000`), seed permission `1785200000000-SeedUtmPermissions`.
- **Scope KHÁC Nhóm liên kết**: không có key `manage` nhị phân; "quyền rộng" = scope `all` của `utms.edit`/`assign`/`delete` (Root Admin luôn `all`, bypass cứng ở `UtmsService.scopeOf()`). Quan hệ người gọi ↔ UTM tính ở hàm thuần `UtmAccessHelper.relation()` (all / department / primary / secondary / null).
- UTM chưa có Quản lý chính (backfill) chỉ scope `all` thao tác được. `department` xét phòng ban của Quản lý CHÍNH ∈ `department_managers` của người gọi, cộng UTM mình là chính/phụ.
- **`GET /utms`, `/utms/managed-by-me`, `/utms/:id`, `/utms/:id/managers` CỐ Ý không `@RequirePermission`**: Employee không có `utms.view`/`create` vẫn chọn UTM ở form KH và thấy tag mà không 403 (UTM `restricted` tự lọc ở service). FE phải tự ẩn trang/nút theo `can()` + `capabilities` trả về, không được gọi `GET /utms/scoped` khi thiếu `utms.view`.
- Override phòng ban **Marketing** (tên chứa "marketing", không phân biệt hoa/thường) cho employee: `view/edit/assign=own`, `create`, `my_managed`; KHÔNG `delete`.
- **Tích hợp Customers (BE)**: `POST /customers`/`PATCH /customers/:id` nhận `utmId` (chuẩn) hoặc `campaign` (tương thích, deprecated) → `UtmsService.resolveForCustomer()`; `campaign` luôn = tên UTM (snapshot). Chỉ validate khi UTM **thay đổi** (UTM đã khoá / restricted vẫn giữ được trên KH cũ); UTM khoá → 400, restricted không được dùng → 403, UTM chưa có + không có `utms.create` → 400. Quyền chọn UTM ở form KH **không** đòi `utms.view` (UTM `shared` ai cũng chọn). Lọc danh sách: `GET /customers?utmId=`. Import Excel: cột "Chiến dịch" resolve theo tên (cache theo tên), thiếu quyền tạo → lỗi dòng, kết quả trả `createdUtms`.
- Đổi tên UTM cascade `customers.campaign` theo lô 5.000 trong cùng transaction, giữ `updated_at` của khách. Quản lý UTM KHÔNG mở rộng quyền xem khách hàng.
- ~~Chưa làm: `customer-counts`, `:id/customers` (áp scope `customers.view`), Gộp UTM, tích hợp `CustomersService`/Import, FE.~~
  *(Đính chính 22/12/2026: ĐÃ có trong code - `GET /utms/customer-counts`, `GET /utms/:id/customers`, `POST /utms/:id/merge`,
  `stats`, `duplicates`, `bulk/status`, `bulk/delete` ở `utms.controller.ts`, trang FE `/quan-ly-utm`; tích hợp Customers/Import
  đã mô tả ở gạch đầu dòng trên. Kiểm lại quyền từng route bằng `grep -n RequirePermission backend/src/modules/utms/*.controller.ts`.)*

### 2.14. Hướng dẫn sử dụng (`modules/guides`) — ✅ BE + FE xong (PLAN_HARDENING P7)

- Bảng `guides` (xoá mềm `deleted_at`, `content` MEDIUMTEXT Markdown) + `guide_roles` (guide ↔ `roles.id`, **không có dòng = mọi role đăng nhập đều thấy**) + seed `guides.manage` (migration `1785500000000-CreateGuidesSystem`).
- Xem: `GET /guides` (mục lục, không kèm nội dung) và `GET /guides/:slug` — chỉ guide **đã xuất bản** + đúng role người gọi; sai/nháp/không tồn tại đều **404** (không lộ sự tồn tại). Người có `guides.manage` xem được mọi guide đã xuất bản (để xem trước); bản nháp chỉ lấy qua `manage/*`. Logic thuần ở `GuideAccessHelper.canView()`.
- Quản trị (`@RequirePermission('guides.manage')`): `GET /guides/manage/all`, `GET /guides/manage/:id` (kể cả nháp, cho trình soạn), `POST`, `PATCH /:id`, `DELETE /:id`. Route tĩnh `manage/*` khai TRƯỚC `:slug`; slug `manage` bị chặn.
- `PATCH`: không gửi `roleIds` = giữ nguyên; `roleIds: []` = bỏ giới hạn role. Slug tự sinh từ tiêu đề (bỏ dấu), trùng thì thêm `-2`, `-3`; slug nhập tay trùng → 409 (UNIQUE tính cả bản đã xoá mềm).
- Xoá = xoá mềm + đổi slug thành `deleted-<id>-<slug>` để dùng lại slug. Audit `CREATE/UPDATE/DELETE_GUIDE`: create/update chỉ lưu độ dài nội dung; **delete lưu nguyên văn** (gồm nội dung + role) trước khi xoá.
- **Phạm vi xem theo 3 chiều (mở rộng P7, migration `1785600000000-AddGuidePositionsDepartments`):** ngoài `guide_roles` còn có `guide_positions` (guide ↔ `positions.id`) và `guide_departments` (guide ↔ `departments.id`). Với MỖI chiều đã gán, người xem phải thuộc chiều đó (**AND** giữa role / vị trí / phòng ban); chiều để trống = không giới hạn; cả 3 trống = mọi người đăng nhập đều xem được. Vị trí/phòng ban của người xem lấy LIVE từ `request.user` (JwtStrategy), người không có vị trí/phòng ban sẽ KHÔNG thấy guide đã giới hạn theo chiều đó. Người có `guides.manage` vẫn xem mọi guide đã xuất bản. Sai phạm vi vẫn trả **404**. Quản trị thêm `GET /guides/manage/roles|positions|departments` (khai TRƯỚC `manage/:id`, trả `id`, tên, **màu**) để trình soạn chọn và hiện tag màu. `PATCH`: không gửi `positionIds`/`departmentIds` = giữ nguyên; `[]` = bỏ giới hạn chiều đó.
- **Chiều thứ 4 - yêu cầu permission (D2 + P0a, migration `1785700000000-AddGuideRequiredPermission` rồi `1785800000000-CreateGuidePermissions`):** nguồn thật là bảng `guide_permissions (guide_id, permission_key)` (không FK sang `permissions.key`), cùng mẫu `guide_roles/positions/departments`. Không có dòng = không yêu cầu (guide cũ giữ nguyên). Có dòng = người xem phải ĐANG CÓ **TẤT CẢ** permission đó (AND) theo ma trận quyền động (đã tính override phòng ban + vị trí qua `PermissionsService.hasPermission`, mỗi key hỏi 1 lần), **AND** với role/vị trí/phòng ban. Root Admin có hết; người có `guides.manage` vẫn xem mọi guide đã xuất bản (xem trước). Có key chưa từng tồn tại / không ai có → cả guide ẩn với người không có `guides.manage`. Ghi (`POST`/`PATCH`) nhận `requiredPermissions: string[]`, mỗi key phải có trong bảng `permissions` (sai → 400, tối đa 30); `PATCH`: không gửi = giữ nguyên, `[]` = bỏ yêu cầu. Cột cũ `guides.required_permission` đã được sao chép sang bảng mới và **không còn được đọc/ghi** (giữ lại, chưa drop). Thêm `GET /guides/manage/permissions` (`guides.manage`, khai TRƯỚC `manage/:id`) cho ô chọn ở trình soạn - không cần `roles.view`. FE: ô "Cần quyền để xem" là Select nhiều, gom nhóm theo resource như drawer Phân quyền (nhãn dùng chung `lib/permissions/resource-labels.ts`). Audit create/update/delete ghi `requiredPermissions`.
- **LOẠI TRỪ Role / Vị trí / Phòng ban (PLAN_GUIDES_CONTENT P6, migration `1786000000000-AddGuideExclusions`):** thêm cột `is_excluded TINYINT(1) NOT NULL DEFAULT 0` vào `guide_roles` / `guide_positions` / `guide_departments` (khoá chính `guide_id + <x>_id` giữ nguyên nên 1 mục chỉ ở 1 trạng thái). `0` = "được xem" (dữ liệu cũ giữ nguyên nghĩa), `1` = loại trừ. `GuideAccessHelper.canView`: sau `isPublished` + bypass `guides.manage`, nếu người xem thuộc BẤT KỲ danh sách loại trừ nào (role/vị trí/phòng ban) → **không xem được, loại trừ THẮNG "được xem"**; người xem không có giá trị ở chiều đó (vd chưa có vị trí) không bị loại trừ theo chiều đó. Vẫn trả **404**. Người có `guides.manage` vẫn xem được (xem trước) — trình soạn/trang chi tiết hiện tag đỏ "Loại trừ: <tên>". Ghi (`POST`/`PATCH`) nhận `excludedRoleIds/excludedPositionIds/excludedDepartmentIds`; cùng 1 mục vừa được xem vừa loại trừ (cùng chiều) → **400**; `PATCH` kiểm tra trùng trên danh sách CUỐI CÙNG (phía không gửi lấy từ DB), không gửi = giữ nguyên, `[]` = bỏ loại trừ, đổi 1 phía KHÔNG xoá phía kia. Response quản trị thêm `excluded*Ids` + `excluded*` (kèm màu). Audit create/update/delete ghi cả loại trừ. `guides:sync`: frontmatter `excludeRoles/excludePositions/excludeDepartments` (đưa vào hash CHỈ khi có dữ liệu → bài cũ giữ nguyên hash, không bị coi là sửa tay). Entity đọc qua `find()` (có `BooleanTransformer`); không đọc cột này bằng QueryBuilder.
- Root Admin bypass: `GuidesService.canManage()` (cùng `PermissionGuard`).

### 2.15. Reset + Sức khoẻ hệ thống (`modules/system`) — ✅ HARDCODE Root Admin (không qua `role_permissions`)

- `POST /system/reset` gắn `JwtAuthGuard` + `RootAdminGuard` (role `admin` VÀ `isRootAdmin === true`), KHÔNG dùng `@RequirePermission` →
  không có key trong bảng `permissions`, không cấp được qua trang Phân quyền. Admin thường (`isRootAdmin=false`) bị 403.
- FE: `SystemResetButton` ở Trang chủ tự ẩn nếu không phải Root Admin (`canSeeSystemReset`) — chỉ là lớp ẩn nút, chặn thật ở BE.
- Cooldown 30 giây giữa 2 lần Reset (đọc từ `settings.updated_at`); mỗi lần Reset ghi audit `SYSTEM_RESET`.
- **Sức khoẻ hệ thống (P8):** `GET /system/health` cùng `@Controller('system')` nên cùng `JwtAuthGuard` + `RootAdminGuard`, KHÔNG `@RequirePermission` →
  chỉ Root Admin. FE trang `/system-health` khai `rootAdminOnly` ở `nav-config.tsx` (chỉ ẩn menu; chặn thật ở BE). Mỗi phần số liệu chạy độc lập,
  lỗi 1 phần chỉ trả `{ error: true }`.

### 2.16. Bảo mật: IP & phiên đăng nhập (`common/security`, `modules/users`) — ✅ (đối chiếu code 2026-10-16)

- `SecurityController` (`/security/*`) gắn `JwtAuthGuard` + `PermissionGuard`; các route `ip-blocks`, `ip-whitelist`, `ip-blacklist`, `ip-geo/:ip`, `ip-access`
  đều `@RequirePermission('users.manage')`. `GET /security/ip-access` còn gọi `assertGlobalScope()` (không cho scope hẹp).
- Phiên đăng nhập: `GET/DELETE /users/:id/sessions` và `DELETE /users/:id/sessions/:sid` dùng permission riêng `users.sessions` (migration
  `1786335000000-AddUsersSessionsPermission`, seed mặc định chỉ role `admin`; scope all/department). Field `sessionCount` ở danh sách chỉ trả cho người có `users.sessions`.
- Swagger `/api/docs`: Basic auth, chỉ `role = admin` (xem `backend/README.md`) — không đi qua ma trận permission.
- FE: trang `/security-activity` (ẩn/hiện chỉ để gọn mắt, BE mới là nơi chặn).
- **Rate limit & IP (2d6f74e, không đổi key):** `POST /auth/login` 30 lần/phút/IP, `POST /auth/refresh` 60 lần/phút/IP
  (`common/guards/throttler-direct-ip.guard.ts`, chỉ dùng `req.ip`, vượt -> `429 code=RATE_LIMITED` + `retryAfterSeconds`);
  `/api/keep-alive` 20 lần/phút/IP; `/reports/*` theo từng user (60/phút báo cáo tổng hợp, 120/phút danh sách & chi tiết khách).
  Khoá tài khoản sau 5 lần sai nay giữ chỗ lượt thử nguyên tử (`UsersService.reserveLoginAttempt()`, không bắn song song vượt
  ngưỡng được). BE chỉ tin header `x-az-client-ip` khi kèm `x-az-internal-secret` khớp biến `FIREWALL_BYPASS_SECRET` (phải đặt
  ở project backend, cùng giá trị frontend). Throttler đếm trong bộ nhớ từng instance - chặn bot/DDoS thật cần luật ở Vercel Firewall.

### 2.17. Hoàn tác thao tác hàng loạt (`modules/bulk-operations`) — ✅

- `POST /bulk-operations/:id/undo` có `JwtAuthGuard` + `PermissionGuard` nhưng **CỐ Ý không `@RequirePermission`**: người thực hiện đã qua permission của thao tác gốc;
  service tự kiểm tra — chỉ **người thực hiện hoặc Admin**, trong **5 phút**. Mã lỗi: 403 (không phải người thực hiện/Admin), 404, 409 (đã hoàn tác), 410 (quá hạn). Trả `{ restored, skipped }`.
- Handler đăng ký hiện có: `CUSTOMER_STATUS`, `CUSTOMER_ASSIGN` (dùng ở `/customers`, `/chia-data`, tab phân công). Retention dọn bản ghi quá hạn.

### 2.18. Retention (`modules/retention`) — ✅

- `GET /system/retention-settings`: `audit.view`. `PUT /system/retention-settings` và `POST /system/retention/run-now`: `audit.manage`.
- Cron `GET /system-cron/retention`: KHÔNG qua JWT/permission; bắt buộc `CRON_SECRET` (header `x-cron-secret` hoặc `Authorization: Bearer`), sai secret → 401.
  Chỉ chạy khi đến hạn theo chu kỳ cài (`retention_cron_interval_days`, mặc định 30, giới hạn 7–90 ngày).

### 2.19. Các module phụ khác (đối chiếu controller 2026-10-16)

| Module | Quy tắc hiện tại |
|---|---|
| `storage` | `storage.view`: xem dung lượng + thư viện media. `storage.manage`: refresh/đổi giới hạn dung lượng, presign upload, xoá / xoá hàng loạt media |
| `ui-visibility` | `GET /ui-visibility/my-hidden` chỉ cần đăng nhập. `GET/PUT/DELETE /roles/:id/ui-visibility-rules`: `roles.manage` |
| `sidebar-badges` | `GET /sidebar/poll`, `/sidebar/badges` chỉ `JwtAuthGuard`, KHÔNG `@RequirePermission` — quyền được kiểm TỪNG badge trong service |
| `customer-statuses` | GET (danh sách/chi tiết) chỉ cần đăng nhập — cố ý, xem comment ở controller. POST/PATCH: `customer_statuses.manage`; DELETE: `customer_statuses.delete` |
| `assignment-groups` | GET (danh sách/chi tiết/`:key/users`) chỉ cần đăng nhập — cố ý, xem comment ở controller. POST `assignment_groups.create`, PATCH `.update`, DELETE `.delete` |

### 2.20. Fanpage (`modules/fanpages`) — ✅ BE + FE xong (2026-11-10)

> ⚠️ **Cần rà soát lại (22/12/2026, commit 2d6f74e):** (1) `DELETE /fanpages/:id` qua API nay trả **409** nếu Page CHƯA lưu trữ
> (trước chỉ FE ẩn nút); xoá Page đang là Page chính của UTM dùng chung tự chuyển Page chính sang Page khác (F-1)
> (`fanpages.service.ts`). (2) Các dòng GĐ6 bên dưới về `POST /fanpages/:id/posts/bulk` (`fanpage_posts.manage`) và
> `/fanpage-post-types` (`fanpage_post_types.manage`) đã LỖI THỜI từ trước 2d6f74e: route + key đã bị gỡ ở migration
> `1786521000000` / `1786522000000` (bài đăng và số liệu nay chỉ do bot quét ghi). Thêm key `fanpage_teams.manage` (Team Fanpage).

- Bảng `fanpage_platforms`, `fanpages`, `fanpage_posts`, `fanpage_notes` (migration `1786370000000-CreateFanpages`), seed permission `1786371000000-SeedFanpagePermissions`.
- **MỌI route đều có `@RequirePermission`** (khác `link-groups`/`utms`): Page là dữ liệu theo người phụ trách, không phải danh mục công khai. Dữ liệu lọc ở service theo scope; quan hệ người gọi ↔ Page tính ở hàm thuần `FanpageAccessHelper.allows()`. Root Admin luôn `all` (bypass cứng ở `FanpageAccessService.scopeOf()`).
- `GET /fanpages` trả kèm `flags` theo từng Page (`canEdit`, `canDelete`, `canManagePosts`...) — FE ẩn nút theo đây, không đoán theo role. Bài đăng/ghi chú PHẢI thuộc đúng `fanpageId` trên URL (chặn sửa/xoá chéo Page).
- **Nhiều người phụ trách** (2026-11-10, migration `1786380000000-CreateFanpageOwners`): bảng nối `fanpage_owners` là nguồn sự thật; `fanpages.owner_id` = người phụ trách CHÍNH (phần tử đầu, giữ tương thích ngược). Scope `own` = mình là 1 trong các người phụ trách; `department` = BẤT KỲ người phụ trách nào thuộc phòng ban mình quản lý. Đổi danh sách cần scope rộng của `fanpages.edit`; thêm người phải trong phạm vi giao, và scope `department` không được gỡ người ngoài phòng ban mình quản lý. API: `ownerIds: number[]` (thay `ownerId`), `GET /fanpages?ownerId=` vẫn lọc theo 1 người.
- Link Page UNIQUE (chuẩn hoá: trim + bỏ `/` cuối). Nền tảng khoá: không chọn cho Page mới, Page cũ vẫn giữ.
- Ghi chú: `edit_count` tăng mỗi lần sửa (UI "Đã sửa N lần"). Audit: `*_FANPAGE`, `*_FANPAGE_POST`, `*_FANPAGE_NOTE`, `*_FANPAGE_PLATFORM`.
- **PLAN_FANPAGE_ANALYTICS GĐ1–3 (2026-11-11)** — migration `1786390000000-AddFanpageCadenceHealthArchive` + `1786391000000-SeedFanpageAnalyticsPermissions` (8 key, seed Toàn cục `department_id IS NULL`, không đụng override phòng ban; **chạy TRƯỚC khi deploy code**):
  - **`isTracked`** = chưa lưu trữ ∧ (tình trạng không `is_blocking`) *(GĐ8 Patch 2: đã bỏ công tắc `is_active`; "Tạm ngừng" là một Tình trạng chặn)*. Mọi KPI/nhắc việc/tab Hôm nay/badge CHỈ tính Page `isTracked`. `cadence.state` (`paused/new/silent/at_risk/ok`) do BE tính (`helpers/fanpage-cadence.helper.ts`), FE chỉ hiển thị; ngưỡng im lặng = setting `fanpage.silent_days` (mặc định 3, hợp lệ 1-30; hiện chỉ sửa qua bảng `settings`, chưa có màn hình).
  - Route tĩnh (`overview`, `today`, `owner-options`) khai TRƯỚC `GET :id`. `overview`/`today`/badge/list dùng chung `FanpageScopedQuery` + `FanpageInsightsService` (1 nguồn scope → số thẻ KPI luôn khớp bảng).
  - **Lưu trữ** (`PATCH /fanpages/:id/archive|unarchive`, quyền `fanpages.edit`): chỉ đặt/bỏ `archived_at` (không còn đụng `is_active`). Xoá cứng chỉ làm từ tab "Đã lưu trữ" (FE) và vẫn cần `fanpages.delete`. Audit: `ARCHIVE_FANPAGE`/`UNARCHIVE_FANPAGE`.
  - **Tình trạng Page**: danh mục `fanpage_health_statuses` (khoá, KHÔNG xoá; sửa cần `fanpage_statuses.manage`; audit `*_FANPAGE_HEALTH_STATUS`, entity `fanpage_health_status`). `GET /fanpages/:id/history` chỉ gồm sự kiện đổi người phụ trách/tình trạng/theo dõi/lưu trữ — không mở `audit.view`.
  - **Bài đăng**: trùng URL trong cùng Page → `409` (`code: FANPAGE_POST_DUPLICATE`, kèm `existingPostId`); URL chuẩn hoá bỏ tham số theo dõi (`helpers/fanpage-url.helper.ts`).
  - **Nhắc việc (GĐ3)**: `GET /api/fanpages-cron/reminders` xác thực `CRON_SECRET` (KHÔNG JWT, KHÔNG nằm `vercel.json`), do dịch vụ Uptime gọi mỗi 30 phút, chỉ gửi từ 17:00 giờ VN; `?dryRun=true` để xem trước. Event `fanpage.silent` (mốc 3/7/14/30 ngày) + `fanpage.weekly_at_risk` (1 lần/tuần) gửi cho MỌI người phụ trách, idempotent bằng `dedupeSuffix`.
  - **Badge sidebar** `fanpageToDo` (key nav `fanpage`): chỉ có khi có `fanpages.view`; cache 60s/user, bị xoá bởi mọi request ghi thành công (`BadgeCacheInvalidationMiddleware`).
  - **GĐ6 — Hoàn thiện B4/B5/A4/E5a (2026-11-12)** — KHÔNG migration mới (bảng `fanpage_post_types` + cột `post_type_id` đã có ở M2 `1786392000000`), KHÔNG key mới (dùng key đã seed ở `1786391000000`):
    - `POST /fanpages/:id/posts/bulk` (`fanpage_posts.manage`): tối đa 50 link, hàm thuần `planBulkPosts`, phần hợp lệ ghi 1 transaction, link sai/trùng trả theo dòng ở `skipped[]`.
    - `GET/POST/PATCH /fanpage-post-types` (+ `lock/unlock`): xem `fanpages.view`, sửa `fanpage_post_types.manage`. Loại đã khoá không chọn được cho bài mới; bài đang dùng loại khoá vẫn sửa các trường khác được.
    - `GET /fanpages/stats/rankings` (`fanpage_rankings.view`, scope own/department/all): chỉ người PHỤ TRÁCH Page có đóng góp dữ liệu; thứ hạng tính trong tập người xem được thấy; không khách/tiền (PLAN 3.8).
    - `GET /fanpages/export` (`fanpages.export`): sheet Page / Bài đăng / Số liệu (cần `fanpages.view`) / Khách & Tiền nạp (cần `fanpage_stats.view` + phạm vi `customers.view`); cột tiền CHỈ khi `FanpageOutcomesService` xác nhận qua cổng 4 lớp; trần 20.000 dòng/sheet.
    - C3 (ảnh Insights): **chưa làm** — tách plan riêng, không chặn GĐ6.
  - **GĐ5b — Lead (khách hàng) từ Page (2026-11-12)** — migration `1786394000000-AddFanpageLeadLinks` (`customers.fanpage_id` FK SET NULL + `fanpage_notes.lead_customer_id` UNIQUE FK SET NULL; **chạy thủ công sau backup, TRƯỚC khi deploy code**). **KHÔNG có permission key mới** — dùng lại `customers.*`:
    - `GET /fanpages/:id/customers` = `customers.view` **và** thấy được Page (`fanpages.view`); danh sách + số đếm cùng 1 truy vấn, lọc `CustomerAccessHelper.applyViewFilter` theo scope `customers.view` của người xem, bỏ xoá mềm, phân trang BE.
    - `POST /fanpages/:id/customers` = `customers.create` **và** thấy được Page; đi qua `CustomersService.create` (không nhân đôi luật tạo khách), **SĐT bắt buộc** (DTO riêng `FanpageLeadDto`), không gán Sales / không set `marketingUserId` (Q11), Page đã lưu trữ → 409.
    - `POST /fanpages/:id/notes` có `lead` = `fanpage_notes.manage` **+ `customers.create`** (BE kiểm cả hai — X31). Thứ tự: tạo khách → lưu ghi chú; khách lỗi (trùng SĐT…) → 4xx, **chưa lưu ghi chú**; ghi chú lỗi sau khi khách đã tạo → xoá mềm khách vừa tạo. `PATCH` ghi chú KHÔNG nhận `lead` (400).
    - Sửa/xoá Lead: dùng endpoint Khách hàng sẵn có (`customers.edit/delete`), **không** thêm endpoint. `UpdateCustomerDto` không nhận `fanpageId`.
    - **Quy kết (15.3, Q10)**: `customers.fanpage_id` ưu tiên hơn UTM; mỗi khách ghi công tối đa 1 Page; truy vấn theo UTM luôn thêm `fanpage_id IS NULL` → `Σ chính == Tổng DISTINCT` giữ nguyên. Hàm đối chiếu thuần: `resolveCreditedPage` (`helpers/fanpage-utm.helper.ts`).
    - FE: tab "Data khách hàng" chỉ render khi `can('customers.view')`; nút "Thêm khách" khi `can('customers.create')`; mục "Thêm khách hàng từ ghi chú này" khi flag Page `canManageNotes` + `can('customers.create')`. Không dùng `role === 'admin'`.
  - **GĐ7 — QA & rollout (2026-11-12)** — KHÔNG migration mới, KHÔNG permission key mới. Chỉ thêm kiểm chứng + tài liệu:
    - Lưới an toàn `fanpage-permissions.contract.spec.ts`: mọi key `fanpage*` dùng trong controller / `FANPAGE_FLAG_KEYS` phải (1) có trong migration `Seed*Fanpage*`, (2) có nhãn ở `resource-labels.ts`, (3) mọi route (trừ `fanpages-cron.controller` dùng `CRON_SECRET`) khai `@RequirePermission`. Thêm key mới mà quên seed/nhãn → jest đỏ.
    - Seed mặc định (Toàn cục, `department_id IS NULL`): `fanpages.view/export/create/edit`, `fanpage_metrics.manage`, `fanpage_stats.view` = Admin/Assistant `all`, Manager `department`, Employee `own`; `fanpage_rankings.view` và `fanpage_revenue.view` = Admin/Assistant `all`, Manager `department`, **Employee không có**; `fanpage_metrics.delete` chỉ Admin; `fanpage_statuses.manage`/`fanpage_post_types.manage` chỉ Admin + Assistant. Admin có thể đã chỉnh ở trang Phân quyền — luôn đối chiếu ma trận thật.
    - Đã chạy migration M1–M5 (8 file `1786370000000`…`1786394000000`) trên MySQL 8: up / revert ×8 / up lại đều OK; seed ra 17 permission + 48 `role_permissions` + setting `fanpage.silent_days`. Lưu ý: chuỗi migration CŨ không replay được từ DB trống (lỗi ở `AddAssignedDateColumn1776053695502`) — không liên quan Fanpage.
    - Đo hiệu năng (`npm run perf:fanpage`): 1.000 Page / 60.000 bài, người gọi Root Admin → list ≈ 282 ms, overview ≈ 288 ms, today ≈ 251 ms, rankings ≈ 354 ms, export ≈ 798 ms; số truy vấn tăng theo số lô 500 Page, không N+1. Chưa đo scope own/department và độ trễ mạng production.

### 2.21. Tin tức thị trường (`modules/market-news`) — ✅ BE + FE xong (2026-12-14)

- `GET /market-news`, `GET /market-news/calendar`, `GET /market-news/status`: `@RequirePermission('market_news.view')`. FE: mục `tin-tuc` ở `nav-config.tsx` gate cùng key + trang `/tin-tuc` tự về `/` nếu thiếu quyền.
- `POST /market-news/sync`: `@RequirePermission('market_news.sync')`, ghi audit `SYNC_MARKET_NEWS`. FE chỉ hiện nút khi có quyền.
- `GET /market-news-cron/sync` (`?mode=daily`): KHÔNG JWT, `CRON_SECRET` qua header (dùng chung `assertCronSecret`).

### 2.22. Công cụ tài liệu (FE `lib/doc-tools`, không có module BE) — ✅ FE xong (2026-12-22)

- Không có endpoint: mọi xử lý chạy trong trình duyệt (pdf-lib, PDF.js, Tesseract.js), file không gửi lên server, không lưu DB.
- `document_tools.use` chỉ gate UI: mục `cong-cu-tai-lieu` ở `nav-config.tsx` + trang `/cong-cu-tai-lieu` tự về `/` nếu thiếu quyền (cùng kiểu `periodic_task_statuses.view`). Không có dữ liệu nào để bảo vệ ở BE nên không cần `@RequirePermission`.
- Nhãn resource `document_tools` ở `frontend/src/lib/permissions/resource-labels.ts`; lưới an toàn `backend/src/modules/permissions/document-tools-permission.contract.spec.ts`. Trang ẩn với mọi người cho tới khi chạy tay migration `1786560000000-SeedDocumentToolsPermission`. OCR tải dữ liệu từ `cdn.jsdelivr.net` (mạng công ty phải cho truy cập).

## 3. Lịch sử quyết định & rà soát

| Ngày | Nội dung | Chi tiết |
|---|---|---|
| 2026-04-16 | "Freedom Mode" — bỏ ràng buộc phòng ban, phân quyền theo Owner/Assignee | **ĐÃ BỊ THAY THẾ** bởi rule mục 1 (Manager quay lại bị giới hạn theo phòng ban quản lý) |
| 2026-04-17 | Users module bị siết về `ADMIN`-only hoàn toàn (bug trước đó lộ cho Manager/Employee) | Đúng hướng về bảo mật, nhưng chưa mở lại cho Assistant/Manager theo rule mới → xem mục 2.2 |
| 2026-04-24 | Phát hiện `getAssigned()` (API `/customers/assigned`) hoàn toàn thiếu filter phân quyền — Employee thấy được data của toàn bộ user khác | Đã fix + viết spec khoá hành vi — xem mục 2.1 |
| 2026-04-24 | Ban hành rule tổng chính thức, rà soát riêng module Customer/Chia Data khớp 100% | Xem mục 2.1 |
| 2026-08-28 | Rà soát lại toàn bộ repo sau khi có thêm nhiều module mới (đăng ký/duyệt tài khoản, Media Sources, Quản lý chính/phụ Link Group) — đối chiếu TRỰC TIẾP với code hiện tại (không suy đoán) | Cập nhật mục 2.1 → 2.8, phát hiện thêm 2 module mới chưa khớp (Media Sources §2.5, Audit Logs §2.7 cần xác nhận lại), xác nhận tính năng "Quản lý chính/phụ" Link Group (§2.4) đã đúng mô hình quyền riêng theo chủ đích |
| 2026-08-28 | Chốt rule cụ thể cho 3 mục còn treo: duyệt nghỉ phép (§2.6 — thay hẳn cơ chế `RolePriority` chéo phòng ban bằng bảng role-cặp cụ thể, Manager bắt buộc cùng phòng ban với Employee), Audit Logs (§2.7 — chỉ Admin+Assistant, Manager/Employee 403 tuyệt đối, không có ngoại lệ theo phòng ban), duyệt đăng ký tài khoản (§2.8 — thêm nhánh Manager nhưng bắt buộc trùng phòng ban quản lý) | Cả 3 mục chuyển từ "cần hỏi lại chủ dự án" sang "đã chốt rule, chưa sửa code" — ưu tiên implement ở phiên tiếp theo, xem mục 4 |
| 2026-08-28 (tiếp) | Rà soát module còn thiếu (`departments/`) sau khi pull thêm nhiều commit mới (đăng ký tài khoản, duyệt approval, `GroupPickerModal`, `SimpleList`...) — thêm mục 2.9. Phát hiện **blocker quan trọng**: `department.manager_user_id` (nguồn xác định phạm vi Manager, đang được `CustomerAccessHelper` dùng thật) hiện KHÔNG có endpoint nào để set/đổi qua API — chỉ sửa được thủ công qua DB. Xác nhận đối chiếu trực tiếp từng dòng code cho toàn bộ 9 module hiện có trong repo (không còn module nào chưa đối chiếu) | Xem mục 2.9. Chỉ cập nhật tài liệu (README gốc, `backend/README.md`, `frontend/README.md`, `PERMISSIONS.md`) — KHÔNG sửa source trong phiên này theo yêu cầu chủ dự án. Nhân tiện phát hiện và sửa version stack ghi sai trong docs (Next.js 14→16, NestJS 10+→11+, Ant Design 5→6) |
| 2026-08-28 (rà soát endpoint chi tiết) | Theo yêu cầu chủ dự án "rà soát các file theo thống kê từ PERMISSIONS.md, báo cáo endpoint chưa tuân thủ rule" — dump toàn bộ decorator `@Roles`/`@Controller`/`@Get`/`@Post`/`@Patch`/`@Delete` của cả 14 controller hiện có, đối chiếu từng dòng. Phát hiện module Customer (§2.1) — dù đã đánh dấu ✅ ĐÃ KHỚP từ trước — thực ra có **6 endpoint sub-resource hoàn toàn không áp filter phạm vi** (`POST/GET :id/notes`, `deposits`, `assignment-history`, `group-memberships`), trong đó `DELETE /customers/deposits/:id` vi phạm trực tiếp rule Xoá (cho phép Manager xoá). Đây là phát hiện MỚI, chưa từng được ghi nhận ở các lần rà soát trước — đổi trạng thái §2.1 từ ✅ sang ⚠️ khớp một phần | Xem mục 2.1 (bảng chi tiết + mức độ nghiêm trọng từng endpoint) và mục 4 (đã thêm mục 0b ưu tiên sửa). Chỉ cập nhật `PERMISSIONS.md` — KHÔNG sửa source theo đúng yêu cầu |
| 2026-08-28 (chốt §2.4/§2.5) | Sau khi pull + merge code mới nhất (~13 conflict, chủ yếu do build song song Media Sources/Link Groups), đối chiếu TRỰC TIẾP từng dòng decorator của `link-groups.controller.ts`, `link-categories.controller.ts`, `media-sources.controller.ts` — xác nhận cả 3 đã đúng 100% rule (CRUD = `ADMIN, ASSISTANT`; Xoá tách riêng `ADMIN`), không cần sửa code. Chủ dự án chốt luôn câu hỏi thiết kế còn treo ở §2.4/§2.5 (Manager theo phòng ban): **Manager không có quyền ghi ở 3 module này**, chỉ Admin/Assistant CRUD. Đồng thời phát hiện thêm 1 file spec lệch khỏi implementation thật (`customer-group-memberships.service.spec.ts` — mock `customerRepo.findOne`, thật ra code dùng `createQueryBuilder()` qua `CustomerAccessHelper.applyViewFilter()`; và `customers.service.spec.ts` thiếu `find` trong mock khai báo ban đầu, gây lỗi kiểu ở TypeScript dù chạy runtime vẫn qua) — đã sửa cả 2, chạy lại **toàn bộ suite: 11/11 test suite, 165/165 test PASS** | Xem mục 2.4, 2.5, mục 4 (mục 5 đánh dấu ✅ xong) |
| 2026-08-28 (rà soát toàn diện lần 2 — chốt phiên) | Đối chiếu TRỰC TIẾP từng dòng code (không tin trạng thái ghi sẵn trong tài liệu) cho TOÀN BỘ 9 module. Phát hiện §2.6 (Nghỉ phép), §2.7 (Audit Logs), §2.8 (Duyệt đăng ký), §2.9 (Phòng ban) đã được sửa đúng rule trong code từ phiên trước nhưng tài liệu vẫn ghi nhầm ⚠️ CHƯA KHỚP — xác nhận và chuyển cả 4 mục sang ✅. Viết bổ sung 3 file spec khoá lại các rule vừa xác nhận (trước đó code đúng nhưng chưa từng có test che phủ nhánh Manager): `users.service.spec.ts` (+9 test nhánh Manager cho approve/reject/pending-approvals), `departments.service.spec.ts` (mới, 11 test validate `managerUserId`), `leave-requests.service.spec.ts` (mới, 19 test toàn bộ ma trận role-cặp). Chạy toàn bộ suite: **13/13 test suite, 203/203 test PASS** (tăng từ 165), `tsc --noEmit` sạch, `nest build` sạch. **Kết luận: 9/9 module giờ khớp 100% với rule ở mục 1 — không còn module nào ⚠️ hoặc blocker treo ở tầng Backend.** Dọn lại mục 4 "Việc cần làm tiếp theo": toàn bộ 7 mục cũ đã hoàn tất, chỉ còn 2 việc dạng nice-to-have (không phải bug/thiếu rule) | Xem mục 2.6→2.9 (nội dung đã sửa trong phiên trước, phiên này chỉ xác nhận + bổ sung test + chốt tài liệu), mục 4 (viết lại gọn) |
| 2026-09-08 (bug thật: 403 khi Employee tick "đã join nhóm") | Chủ dự án báo lỗi thật `PATCH /customers/:id/group-memberships/:groupId` trả 403 "Bạn không có quyền thực hiện hành động này" cho user role Employee ngay lúc vừa tạo khách hàng, dù user này tạo/sửa khách hàng bình thường không lỗi. Đối chiếu trực tiếp code xác nhận nguyên nhân: migration `1778900000000-SplitCustomersManagePermission` đã tách `customers.manage` → `customers.create`/`customers.edit` cho route CRUD chính của `customers.controller.ts`, nhưng **bỏ sót 2 route**: `customer-group-memberships.controller.ts` (`PATCH :id/group-memberships/:groupId`) và `customers.controller.ts` (`POST :id/deposits`) — cả 2 vẫn đòi `customers.manage`, permission NÀY CHỈ được seed cho admin/assistant/manager (`1778600000000-AddDetailedRbacPermissions`), Employee dù có `customers.edit` cũng không tự có. Bảng permission catalogue ở mục 1.7 cũng bị lệch theo (vẫn ghi `customers.manage` = "Tạo/sửa KH", chưa từng cập nhật theo cú tách). **Đã sửa code**: đổi `@RequirePermission('customers.manage')` → `@RequirePermission('customers.edit')` ở cả 2 route trên (nhất quán: ai sửa được KH thì cũng thao tác được sub-resource của KH đó). `customers.manage` vẫn giữ trong bảng `permissions` (không xoá, không có route nào tham chiếu nữa, đánh dấu LEGACY). Verify: `tsc --noEmit` BE sạch, `jest customers.service.spec.ts customer-group-memberships` 48/48 PASS | Xem mục 1.7 (bảng permission catalogue đã sửa), `customer-group-memberships.controller.ts`, `customers.controller.ts` |
| 2026-09-08 (tiếp — tách riêng permission "Tham gia nhóm", theo yêu cầu chủ dự án) | Sau khi vá bug 403 ở trên, chủ dự án yêu cầu thêm: (1) 1 permission RIÊNG cho hành động tick "đã tham gia nhóm", tách khỏi `customers.edit`, có mục điều khiển riêng trên `/phan-quyen`; (2) mặc định scope Employee = `own` (chỉ data của chính mình); (3) hỗ trợ use case tick chọn nhóm ngay lúc tạo mới khách hàng. Kiểm tra trực tiếp code xác nhận: (a) use case "tick nhóm lúc tạo mới" **đã có sẵn ở FE** từ trước (`CustomerForm.tsx` — `GroupPickerModal` + gọi `setMembership()` ngay sau `POST /customers` khi tạo mới) — bug 403 vừa vá ở trên đã đủ để luồng này chạy được với `customers.edit`, chỉ là chưa có permission riêng theo đúng ý muốn tách bạch; (b) phát hiện thêm 1 bug thật KHÁC ở FE: `CustomerGroupMembershipsTab.tsx` (Switch bật/tắt ở tab "Nhóm" khi XEM chi tiết KH) đang check `can('customers.manage')` — permission LEGACY từ trước khi tách `customers.create`/`customers.edit` (2026-09-08 sáng), không khớp với bất kỳ permission nào Backend thực sự đang enforce ở route PATCH này kể từ 2 lần đổi liên tiếp trong ngày — khiến Switch bị ẩn (hiện Tag read-only) sai cho nhiều role dù Backend đáng lẽ cho phép. **Đã sửa**: (1) Migration mới `1779600000000-AddCustomerGroupMembershipSetPermission` — thêm permission `customer_group_memberships.set`, seed mặc định Admin/Assistant=`all`, Manager=`department`, Employee=`own` (đúng bảng chuẩn mục 1); (2) Đổi `@RequirePermission()` của `PATCH :id/group-memberships/:groupId` sang key mới; (3) Đổi `CustomerGroupMembershipsTab.tsx`: `can('customers.manage')` → `can('customer_group_memberships.set')`; (4) Thêm `RESOURCE_LABEL['customer_group_memberships']` ở `phan-quyen/page.tsx` để Admin thấy tên tiếng Việt thay vì raw key. `GET .../group-memberships` (xem checklist) và luồng tạo mới KH **không đổi gì thêm** — đã hoạt động đúng khi Employee có permission mới ở scope `own`. Verify: `tsc --noEmit` BE sạch, migration chạy thử `migration:run`/`migration:revert` OK trên DB test, `jest` toàn bộ suite PASS (xem số liệu ở cuối phiên) | Xem mục 1.7 (permission catalogue), mục 2.1 (bảng sub-resource), `1779600000000-AddCustomerGroupMembershipSetPermission.ts`, `customer-group-memberships.controller.ts`, `CustomerGroupMembershipsTab.tsx`, `phan-quyen/page.tsx` |
| 2026-09-11 (2 bug thật báo qua ảnh chụp: nav "Nhóm tôi quản lý" không gate quyền + fallback 403 lặp vô hạn) | Chủ dự án test 1 role chỉ bật `profile`/`nghi-phep`, tắt hết còn lại — phát hiện 2 vấn đề: **(A)** mục nav "Nhóm tôi quản lý" (`/nhom-toi-quan-ly`) vẫn hiện dù đã tắt hết quyền khác — kiểm tra `nav-config.tsx` xác nhận đây là mục DUY NHẤT (ngoài `profile`, vốn cố ý luôn hiện) có `roles: null` mà KHÔNG có `permission` nào — không đồng bộ với 14 mục nav khác đều đã migrate. **(B)** F5 ở trang không có quyền → mọi route guard đều `router.replace('/customers')` làm fallback — nếu `customers.view` CŨNG bị tắt (đúng tình huống test của chủ dự án), fallback này tự đâm vào 1 trang cũng 403, tạo cảm giác "loop lỗi". Rà soát toàn bộ repo bằng `grep -rn "router.replace('/customers')"` xác nhận **15 file** dùng chung pattern này. **Đã sửa**: (A) Thêm permission MỚI `link_groups.my_managed` (migration `1781600000000-AddLinkGroupsMyManagedPermission`, seed cả 4 role = bật, giữ nguyên hành vi hiện tại) — CỐ Ý không tái dùng `link_groups.view` vì khác mục đích (xem mục 2.4); gắn `permission: 'link_groups.my_managed'` ở `nav-config.tsx` + thêm route guard `useEffect` ở chính `page.tsx` (trước đây hoàn toàn không có). (B) Đổi TOÀN BỘ 15 chỗ `router.replace('/customers')` → `router.replace('/')` — trang chủ (`app/(dashboard)/page.tsx`) tự lọc theo `getVisibleNavItems()`, luôn an toàn làm đích fallback vì không tự đòi permission gì (hiện danh sách rỗng nếu user không có quyền nào, không bao giờ tự 403). Cập nhật `nav-config.test.tsx` (1 test cũ khẳng định sai hành vi "nhom-toi-quan-ly luôn hiện" — đổi thành test hành vi ĐÚNG theo `can()`). Verify: `tsc --noEmit` BE+FE sạch, `nest build`/`next build` sạch (đủ 27 route), `jest` BE 528/530 pass (2 fail pre-existing không liên quan), `vitest` FE 14/14 pass | Xem mục 1.7 (permission catalogue), mục 2.4 (route guard `/nhom-toi-quan-ly`), `1781600000000-AddLinkGroupsMyManagedPermission.ts`, `nav-config.tsx`, `nhom-toi-quan-ly/page.tsx` |
| 2026-09-15 (module MỚI "Công việc định kỳ" - Phase 1-3 xong) | Audit lại code thật (không tin transcript phiên trước) xác nhận BE Phase 1 (CRUD + RBAC own/department/all) và Phase 2 (liên kết DAG cha-con + rollup %, dùng chung `periodic_tasks.edit`) đã đúng rule, cả 2 đều đã có FE mount thật (không phải file mồ côi). Tiếp tục code Phase 3 (gắn Customer vào Task) - module ĐẦU TIÊN trong repo dùng 2 lớp permission độc lập cho cùng 1 endpoint (`periodic_tasks.edit` qua Guard + `periodic_tasks.link_customer` tự check thêm trong Service vì `@RequirePermission()` chỉ nhận 1 key/route), tái dùng `CustomerAccessHelper.applyViewFilter()` với scope thật của `customers.view` (module khác) để lọc Customer hợp lệ, xoá hẳn key `linkedCustomers` khỏi response khi thiếu quyền (không trả mảng rỗng) | Xem mục 2.11 (mới thêm), `PLAN_PERIODIC_TASKS_MODULE.md` mục 2.4/2.12/6, `1782400000000-CreatePeriodicTaskCustomers.ts`, `periodic-task-customers.service.ts` |
| 2026-09-21 (Thông báo — Phase 1 BE nền tảng) | Thêm module `notifications` (`GET /notifications`, `/notifications/poll`, `PATCH /notifications/read-all`, `PATCH /notifications/:id/read`, `DELETE /notifications/:id`). **Hộp thư cá nhân CỐ Ý chỉ gắn `JwtAuthGuard`, KHÔNG `@RequirePermission`** — mọi user đăng nhập đều có hộp thư của CHÍNH MÌNH; `PermissionGuard` cho qua khi route không khai key nên đây là thiết kế, không phải sót guard. Chốt chặn thay thế: `recipientId` LUÔN lấy từ JWT (`@GetUser('id')`), không nhận từ param/body/query; đọc/sửa/xoá thông báo của người khác → 404 (spec khoá lại: `notifications.controller.spec.ts`, `notifications.service.spec.ts`). Chưa thêm permission key nào ở Phase 1; `notification_broadcasts.send/view` sẽ seed ở Phase M1 | Xem `PLAN_NOTIFICATION_SYSTEM.md` mục 6.5/6.7, `notifications.controller.ts` |
| 2026-09-22 (Thông báo — Phase M1 Thông báo thủ công, CRUD đầy đủ theo Scope) | Theo yêu cầu chủ dự án: seed đủ 4 permission CRUD `notification_broadcasts.view/create/edit/delete` (Dynamic RBAC, mục 1.7) thay vì chỉ 2 permission `send/view` như dự kiến ban đầu ở Phase 1, để hỗ trợ Sửa (hiển thị "Đã chỉnh sửa") và Xoá (mất khỏi mọi hộp thư người nhận) đầy đủ. `git pull` HEAD `83b3e4b` (2 commit trước đó đã tự đánh dấu "Not yet done") rồi đọc trực tiếp code xác nhận: module đã wire vào `notifications.module.ts`, service/controller/resolver/DTO đã có đủ, nhưng thiếu spec khoá hợp đồng bảo mật cho Controller (dù đã có spec cho Service + Resolver) và 3 file tài liệu (`PERMISSIONS.md`, `PLAN_NOTIFICATION_SYSTEM.md`, `WORKFLOW_LOG.md`) chưa được cập nhật theo — đã bổ sung `notification-broadcasts.controller.spec.ts` (mirror `notifications.controller.spec.ts`: khoá `JwtAuthGuard`+`PermissionGuard` ở class, đúng `@RequirePermission()` cho từng route qua `it.each`, không endpoint lạ, `ThrottlerGuard` ở `send()`) và cập nhật cả 3 tài liệu. **Cố ý lệch nguyên tắc chung "Assistant = Admin trừ Xoá"** — module này không seed mặc định gì cho Assistant/Employee vì `create` giới hạn PHẠM VI NGƯỜI NHẬN chứ không phải phạm vi dữ liệu, seed rộng cho Assistant tương đương rủi ro spam toàn công ty (xem JSDoc migration `1783500000000`). Verify: `tsc --noEmit` sạch, `nest build` sạch, **46/46 suite / 862/862 test pass**; mutation check đổi permission key `delete`→`edit` ở 1 route ⇒ spec đỏ đúng chỗ, đã revert | Xem mục 2.12 (mới thêm), `PLAN_NOTIFICATION_SYSTEM.md` mục M1, `1783400000000-AddEditDeleteToNotificationBroadcasts.ts`, `1783500000000-SeedNotificationBroadcastPermissions.ts`, `notification-broadcasts.controller.spec.ts` |
| 2026-09-22 (Thông báo — Fix migration + Phase 2 Task + M2 FE) | (1) Sửa migration `1783400000000`: `ADD COLUMN IF NOT EXISTS` gộp nhiều cột gây lỗi cú pháp trên MySQL thật của chủ dự án (`ER_PARSE_ERROR`) — đổi sang pattern `queryRunner.getTable()`/`findColumnByName()` đã dùng ở `AddIsRootAdminToUsers`. (2) Hoàn thiện nốt Phase 2 (móc `emit()` cho Task, đã code từ lượt trước nhưng 3 spec phụ còn thiếu mock `notifyTaskSafely`/`emitTaskNotification`/`getSecondaryAssigneeIds` trong `mockTasksService`) — bổ sung xong cả 3 (`periodic-task-secondary-assignees/checklist-items/customers.service.spec.ts`). (3) Code xong Phase M2 (FE Thông báo thủ công): `notification-broadcasts.api.ts`, `useNotificationBroadcasts.ts`, `SendBroadcastModal.tsx` (Modal soạn & gửi — theo yêu cầu bổ sung của chủ dự án, dùng chung cho cả `/thong-bao/gui` lẫn nút "Soạn thông báo mới" ở `/thong-bao/da-gui`), 2 trang `/thong-bao/gui` + `/thong-bao/da-gui`, 2 mục nav mới (`nav-config.tsx`, permission động). ⚠️ **CHƯA chạy `tsc --noEmit`/`nest build`/`next build`/`jest` cho các thay đổi (2)+(3)** — chủ dự án yêu cầu tạm dừng chạy test trong phiên này, cần chạy đầy đủ ở lượt kế tiếp trước khi coi là "đã verify" | Xem mục 2.12 (cập nhật), `PLAN_NOTIFICATION_SYSTEM.md` mục 10, `SendBroadcastModal.tsx`, `1783400000000-AddEditDeleteToNotificationBroadcasts.ts` |

---
| 2026-10-16 | Rà soát lại docs sau Security/Retention P3–P8: đọc trực tiếp controller của `security`, `bulk-operations`, `retention`, `system`, `storage`, `ui-visibility`, `sidebar-badges`, `customer-statuses`, `assignment-groups` | Thêm §2.16–§2.19, bổ sung `GET /system/health` vào §2.15, đổi mục 4 (2 việc nice-to-have đã xong) | Xem từng mục tương ứng; migration `1786335000000`, `1786340000000`, `1786350000000` |
| 2026-11-12 | Fanpage GĐ6 kiểm chứng + GĐ7 QA: chạy thật jest/vitest/build, migration M1–M5 trên MySQL 8, đo hiệu năng, thêm `fanpage-permissions.contract.spec.ts`, viết lại `guides-content/fanpage.md` | Không đổi quy tắc phân quyền; xem §2.20 (GĐ7) và `PLAN_FANPAGE_ANALYTICS.md` |
| 2026-12-22 | Rà soát lại toàn bộ file sau commit 2d6f74e (vá lỗi/race/rate limit/bảo mật + Công cụ tài liệu): đối chiếu từng key với migration + `@RequirePermission`/`can()` | Thêm bảng key bổ sung ở §1.7 (customer_notes.*, customers.export/hard_delete, *_statuses.*, leave_types.*, assignment_groups.*, profile.*, uploads.manage_limits, periodic_tasks.*, fanpage_teams.manage); đánh dấu key đã gỡ (fanpage_posts.*, fanpage_metrics.delete, fanpage_post_types.manage); ghi luật mới Admin/Root Admin, chống tự duyệt đơn nghỉ, chống khoá trang Phân quyền; đính chính §1.8, §2.2, §2.9, §2.11, §2.13 lỗi thời; chèn `⚠️ Cần rà soát lại` ở §1, §2.1, §2.2, §2.3, §2.6, §2.10, §2.20 |
| 2026-11-26 | Fanpage GĐ8 Patch 2 + FE: bỏ công tắc `is_active`, "Tạm ngừng" thành Tình trạng chặn (M7); số liệu kênh chỉ Follow + Lượt xem theo kỳ; ô Follower sửa tại chỗ | KHÔNG đổi key/scope. `PUT /fanpages/:id` và `GET /fanpages` không còn nhận `isActive` (400 nếu gửi); ô Follower dùng `flags.canManageMetrics` (`fanpage_metrics.manage`) |

## 4. Việc cần làm tiếp theo

**✅ Toàn bộ rule Backend ở mục 1 đã được áp dụng cho các module ở §2.1 → §2.19 — không còn mục nào
⚠️ hoặc blocker treo.** Danh sách 7 việc từng liệt kê ở các phiên trước (users.controller/service theo
`UsersAccessHelper`, `leave-requests.service.ts` theo bảng role-cặp, `audit.controller.ts` đồng nhất
`ADMIN, ASSISTANT`, `zk-device.controller.ts`, `link-groups`/`link-categories`/`media-sources`,
`departments.controller.ts`, cập nhật lại mục 2) **đều đã hoàn tất** — xem changelog ở mục 3 để tra lại
từng mục đã sửa ở phiên nào.

Hai việc nice-to-have từng liệt kê ở đây **đã xong** (xác minh 2026-10-16): `modules/zk-device/zk-device.service.spec.ts` đã tồn tại,
và trang `/phong-ban` (FE) đã có thao tác gán `managerUserId` cho phòng ban.

Việc còn mở theo `WORKFLOW_LOG.md` (2026-10-16):

1. **P3.6** — xác minh header `x-vercel-ip-country` trên môi trường Preview của Vercel.
2. Migration P3–P8 do người dùng tự chạy (`1786340000000`, `1786350000000`...) — kiểm tra `npm run migration:show` trước khi dựa vào tính năng liên quan.
3. Guide mới (`guides-content/`) còn `published: false` thì cần `npm run guides:sync` (dry-run trước, rồi `--apply`).

> ⚠️ **Cần rà soát lại (22/12/2026, commit 2d6f74e):** 2 mục 1–2 ở trên ghi theo WORKFLOW_LOG 2026-10-16, chưa xác minh lại được
> từ code (phụ thuộc môi trường Vercel / DB thật).

Việc mở thêm sau commit 2d6f74e (22/12/2026):

4. Chạy tay migration `1786560000000-SeedDocumentToolsPermission` (`npm run migration:run`) + `npm run guides:sync -- --apply`
   cho bài hướng dẫn Công cụ tài liệu.
5. Đặt `FIREWALL_BYPASS_SECRET` ở project backend (cùng giá trị frontend); tuỳ chọn đặt `ZK_ADMS_ALLOWED_IPS`.
6. Cần chủ dự án quyết (chưa sửa): người không phải Admin có `users.manage` vẫn gán được role "cao hơn" mình (trừ `admin`);
   `users.delete`/`users.hard_delete` chưa chặn đích là Admin; `POST /auth/logout` thu hồi mọi thiết bị.
