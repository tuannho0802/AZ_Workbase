# Xoá mềm / xoá cứng giữa các module liên kết (CROSS-DELETE)

Tài liệu này ghi lại mọi trường hợp đã kiểm tra khi xoá dữ liệu có quan hệ chéo giữa các module, cách hệ thống xử lý, và spec / kiểm thử giữ cho chúng không tái phát. Đọc trước khi:
- thêm bảng / cột trỏ tới bảng khác,
- thêm hoặc sửa một hàm xoá, khôi phục, gộp,
- thêm một bước "kiểm tra còn ai dùng không".

Cập nhật lần cuối: 14/12/2026 (bổ sung 22/12/2026: các hàm xoá được khoá chống race ở commit 2d6f74e, ghi chú "22/12" trong bảng).

## 1. Ba nguyên tắc

1. **Bản ghi trong Thùng rác vẫn "sống" ở DB.** Xoá mềm chỉ đặt `deleted_at`. Dòng đó vẫn giữ khoá ngoại, mã tham chiếu (mã trạng thái, mã loại phép, mã máy chấm công) và vẫn chiếm chỗ ở cột UNIQUE (email, mã nhân viên, slug).
   - Nhưng `repo.count()`, `find()`, `findOne()` và QueryBuilder `SELECT` của TypeORM **tự bỏ qua** dòng đã xoá mềm.
   - Vì vậy mọi bước kiểm tra "còn ai dùng / đã ai dùng chưa" phải thêm `withDeleted: true`. Thông báo lỗi nên tách riêng số bản ghi đang nằm trong Thùng rác.
   - Riêng câu `UPDATE` (gồm `manager.update()` và QueryBuilder `update()`) **không** lọc `deleted_at`. Câu chuyển dữ liệu sẽ chuyển luôn cả bản ghi trong Thùng rác, đó là hành vi đúng.
2. **Không tin khoá ngoại của DB.** DB local và production đều được dựng ban đầu bằng đồng bộ entity, nên migration không chạy lại được từ DB trống. Một số khoá ngoại do migration khai báo **không có** hoặc **khác luật** ON DELETE ở DB thật. Ví dụ:
   - `users.deleted_by_id`: migration khai SET NULL, DB thật là NO ACTION.
   - `customers.fanpage_id`: migration khai SET NULL, DB thật không có khoá ngoại.

   Hàm xoá phải **tự gỡ tham chiếu một cách tường minh** trong transaction, không trông vào DB.
3. **Khôi phục phải ra dữ liệu hợp lệ.** Mục cha bị xoá trong lúc con nằm Thùng rác thì hoặc phải chặn, hoặc phải chuyển con đi cùng. Không để con được khôi phục ra mà trỏ tới thứ không còn tồn tại.

## 2. Bảng các trường hợp

Đọc cột "Kết quả": ✅ là đã đúng sẵn từ trước (đã kiểm thử). Các mục có ghi "**Đã sửa**" là lỗi thật, tái hiện được trên MySQL rồi mới sửa.

### Nhân viên (US / EC)
| Mã | Trường hợp | Kết quả | Code | Spec |
|---|---|---|---|---|
| US-1 | Nhân viên đã tạo N dữ liệu bị xoá mềm | Dữ liệu giữ nguyên, khôi phục được. API đọc không lỗi vì quan hệ tới người đã xoá mềm đọc ra null. ✅ | `UsersService.softDeleteUser` | users.service.spec `[US-1]` |
| US-2 | Xoá cứng một nhân viên từng xoá mềm người khác hoặc khách hàng | **Đã sửa** (trước đây lỗi 500, tài khoản kẹt trong Thùng rác): đặt `deleted_by_id` về NULL tường minh. Migration `FixUsersDeletedByFkSetNull1786542000000` | `hardDeleteUser` | `[US-2]` |
| US-3 | Xoá cứng khi có bảng mới hoặc schema lệch vẫn trỏ tới nhân viên | Lưới an toàn: đọc `information_schema` để gỡ. Cột được trống thì đặt NULL; cột bắt buộc thì gán cho người bấm xoá. Còn kẹt thì trả 409, không trả 500 | `helpers/user-references.helper.ts` | `[US-3]` |
| EC-1 | Tự sinh mã nhân viên khi mã lớn nhất đang nằm trong Thùng rác | Lấy MAX tính cả Thùng rác, nên không sinh lại mã đó ✅ | `generateNextEmployeeCode` | `[EC-1]` |
| EC-2 | Tạo mới, sửa mã, hoặc tự đổi email sang **email / mã nhân viên của tài khoản trong Thùng rác** (vd AZ001 đã xoá mềm) | **Đã sửa** (trước đây lỗi 500): trả 409 "đang thuộc tài khoản X trong Thùng rác, hãy khôi phục hoặc xoá vĩnh viễn" | `create`, `update`, `updateOwnEmail`, `takenMessage` | `[EC-2]` |
| EC-3 | Mã của nhân viên **đã xoá cứng** (vd AZ001) cấp cho người mới | Được phép, không xung đột: không bảng nào tham chiếu theo mã nhân viên. Đơn nghỉ cũ giữ tên chụp lại; chấm công cũ không gán sang người mới (xem ZK-3) | | `[EC-3]` |
| EC-4 | ID của nhân viên đã xoá cứng có bị dùng lại không | Không. MySQL 8 (Aiven) và MariaDB ≥ 10.2.4 lưu AUTO_INCREMENT bền vững, nên ID không lùi kể cả khi khởi động lại. JWT của người đã xoá cứng bị từ chối vì user không còn | | kiểm thử tích hợp |

### Máy chấm công (ZK)
| Mã | Trường hợp | Kết quả | Code | Spec |
|---|---|---|---|---|
| ZK-1 | Gán một mã máy đang thuộc nhân viên khác **đang hoạt động** | **Đã sửa** (trước đây cho phép, khiến 2 người cùng mã: luồng nhận log và luồng khớp lại chia log khác nhau): trả 409. Nếu người giữ mã đang ở Thùng rác (đã nghỉ, máy cấp lại mã) thì cho phép | `ZkDeviceService.mapUser` | `[ZK-1]` |
| ZK-2 | Khôi phục nhân viên khi mã máy của họ đã cấp cho người khác | **Đã sửa**: người được khôi phục tự nhả mã. Thông báo khôi phục và audit log ghi rõ mã đã thuộc về ai | `UsersService.restoreUser` | `[ZK-2]` |
| ZK-3 | Xoá cứng nhân viên, sau đó máy cấp lại mã cũ cho người mới | **Đã sửa** (trước đây "khớp lại" gán toàn bộ chấm công cũ của người đã xoá sang người mới): log được đánh dấu `owner_deleted_at`, và bước khớp lại bỏ qua chúng. Migration `AddAttendanceLogsOwnerDeletedAt1786543000000`. Cột này cố ý không khai trong entity; nếu chưa chạy migration thì cả 2 câu SQL tự lùi về cách cũ | `hardDeleteUser`, `rematchUnmatchedLogsCore` | `[ZK-3]` |

### Danh mục cha bị xoá khi con đang trong Thùng rác (DEP / POS / ST)
| Mã | Trường hợp | Kết quả | Code | Spec |
|---|---|---|---|---|
| DEP-1 | Xoá phòng ban chỉ còn nhân viên trong Thùng rác | **Đã sửa** (trước đây lỗi 500 do khoá ngoại NO ACTION): bắt chọn phòng ban đích và di dời cả người trong Thùng rác. 22/12: di dời + xoá trong CÙNG 1 transaction, phòng đích phải đang hoạt động, vỡ FK do người vừa được gán -> 409 (AUDIT a2) | `DepartmentsService.remove` | `[DEP-1]` |
| POS-1 | Xoá vị trí chỉ còn nhân viên trong Thùng rác | **Đã sửa** (trước đây xoá được, người đó khôi phục ra mất vị trí và mất override quyền theo vị trí): vẫn chặn, báo số người trong Thùng rác | `PositionsService.remove` | `[POS-1]` |
| ST-1 | Xoá trạng thái Công việc chỉ còn Task trong Thùng rác dùng | **Đã sửa** (trước đây lỗi 500 do RESTRICT): bắt chọn trạng thái thay thế và chuyển cả Task trong Thùng rác. 22/12: chuyển + xoá trong transaction theo dữ liệu lúc xoá; Task mới chen vào khi không gửi fallback -> 409 (C-TASK-8) | `PeriodicTaskStatusesService.remove` | `[ST-1]` |
| ST-2 | Xoá trạng thái Khách hàng chỉ còn khách trong Thùng rác dùng | **Đã sửa** (trước đây khách khôi phục ra mang mã trạng thái không còn): xử lý như ST-1. 22/12: khoá `FOR UPDATE` dòng trạng thái + trạng thái thay thế rồi đếm lại trong transaction (B2-04/B2-05) | `CustomerStatusesService.remove` | `[ST-2]` |
| ST-3 | Xoá loại phép đang có đơn, kể cả đơn đã huỷ | Bắt chọn loại thay thế ✅ (đơn nghỉ không có xoá mềm, "Thùng rác" của đơn là trạng thái huỷ). 22/12: còn đơn ĐÃ DUYỆT thì loại thay thế phải cùng cờ "Trừ phép năm" (C-LEAVE-5) | `LeaveTypesService.remove` | leave-types.service.spec |

### Khách hàng / UTM / Nhóm link / Page / Công việc (CU / UTM / LG / FP / TK)
| Mã | Trường hợp | Kết quả | Code |
|---|---|---|---|
| UTM-1 | Xoá UTM khi còn khách, kể cả khách trong Thùng rác | Chặn, báo riêng số khách đang dùng và số trong Thùng rác ✅. 22/12: khách được gán ngay sau bước đếm -> 400 thay vì 500 (B4-10) | `UtmsService.remove` |
| UTM-2 | Gộp UTM khi có khách trong Thùng rác | Khách trong Thùng rác đi theo sang UTM đích. Liên kết Page ↔ UTM được chuyển trước khi xoá UTM nguồn ✅. 22/12: khoá `FOR UPDATE` cả 2 UTM theo thứ tự id rồi kiểm tra lại (B4-11) | `UtmsService.merge` |
| LG-1 | Xoá Nhóm link khi khách (kể cả trong Thùng rác) đã tham gia | Chặn, gợi ý dùng chức năng Ẩn ✅. 22/12: khoá dòng nhóm rồi đếm + xoá trong 1 transaction, lượt tick "đã join" chen giữa không bị CASCADE xoá (B4-06) | `LinkGroupsService.remove` |
| LG-2 | Xoá category còn nhóm | Chặn ✅ (khoá ngoại CASCADE sẽ xoá luôn nhóm và dữ liệu "đã tham gia"). 22/12: khoá dòng category rồi đếm + xoá trong 1 transaction, nhóm tạo xen giữa không bị xoá dây chuyền (B4-05) | `LinkCategoriesService.remove` |
| FP-1 | Xoá Page khi có khách được ghi công trực tiếp cho Page (`customers.fanpage_id`, kể cả trong Thùng rác) | **Đã sửa** (DB không có khoá ngoại, nên khách trỏ tới Page đã mất và biến khỏi mọi báo cáo "theo Page" lẫn "chưa quy về Page"): đặt `fanpage_id` về NULL để khách quay về quy kết theo UTM. Đồng thời dọn trạng thái bot và theo dõi follower của Page, tất cả trong cùng transaction. 22/12: chỉ xoá được Page **đã lưu trữ** (chưa lưu trữ -> 409); Page đang là Page chính của UTM dùng chung thì nâng Page khác lên làm Page chính (F-1) | `FanpagesService.remove` (spec `[FP-1]`) |
| FP-2 | Bot gửi số liệu cho Page vừa bị xoá | Trả 400 "Không tìm thấy Page id" cho riêng lượt gửi của Page đó (bot gửi từng Page một), các Page khác không ảnh hưởng ✅ | `FanpageKpiService.ingest` |
| CU-1 | Khách bị xoá mềm khi đang gắn Task, nhóm, ghi chú Page, UTM | API đọc không lỗi. Danh sách khách của Task lọc bỏ khách đã xoá. Khôi phục thì mọi liên kết sống lại ✅ | |
| CU-2 | Xoá cứng khách | Nạp / rút tiền, ghi chú, lịch sử giao khách, liên kết Task và thành viên nhóm xoá theo (CASCADE). Ghi chú lead ở Page chỉ bỏ liên kết tới khách (SET NULL) ✅. Chỉ xoá cứng được khách đã xoá mềm | `CustomersService.hardDelete` |
| TK-1 | Task cha bị xoá mềm | Task con vẫn xem được, danh sách liên kết lọc bỏ Task đã xoá. Khôi phục thì liên kết sống lại ✅ | `periodic-task-links.service` |
| TK-2 | Xoá cứng Task | Liên kết, checklist, phản hồi, nhật ký, khách đính kèm, người phụ trách phụ xoá theo. Chỉ xoá cứng được Task đã xoá mềm ✅ | `PeriodicTaskTrashService.hardDelete` |
| NT-1 | Thông báo hoặc audit log trỏ tới thứ đã xoá | Chỉ lưu ID (không có khoá ngoại), mở danh sách vẫn 200; frontend tự hiện "không còn tồn tại" ✅ | |

### Còn để nguyên (đã cân nhắc, không phải lỗi)
- **Xoá nguồn media:** cột `customers.source` là chữ tự do. Khách trong Thùng rác vẫn hiển thị đúng tên nguồn cũ.
- **Xoá trạng thái Công việc:** lịch sử "chuyển sang trạng thái đó" (`periodic_task_status_logs.to_status_id`) bị xoá theo, vì khoá ngoại CASCADE được thiết lập từ trước. Muốn giữ lịch sử thì cần chụp lại tên trạng thái vào log.
- **Nhân viên bị xoá mềm:** khách và Task họ phụ trách vẫn đứng tên họ cho tới khi xoá cứng, lúc đó mới chuyển cho người bấm xoá.

## 3. Kiểm thử tích hợp

Chạy bằng lệnh `npm run sim:cross-delete` (script `backend/scripts/sim-cross-delete.mjs`). Script **ghi thẳng vào DB**: nó tự từ chối chạy nếu `DB_HOST` không phải localhost. Nên dump DB trước khi chạy.

Script dựng dữ liệu nối chéo mọi module, rồi chạy 6 giai đoạn:
1. Xoá mềm khách, Task và nhân viên.
2. Xoá các danh mục cha (phải bị chặn hoặc chuyển dữ liệu đúng).
3. Khôi phục: dữ liệu phải hợp lệ.
4. Dùng lại mã nhân viên, email và mã máy chấm công.
5. Gộp UTM và xoá cứng.

Sau mỗi giai đoạn, script gọi **toàn bộ API GET** (khoảng 177, tự đọc từ `*.controller.ts`) và kiểm tra dữ liệu mồ côi. Có lỗi 5xx hoặc vi phạm thì thoát với mã 1.

> ⚠️ **Cần rà soát lại (22/12/2026, commit 2d6f74e):** kết quả "0 lỗi" dưới đây đo trên code 14/12. 2d6f74e đổi `FanpagesService.remove` (chỉ xoá Page đã lưu trữ, `fanpages.service.ts`) trong khi script dựng Page mới rồi gọi thẳng `DELETE /fanpages/:id` và chờ mã < 300 (`scripts/sim-cross-delete.mjs` bước "xoá Page F") → nhiều khả năng giờ nhận 409. Cần sửa script (lưu trữ Page trước khi xoá) và chạy lại trên DB local.

Kết quả ngày 14/12/2026:
- **Code trước khi sửa (cộng dồn 2 đợt kiểm thử):** 5 lỗi 5xx và 6 vi phạm dữ liệu.
- **Code sau khi sửa:** 0 lỗi.

Lọc spec theo mã case: `npx jest -t "\[ZK-"` (thay `ZK-` bằng `US-`, `EC-`, `ST-`, `DEP-`, `POS-`, `FP-`).

## 4. Checklist khi thêm quan hệ mới
- [ ] Cột mới trỏ tới bảng khác: khai khoá ngoại trong migration **và** gỡ tường minh trong hàm xoá của bảng cha. Riêng bảng `users` đã có lưới an toàn, nhưng vẫn nên xử lý đúng nghĩa nghiệp vụ.
- [ ] Bước kiểm tra "còn ai dùng" hoặc "đã tồn tại chưa": thêm `withDeleted: true`, và thông báo lỗi tách riêng số trong Thùng rác.
- [ ] Cột UNIQUE trên bảng có xoá mềm: check trùng phải gồm Thùng rác, trả 409 kèm tên bản ghi đang giữ (không để lỗi `ER_DUP_ENTRY` thành 500).
- [ ] Mã tham chiếu dạng chữ (status, code): xoá danh mục thì bắt chọn mã thay thế và chuyển cả bản ghi trong Thùng rác.
- [ ] Khôi phục: kiểm tra những gì có thể đã đổi trong lúc bản ghi nằm Thùng rác (mã máy, UNIQUE, cha đã xoá).
- [ ] Bước "đếm còn ai dùng" rồi xoá/chuyển: đặt trong CÙNG transaction, khoá `FOR UPDATE` dòng cha (hoặc dùng UPDATE có điều kiện + `affected` thật), dịch lỗi FK/`ER_DUP_ENTRY` sang 4xx. Đếm ngoài transaction thì bản ghi tạo xen giữa sẽ bị CASCADE xoá hoặc làm DELETE lỗi 500 (bài học đợt 22/12/2026).
- [ ] Thêm một bước vào `scripts/sim-cross-delete.mjs`, một spec có mã case, và một dòng vào tài liệu này.
