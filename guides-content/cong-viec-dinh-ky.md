---
title: Công việc định kỳ
slug: cong-viec-dinh-ky
sortOrder: 11
published: true
roles: []
positions: []
departments: []
permissions: [periodic_tasks.view]
---

## Trang này để làm gì

Trang **Công việc định kỳ** là nơi bạn **lập, giao, theo dõi và chốt các đầu việc lặp theo kỳ** (Ngày, Tuần, Tháng, Năm): ai phụ trách, kỳ hạn bao giờ, đang ở trạng thái nào, đã xong bao nhiêu mục. Vào từ mục **Công việc định kỳ** ở menu bên trái.

Mỗi công việc là **một kỳ cụ thể**, do người dùng **tự tạo từng kỳ** (hệ thống không tự sinh việc cho kỳ sau). Các nút trên trang hiện theo quyền của bạn.

## Loại kỳ và Trạng thái

**Loại kỳ** có 4 giá trị cố định, mỗi loại một màu:

```az-demo
period-type-tags
```

Khi tạo việc, bạn **tự chọn khoảng thời gian của kỳ** (từ ngày nào đến ngày nào). Hệ thống không tự suy ra đầu/cuối tuần, tháng, năm. **Ngày cuối kỳ chính là hạn chót**: đúng ngày cuối kỳ thì chưa tính quá hạn.

**Trạng thái** do Admin cấu hình ở **Quản lý Trạng thái** (tên và màu có thể khác ví dụ dưới đây). Bỏ trống khi tạo thì dùng mặc định "To-Do".

```az-demo
task-status-tags
```

Trạng thái có mã hệ thống **in_review** ("Xem xét") được tính là *đã xong phần việc*: việc ở trạng thái này không bị coi là quá hạn. Mã **done** cũng được tính như vậy nếu Admin có thêm. Xem [Quản lý Trạng thái công việc](/huong-dan/trang-thai-cong-viec) để biết 5 trạng thái có sẵn và ý nghĩa từng công tắc.

## Màn hình gồm những gì

1. **Bộ lọc**: tìm theo tiêu đề, Loại kỳ, Trạng thái, nút **Của tôi** (việc bạn phụ trách chính hoặc phụ), Phụ trách chính, Phụ trách phụ, Phòng ban, khoảng ngày (Từ ngày, Đến ngày) và các nút nhanh **Hôm nay, Tuần này, Tuần trước, Tháng này, Tháng trước** (tuần bắt đầu từ Thứ Hai).
2. **Chuyển kiểu xem**: **Bảng**, **Xem theo Ngày** (mặc định), **Kanban**, **Lịch tháng**, và **Thùng rác** (chỉ người có quyền quản lý Thùng rác).
3. **Nút trên đầu trang**: **Tạo Công việc mới** (cần quyền Tạo) và **Quản lý Trạng thái** (cần quyền xem Trạng thái công việc).
4. Công tắc **Nút thao tác gọn (chỉ icon)** thu các nút thành biểu tượng, rê chuột để xem tên.

### Xem theo Ngày

Việc được gộp theo từng ngày, mặc định mở đúng hôm nay (hoặc ngày gần nhất có việc). Đây là kiểu dễ nhất để biết hôm nay phải làm gì. Mỗi ngày là một bảng gom theo người phụ trách chính, gồm các cột Tên, Nội dung công việc, Tiến độ, **Link sản phẩm** (chỉ có nội dung khi việc đó đã nhập link), Ghi chú, Ngày thực hiện, Deadline, Tình trạng và Thao tác.

```az-demo
task-agenda
```

### Kanban

Mỗi cột là một Trạng thái. **Kéo thả** thẻ sang cột khác để đổi trạng thái, nhưng chỉ khi bạn có quyền Sửa và việc **không bị khoá** (hoặc bạn có quyền sửa việc đang khoá). Thẻ có checklist xong 100% tự thu gọn thành 1-2 dòng để cột đỡ dài. Mẫu dưới đây là bản tĩnh, không kéo được.

```az-demo
task-kanban
```

### Lịch tháng

Mỗi ô ngày hiện các việc có kỳ hạn **phủ ngày đó**. Việc Tuần, Tháng, Năm sẽ xuất hiện lặp lại ở mọi ngày trong kỳ. Rê chuột vào tên việc để xem chi tiết.

```az-demo
task-calendar
```

## Bạn làm việc với những công việc nào

Danh sách chỉ gồm việc **trong phạm vi quyền Xem** của bạn:

| Bạn là | Danh sách gồm |
|---|---|
| **Admin, Assistant** | **Tất cả** công việc. |
| **Manager** | Công việc thuộc **phòng ban bạn quản lý**. Khác trang Khách hàng: **không cộng thêm** việc riêng của bạn nếu việc đó thuộc phòng ban khác. |
| **Employee** (Sale, Content, Media...) | Việc **bạn tạo**, việc bạn là **Phụ trách chính**, hoặc việc bạn được thêm làm **Phụ trách phụ**. |

Đó là cấu hình mặc định; Admin có thể đổi ở trang **Phân quyền**. Bấm các nút **Xem với tư cách** để so sánh danh sách và nút thao tác theo từng nhóm:

```az-demo
task-by-viewer persona=manager
```

## Những việc thường làm

### 1. Tạo công việc cho một kỳ

1. Bấm **Tạo Công việc mới**.
2. Nhập **Tiêu đề**, chọn **Loại kỳ** và **Khoảng thời gian của kỳ**, chọn **Người phụ trách chính** (bắt buộc).
3. Điền thêm nếu cần: **Mô tả**, **Phòng ban** (để trống thì tự theo người phụ trách), **Trạng thái**, **Màu Task**, **Ghi chú**, **Link sản phẩm** (không bắt buộc, chỉ nhận link bắt đầu bằng http:// hoặc https://; xoá trắng để bỏ link), **Khách hàng liên quan** (cần quyền gắn Khách hàng), **Phụ trách phụ**: chọn người rồi bấm **Gán**.
4. Bấm **OK** để lưu.

Mẫu dưới đây là bản tĩnh của modal tạo việc, dữ liệu giả, bấm thử không lưu gì:

```az-demo
task-create-modal
```

Ô có dấu sao đỏ là bắt buộc. Muốn làm tiếp kỳ sau, bạn tạo một công việc mới cho kỳ đó.

**Checklist và liên kết việc cha - con không nằm trong modal tạo.** Hai phần này làm **sau khi việc đã được tạo**, bằng nút **Checklist** và **Liên kết** trên dòng việc (xem mục 3 và 4 bên dưới).

### 2. Phụ trách chính và Phụ trách phụ

Mỗi việc có **một** Phụ trách chính và có thể có nhiều Phụ trách phụ. Phụ trách phụ **thấy và sửa được** việc, nhưng **không được xoá** (khi quyền Xoá của bạn ở phạm vi "Chỉ của mình").

Một người không thể vừa là Phụ trách chính vừa là Phụ trách phụ của cùng một việc: chọn một Phụ trách phụ làm Phụ trách chính thì người đó **tự được gỡ** khỏi danh sách Phụ trách phụ.

```az-demo
task-assignees
```

### 3. Checklist trong một việc

Bấm **Checklist** để chia việc thành các mục nhỏ, tick khi xong, sửa nội dung, xoá hoặc đổi thứ tự (nút Lên/Xuống). Nút hiện kèm tiến độ **đã xong/tổng số** và đổi màu: **đỏ** khi dưới một nửa, **vàng** từ một nửa, **xanh** khi xong đủ. Xem checklist chỉ cần quyền Xem; thêm/tick/sửa cần quyền Sửa. Phần "Task con liên kết" trong modal chỉ để xem: việc con tự được tính xong theo trạng thái thật của nó.

```az-demo
task-checklist
```

### 4. Liên kết việc cha - con

Nút **Liên kết** (trên dòng việc) mở modal **Liên kết & Tiến độ**. Ở đó bạn nối việc với **việc cha** (kỳ hạn lớn hơn, ví dụ việc Tuần thuộc việc Tháng) và **việc con**, đồng thời xem **% hoàn thành** gộp từ các việc con trực tiếp.

1. Bấm **Liên kết** trên dòng việc.
2. Ở phần **Công việc cha** hoặc **Công việc con**, chọn việc trong ô tìm, rồi bấm **Gán**. Dùng nút lọc kỳ cạnh ô chọn để thu hẹp danh sách theo khoảng ngày.
3. Muốn gỡ, bấm biểu tượng thùng rác cạnh việc rồi xác nhận **Gỡ liên kết**.

```az-demo
task-links
```

Hệ thống kiểm tra lại thứ bậc kỳ hạn và chặn liên kết vòng tròn. Gắn/gỡ liên kết cần quyền Sửa.

### 5. Gắn Khách hàng vào việc

Khi tạo/sửa việc, người có quyền **gắn Khách hàng** (mặc định Admin và Assistant) chọn khách liên quan. Nút **Khách hàng (N)** trên dòng việc mở danh sách khách đó; nút chỉ hiện khi việc **có khách liên kết** và bạn **được xem Khách hàng**. Bạn chỉ thấy các khách thuộc phạm vi xem Khách hàng của mình.

### 6. Khoá và Mở khoá

Khoá là **thuộc tính của công việc** (không phải một Trạng thái). Việc đang khoá chỉ người có quyền **Sửa khi đang khoá** (mặc định chỉ Admin) mới sửa được, kể cả đổi trạng thái, liên kết, khách, phụ trách phụ, checklist. Có 2 kiểu khoá:

- **Khoá thủ công**: người có quyền Duyệt (Admin, Assistant, Manager trong phòng ban mình) bấm **Khoá**, có thể ghi chú lý do (không bắt buộc). Bấm **Mở khoá** để mở lại bất cứ lúc nào.
- **Khoá tự động**: việc **chưa xong** mà **quá hạn kỳ hơn 7 ngày** (ân hạn) bị hệ thống khoá, ghi chú "Tự động khoá...". Nếu kéo dài kỳ tới hôm nay hoặc tương lai thì khoá tự động tự mở; khoá thủ công thì giữ nguyên.

Nút **Sửa** của việc đang khoá vẫn hiện nhưng **bị mờ** nếu bạn thiếu quyền, rê chuột để xem lý do. Bấm đổi tình huống để so sánh nút theo từng vai trò:

```az-demo
task-actions-by-viewer scenario=locked-manual
```

### 7. Quá hạn

Việc **đã qua hạn kỳ mà chưa xong** được tính là quá hạn. Người có quyền Duyệt có nút **Đánh dấu quá hạn** (chỉ khi còn trong 7 ngày ân hạn) và **Gỡ quá hạn** (khi đã đánh dấu nhầm hoặc việc được kéo dài kỳ). Hệ thống cũng tự đánh dấu việc quá hạn và tự khoá khi hết ân hạn (qua tác vụ định kỳ chạy nền, nên có thể chậm hơn một chút so với lúc hết hạn).

Khi việc bị đánh dấu quá hạn (bằng tay hoặc tự động) hay bị tự khoá, **người phụ trách chính, phụ và người giám sát** nhận thông báo. Đợt tự động gộp thành 1 thông báo cho mỗi người, ví dụ "Hệ thống đánh dấu 3 công việc của bạn là quá hạn". Bấm vào sẽ mở danh sách Công việc đã bật sẵn lọc **Quá hạn**.

**Nhắc sắp đến hạn.** Việc chưa xong được nhắc **1 lần** trước hạn (người phụ trách chính, phụ và người giám sát):

| Loại kỳ | Ngày nhắc |
|---|---|
| Ngày | Đúng ngày đó (việc kéo dài nhiều ngày: ngày giữa kỳ) |
| Tuần | Trước hạn 1 ngày |
| Tháng | Trước hạn 3 ngày |
| Năm | Trước hạn 7 ngày |

Nếu ngày nhắc rơi vào **Thứ 7 hoặc Chủ nhật** thì nhắc sớm vào **Thứ 6** trước đó (ví dụ việc Tuần từ Thứ 2 đến Chủ nhật được nhắc vào Thứ 6). Nhắc gửi vào buổi chiều ngày làm việc; nếu hôm đó hệ thống lỡ chưa chạy thì lần chạy sau vẫn nhắc bù, miễn việc chưa hết hạn.

**Vừa hết hạn mà chưa xong.** Sáng ngày làm việc kế tiếp sau hạn chót (khoảng 9 giờ), người phụ trách và **người giám sát** nhận thông báo "công việc X đã hết hạn (hạn dd/mm/yyyy) mà chưa hoàn thành", không phải đợi tới lúc việc bị đánh dấu quá hạn. Mỗi kỳ hạn chỉ báo 1 lần; nếu việc được kéo dài kỳ rồi lại trễ thì báo lại.

### 8. Xem Lịch sử của một việc

Bấm **Lịch sử** trên dòng việc để xem ai đã làm gì, lúc nào; mở từng dòng để xem giá trị **trước và sau** khi thay đổi. Chỉ xem, không sửa được.

```az-demo
task-audit-row
```

Trang tổng hợp lịch sử của mọi việc nằm ở mục **Lịch sử Công việc** (cần quyền riêng).

### 9. Xoá công việc và Thùng rác

Nút **Xoá** chỉ hiện khi bạn có quyền Xoá (mặc định chỉ Admin). Nếu quyền Xoá của bạn ở phạm vi **Chỉ của mình**, nút chỉ hiện ở việc bạn tạo hoặc bạn là Phụ trách chính. Xoá là **xoá mềm**: việc chuyển vào tab **Thùng rác**. Người có quyền quản lý Thùng rác (mặc định chỉ Admin) có thể **khôi phục** việc, **xoá vĩnh viễn** các việc đã chọn hoặc **dọn sạch** Thùng rác (không thể lấy lại).

## Bảng quyền tóm tắt (mặc định)

| Việc | Admin | Assistant | Manager | Employee |
|---|---|---|---|---|
| Xem, Tạo, Sửa | Tất cả | Tất cả | Phòng ban mình quản lý | Việc của mình |
| Khoá / Mở khoá / Quá hạn (Duyệt) | Tất cả | Tất cả | Phòng ban mình quản lý | Không |
| Sửa khi đang khoá | Có | Không | Không | Không |
| Gắn Khách hàng | Có | Có | Không | Không |
| Xoá | Có | Không | Không | Không |
| Thùng rác | Có | Không | Không | Không |

Admin có thể đổi các quyền này ở trang **Phân quyền**, nên bảng của bạn có thể khác.

## Lưu ý

- Không thấy trang này nghĩa là vai trò của bạn **không có quyền Xem Công việc**; liên hệ Admin nếu cần.
- Việc đã **xong phần việc** (mã in_review, hoặc done nếu có) không bị coi là quá hạn và không bị khoá tự động.
- Mọi thay đổi quan trọng (đổi trạng thái, đổi người phụ trách, khoá, liên kết, checklist...) đều được ghi vào **Lịch sử** của việc.
