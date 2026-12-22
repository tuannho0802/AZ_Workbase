---
title: Nhật ký hệ thống
slug: nhat-ky-he-thong
sortOrder: 150
published: false
roles: []
positions: []
departments: []
permissions: [audit.view]
---

## Trang này để làm gì

Trang **Nhật ký hệ thống** ghi lại **ai đã làm gì, lúc nào** trên hệ thống: sửa khách hàng, chia data, đổi quyền, duyệt nghỉ phép, xoá dữ liệu... Dùng để tra cứu khi cần biết ai đã thay đổi một thông tin, hoặc kiểm tra một thao tác có thật sự xảy ra hay không.

## Ai dùng được & thấy gì

Vào trang cần quyền **Xem nhật ký** (`audit.view`). Các việc dọn dẹp cần thêm **Quản lý nhật ký** (`audit.manage`).

| Việc | Cần quyền |
|---|---|
| Vào trang, xem tab **Danh sách nhật ký** và **Đăng nhập**, mở **Chi tiết** | `audit.view` |
| Tab **Theo dõi IP** và sửa quốc gia của IP | `users.manage` phạm vi **toàn hệ thống** (hoặc Admin) |
| Nút **Dọn dẹp theo thời gian**, ô chọn dòng + nút **Xóa đã chọn**, tab **Cài đặt dọn dẹp** | `audit.manage` |

Mặc định cả hai quyền được cấp cho Admin và Assistant; Admin có thể đổi ở trang **Phân quyền**. Nếu thiếu `audit.view`, mục menu bị ẩn và gõ thẳng đường dẫn sẽ đưa bạn về trang Khách hàng.

## Bắt đầu nhanh

1. Mở **Nhật ký hệ thống**. Nhật ký được gom theo **tuần**, mở một tuần để xem các dòng.
2. Dùng thanh bộ lọc phía trên (người thực hiện, loại hành động, đối tượng, khoảng ngày). Danh sách lọc lại ngay khi bạn chọn và quay về trang 1.
3. Bấm biểu tượng **Chi tiết** (chữ i) ở cuối dòng để xem dữ liệu **trước và sau** khi thay đổi.

## Giải thích từng cột / nút / bộ lọc

### Cách đọc một dòng

```az-demo
audit-row kind=customer
```

- **Thời gian**: giờ:phút:giây ở trên, ngày/tháng/năm ở dưới.
- **Người thực hiện**: tên người làm và nhãn vai trò của họ.
- **Hành động**: nhãn có màu mô tả việc đã làm (ví dụ **Sửa khách hàng**, **Sửa quyền của Role**, **Admin dọn dẹp nhật ký**).
- **Đối tượng**: loại dữ liệu bị tác động (chữ nhỏ viết hoa, ví dụ KHÁCH HÀNG, ROLE / PHÂN QUYỀN) và tên cụ thể. Với khách hàng, bấm tên để mở khách hàng đó; nhãn **Đã xóa** hoặc dòng "(Khách hàng đã xóa)" nghĩa là khách hàng đã vào thùng rác hoặc bị xoá.
- **Chi tiết**: mở ngăn **Chi tiết hành động** gồm phần **Ngữ cảnh** (khách hàng, hành động, đối tượng, thời gian) và **Dữ liệu thay đổi**.

```az-demo
audit-row kind=role
```

### Bộ lọc

```az-demo
audit-filters tab=main
```

- **Người thực hiện...**: chọn chính xác một nhân viên từ danh sách (gõ tên hoặc email để tìm).
- **Tìm tên khách hàng...**: gõ tay tên khách hàng; danh sách tự lọc khi bạn ngừng gõ khoảng nửa giây (hoặc nhấn Enter).
- **Loại hành động**: chọn theo 2 cấp **Nhóm → Hành động** (Khách hàng & Data, Nhân viên & Tài khoản, Phân quyền, Chấm công, Nghỉ phép...). Có thể gõ để tìm cả tên nhóm lẫn tên hành động.
- **Đối tượng**: lọc theo loại dữ liệu (Khách hàng, Nhân viên, Role / Phân quyền, Phòng ban, Vị trí...).
- **Khoảng ngày** và nút **Lọc** (tải lại theo bộ lọc hiện tại). Nút mũi tên tròn đặt lại bộ lọc.

### Tab Đăng nhập

Log đăng nhập được tách riêng để không làm rối danh sách chính (tab **Danh sách nhật ký** không hiện lượt đăng nhập). Tab **Đăng nhập** chỉ có lọc theo người đăng nhập và khoảng ngày, và chỉ tải khi bạn mở tab lần đầu. Cột **IP** hiện kèm **lá cờ quốc gia** của IP đó.

```az-demo
audit-filters tab=login
```

### Cờ quốc gia của IP

- Quốc gia được lấy từ thông tin Vercel gửi kèm mỗi yêu cầu, không tra cứu dịch vụ bên ngoài.
- **Nội bộ** (mạng LAN/localhost) hoặc **N/A** (chưa xác định được, ví dụ yêu cầu không đi qua Vercel) là bình thường, không phải lỗi.
- Người có quyền sửa (Admin hoặc `users.manage` phạm vi toàn hệ thống) bấm biểu tượng **bút chì** cạnh IP để gán tay quốc gia. Giá trị gán tay **không bị Vercel ghi đè**; xoá giá trị gán tay để quay về tự động.

### Tab Theo dõi IP (cần `users.manage` phạm vi toàn hệ thống)

Tab này thống kê **mỗi IP đã đăng nhập hoặc làm mới phiên bao nhiêu lần**: tổng lượt, thành công, thất bại, bị chặn, kết quả gần nhất, trạng thái (**Bình thường**, **Whitelist**, **Đang khoá**), lần đầu và gần nhất thấy IP. Lọc nhanh theo **Tất cả IP / Đang bị khoá / Trong whitelist**. Bấm **Chi tiết** để xem các lượt gần đây của IP đó (lọc theo kết quả). Dòng chi tiết có giới hạn số dòng mỗi IP mỗi giờ nên IP bị dò mật khẩu dồn dập không làm đầy bảng; bộ đếm tổng vẫn đúng.

### Dọn dẹp (cần `audit.manage`)

- **Dọn dẹp theo thời gian**: mở hộp thoại **Xóa nhật ký theo nhiều khoảng ngày**. Chọn một hoặc nhiều khoảng ngày (tối đa 20, bấm **Thêm khoảng ngày** để thêm), bấm **Xem trước** để thấy số dòng sẽ xoá của từng khoảng, rồi gõ **XÁC NHẬN** và bấm **Xóa**. Ngày hôm nay và tương lai không chọn được và không bao giờ bị xoá. **Sự kiện bảo mật** (đăng nhập sai, khoá tài khoản/IP...) mặc định **được giữ lại**; chỉ bị xoá nếu bạn tick **Bao gồm sự kiện bảo mật**.
- **Xóa đã chọn (N)**: tích các dòng ở danh sách rồi xoá, cũng phải gõ **XÁC NHẬN**. Mỗi lần xoá tối đa 1000 dòng. Nút chỉ hiện trên máy tính, khi đã chọn ít nhất một dòng.
- Tab **Cài đặt dọn dẹp**: khung **Dọn dẹp dữ liệu tự động (Retention)** dùng chung cho nhiều loại dữ liệu: **Nhật ký hành động (audit)**, **Lịch sử công việc định kỳ**, **Thông báo**, **Log chấm công** (chỉ Admin đổi được, tối thiểu 365 ngày), **Sự kiện bảo mật** và **Log theo dõi IP** (số ngày của hai loại này chỉnh ở trang [Hoạt động bảo mật](/huong-dan/hoat-dong-bao-mat)). Mỗi loại có công tắc bật/tắt riêng và số ngày lưu giữ (nhật ký hành động mặc định 90 ngày, nhận số nguyên từ 7 đến 3650). Chọn **Chu kỳ chạy** (14 ngày, 30 ngày hoặc tuỳ chỉnh 7 đến 90 ngày), bấm **Lưu cấu hình**. Nút **Chạy thử (chỉ đếm)** cho biết sẽ xoá bao nhiêu dòng mà chưa xoá gì; nút **Chạy ngay** (chỉ Admin) dọn ngay theo cấu hình đã lưu.

## Quy tắc & lưu ý nghiệp vụ

- Nhật ký chỉ **ghi lại**, không sửa được. Xoá nhật ký **không hoàn tác** được.
- Chính việc dọn dẹp cũng được ghi lại (ví dụ **Admin dọn dẹp nhật ký theo nhiều khoảng ngày**, **Admin xóa nhật ký hàng loạt**, **Cập nhật cấu hình dọn dẹp tự động (Retention)**), nên vẫn biết ai đã xoá.
- Nhật ký cũ có thể còn hành động đã bị gỡ khỏi hệ thống; khi đó nhãn hiển thị là tên suy ra từ mã hành động.
- **Tự động dọn dẹp có chạy thật** với những loại đang **bật** ở tab **Cài đặt dọn dẹp**: hệ thống kiểm tra mỗi ngày và chỉ dọn khi đến hạn theo **Chu kỳ chạy**; dòng **Lần chạy gần nhất** và **Lần chạy tiếp theo (dự kiến)** cho biết lịch. Loại nào đang **tắt** (mặc định tất cả đều tắt) thì không bao giờ bị tự xoá. Sự kiện bảo mật luôn được giữ khỏi đợt dọn nhật ký hành động và chỉ bị dọn khi bật riêng dòng **Sự kiện bảo mật**.

## Vì sao tôi không thấy …?

- Không thấy mục **Nhật ký hệ thống** ở menu: bạn thiếu `audit.view`.
- Không thấy nút **Dọn dẹp theo thời gian**, ô tích dòng hoặc tab **Cài đặt dọn dẹp**: bạn thiếu `audit.manage`. Không thấy nút **Chạy ngay**: nút này chỉ dành cho Admin.
- Không thấy tab **Theo dõi IP** hoặc nút bút chì cạnh IP: bạn thiếu `users.manage` phạm vi toàn hệ thống.
- Không thấy lượt đăng nhập trong danh sách chính: chúng nằm ở tab **Đăng nhập**.
- Không thấy một thao tác vừa làm: bấm nút làm mới ở thanh bộ lọc, kiểm tra khoảng ngày đang lọc, hoặc nhật ký đã bị dọn.

## Xem thêm

- [Phân quyền](/huong-dan/phan-quyen)
- [Thùng rác](/huong-dan/thung-rac)
