---
title: Khách hàng
slug: khach-hang
sortOrder: 10
published: true
roles: []
positions: []
departments: []
permissions: [customers.view]
---

## Trang này để làm gì

Trang **Khách hàng** là nơi bạn **xem, tìm, thêm, sửa và theo dõi khách hàng (data)**: ai phụ trách, đang ở trạng thái nào, đã nạp bao nhiêu, ghi chú gần nhất ra sao. Vào từ mục **Khách hàng** ở menu bên trái.

Các nút trên trang (Thêm, Nhập Excel, Xuất Excel, Gán cho Sales, Xoá...) hiện theo quyền của bạn.

## Màn hình gồm những gì

Từ trên xuống dưới có 4 vùng:

1. **Thẻ thống kê**: Tổng khách hàng, Khách mới, Chốt thành công, Tổng nạp, Đã rút, Nạp thực. Các thẻ (trừ Tổng khách hàng) tính theo **Giai đoạn thống kê** chọn ở đầu trang, mặc định là **tháng hiện tại**.
2. **Bộ lọc & Tìm kiếm**: thu hẹp danh sách theo tên, số điện thoại, UTM, nguồn, trạng thái, khoảng ngày, **Nạp tiền** (Đã nạp / Chưa nạp)... Bộ lọc Nạp tiền tính trên **toàn bộ lịch sử nạp**: "Đã nạp" là khách có ít nhất 1 phiếu nạp ở bất kỳ thời điểm nào, nên có thể khác cột "Nạp tiền" (chỉ cộng trong khung ngày).
3. **Thanh nút**: **Làm mới**, **Thêm khách hàng**, **Nhập Excel**, **Xuất Excel**, **Gán cho Sales**.
4. **Bảng khách hàng**: bấm vào **một dòng** để mở **chi tiết** ở khung bên phải. Mặc định khách có **Ngày nhập mới nhất** xếp trên cùng.

## Bạn làm việc với những khách nào

Phạm vi khách hiển thị phụ thuộc vai trò của bạn:

| Bạn là | Danh sách gồm |
|---|---|
| **Admin, Assistant** | **Tất cả** khách hàng. |
| **Manager** | Khách thuộc **phòng ban bạn quản lý**, cộng khách của chính bạn. |
| **Sale, Content, Media** và nhân viên khác (Employee) | **Khách của mình**: khách bạn tạo, khách bạn là Sales chính, khách bạn là Marketing phụ trách, hoặc khách được chia cho bạn. |

Bấm các nút ở **Xem với tư cách** để so sánh bảng theo từng nhóm:

```az-demo
customer-table-by-viewer persona=manager
```

## Những việc thường làm

### 1. Tìm một khách

1. Gõ tên, số điện thoại hoặc UTM vào ô **Tìm kiếm**.
2. Muốn lọc kỹ hơn, chọn thêm **Nguồn**, **Trạng thái**, **UTM**, **Người nhập Data**, nhóm đã tham gia, hoặc khoảng ngày.
3. Muốn bỏ lọc, bỏ chọn từng ô. Ô để trống nghĩa là **không lọc** theo tiêu chí đó.

Khi lọc theo ngày, hãy chọn **cả Từ ngày và Đến ngày** thì bộ lọc mới áp dụng.

### 2. Thêm khách mới

1. Bấm **Thêm khách hàng**.
2. Điền **Họ tên**, **Nguồn**, **Ngày nhập data** (bắt buộc). Các ô còn lại điền nếu có.
3. Bấm **Thêm khách hàng** ở cuối form để lưu.

```az-demo
customer-form
```

Quy tắc khi điền:

- **Ngày nhập data** không được lớn hơn hôm nay.
- **Số điện thoại** không bắt buộc, nhưng nếu nhập phải là số Việt Nam (đầu 09, 08, 07, 03 hoặc 05, đủ 10 số). **Email** nếu nhập phải đúng định dạng.
- **Sales phụ trách / Marketing phụ trách:** nếu bạn thuộc nhóm phụ trách tương ứng, hệ thống **tự điền chính bạn**.
- Nếu SĐT hoặc Email **đã có** trong hệ thống, hộp thoại **"Phát hiện dữ liệu có thể bị trùng"** cho biết ai đã thêm. Bạn **vẫn có thể bấm Vẫn tạo**.

### 3. Xem và sửa chi tiết một khách

Bấm vào dòng khách. Khung chi tiết có các tab:

| Tab | Dùng để |
|---|---|
| **Chi tiết** | Xem toàn bộ thông tin. Bấm **Chỉnh sửa** rồi **Lưu thay đổi**. |
| **Ghi chú** | Thêm ghi chú mới (chọn loại, bật 🔥 nếu quan trọng), sửa hoặc xoá ghi chú. |
| **Nạp tiền** | Ghi nhận phiếu nạp mới (số tiền, ngày nạp, sàn, ghi chú) bằng nút **Xác nhận nạp tiền**, và xem **5 giao dịch gần nhất**. Cần quyền sửa khách hàng để nạp; nút Xoá phiếu hiện theo quyền của bạn. |
| **Rút tiền** | Xem, thêm phiếu rút tiền của khách (số tiền, ngày rút, sàn, ghi chú). Phiếu đã tạo chỉ sửa được **ghi chú**; muốn đổi số tiền thì xoá rồi tạo lại. Nút Thêm/Xoá hiện theo quyền của bạn. |

Về phiếu **nạp** và **rút**: số tiền nhận tối đa 2 chữ số thập phân. Lỡ bấm xác nhận hai lần, hoặc cùng một người gửi lại **phiếu giống hệt** (cùng khách, số tiền, ngày, sàn, ghi chú) trong vòng **10 giây**, hệ thống chỉ ghi **một** phiếu. Nếu thật sự cần hai phiếu giống nhau, chờ quá 10 giây rồi tạo phiếu thứ hai.
| **Chia data** | Xem ai đang được chia khách này; gán thêm, sửa hoặc **Thu hồi** lượt gán. |
| **Nhóm** | Bật/tắt khách đã tham gia nhóm nào. |
| **Lịch sử cập nhật** | Xem mọi thao tác trên khách này lấy từ Nhật ký hệ thống: sửa thông tin, ghi chú, nạp / rút tiền, chia data, nhóm. Mỗi dòng ghi **ai làm**, **lúc nào** và các trường đã đổi; bấm **Xem chi tiết** để thấy dữ liệu trước / sau. Lọc theo **Người thực hiện** hoặc **Loại thao tác**. |

Về tab **Lịch sử cập nhật**:

- Ai xem được khách thì xem được lịch sử của khách đó. Quản trị viên có thể ẩn riêng tab này theo Vị trí (trang Vị trí).
- Phần nào đang bị ẩn với bạn (ví dụ tab Nạp tiền, cột Sales phụ trách) thì lịch sử cũng không hiện phần đó.
- Thao tác trên ghi chú / phiếu nạp / phiếu rút vẫn còn trong lịch sử kể cả khi ghi chú, phiếu đó đã bị xoá.

### 4. Đổi trạng thái nhanh

Cột **Trạng thái** là ô chọn: **bấm đổi ngay trên bảng**, không cần mở form.

Đổi cho nhiều khách cùng lúc: tick chọn các dòng rồi bấm **Đổi trạng thái (số dòng)** (trên màn hình nhỏ hơn nút ghi **Đổi status**), chọn trạng thái và bấm **Đổi trạng thái**. Làm xong có thể **Hoàn tác** trong 5 phút, xem mục 9.

### 5. Chia data cho Sales

1. Tick chọn các dòng khách trong bảng (chức năng này dùng trên máy tính).
2. Bấm **Gán cho Sales (số dòng)**.
3. Chọn một hoặc nhiều Sales ở ô **Chọn Sales nhận data**, có thể ghi **Lý do**, rồi bấm **Xác nhận gán**.

Cần nhớ:

- Chọn nhiều Sales thì **mỗi khách được gán cho tất cả** những người đó (chia sẻ, không chia đều).
- Khách **chưa có Sales chính**: **người đầu tiên trong danh sách chọn** thành Sales chính. Khách đã có Sales chính: người mới thành **Sales phụ**.
- Bạn gán được khách trong phạm vi quyền **chia data** của bạn:
  - *Tất cả*: mọi khách.
  - *Phòng ban*: khách thuộc phòng ban bạn quản lý.
  - *Của tôi*: khách bạn là Sales chính, hoặc khách bạn tạo mà chưa ai nhận.
- Khách nằm ngoài phạm vi sẽ báo lỗi riêng cho từng khách; các khách hợp lệ vẫn được gán.
- Gán nhầm thì bấm **Hoàn tác** trong thông báo vừa hiện, trong vòng 5 phút (xem mục 9).

Ngoài ra có trang riêng cho việc chia data: **Chia Data** ở menu.

### 6. Nhập khách từ Excel

1. Bấm **Nhập Excel**.
2. Bấm **Tải file mẫu (.xlsx)** và điền theo mẫu. Hai cột **Họ và tên** (Bắt buộc) và **Số điện thoại** là Tuỳ chọn.
3. Kéo thả file vào ô (hoặc bấm để chọn). Nhận file **.xlsx** hoặc **.csv (UTF-8)**, tối đa **5MB và 1000 dòng**.
4. Bấm **Nhập dữ liệu**.

Quy tắc khi nhập:

- Mỗi khách nhập vào có **Sales chính là chính bạn** và thuộc phòng ban của bạn.
- Dòng bị **từ chối** nếu: họ tên trống; SĐT trống hoặc sai định dạng; SĐT **đã có trong hệ thống** (tính cả khách đang nằm trong Thùng rác); SĐT trùng ngay trong file; ngày nhập lớn hơn hôm nay.
- Nguồn không có trong danh mục sẽ chuyển thành **Other**; trạng thái không hợp lệ sẽ thành **pending**. Ngày ghi dạng `dd/mm/yyyy`.
- Xong sẽ báo số khách nhập thành công và số dòng bỏ qua. Dòng lỗi hiện thành bảng **Dòng / Họ và tên / SĐT / Lý do bị từ chối** để bạn sửa lại file.
- Các dòng hợp lệ **đã được nhập** ngay lần đó, nên hộp thoại tự bỏ file đã chọn và nút **Nhập dữ liệu** khoá lại. Muốn nhập tiếp các dòng lỗi, hãy tạo file **chỉ gồm những dòng đã sửa** rồi chọn lại; chọn lại nguyên file cũ thì các dòng đã nhập sẽ bị từ chối vì SĐT đã có.

> Khác với form thêm tay: **nhập Excel bắt buộc có SĐT**.

### 7. Xuất Excel

Bấm **Xuất Excel**, chọn bộ lọc cho file xuất ra (để trống = xuất toàn bộ khách bạn xem được) rồi bấm **Xuất Excel** trong hộp thoại.

### 8. Xoá khách

Người có quyền **Xoá khách hàng** (mặc định là Admin) có cột **Thao tác** với nút Xoá. Bấm Xoá và xác nhận. Khách bị xoá được đưa vào **Thùng rác** (xoá mềm), chưa mất hẳn.

```az-demo
row-actions
```

### 9. Hoàn tác thao tác hàng loạt (trong 5 phút)

Sau khi **Đổi trạng thái** hoặc **Gán cho Sales** cho nhiều khách, thông báo thành công có nút **Hoàn tác** kèm đồng hồ đếm ngược, ví dụ *Đã cập nhật 12 khách hàng — Hoàn tác (còn 4:58)*.

- Bấm **Hoàn tác** thì các khách được trả về đúng như **trước** thao tác: trạng thái cũ, hoặc Sales chính và Sales phụ cũ.
- Chỉ **người vừa làm thao tác** (hoặc Admin) hoàn tác được. Nút chỉ nằm trong thông báo này nên nếu tải lại trang hoặc hết 5 phút thì không còn cách hoàn tác.
- Khách **bị bỏ qua** nếu đã được sửa sau thao tác (để không ghi đè thay đổi của người khác), đã vào **Thùng rác** hoặc không còn tồn tại. Kết quả hiện dạng *Đã hoàn tác X khách hàng; bỏ qua Y ...* kèm lý do của khách đầu tiên bị bỏ qua.
- Một thao tác chỉ hoàn tác **một lần**. Bấm lại sẽ báo thao tác đã được hoàn tác.
- Việc hoàn tác được ghi vào **Nhật ký hệ thống**.
- Chỉ áp dụng cho **đổi trạng thái hàng loạt** và **gán Sales** (kể cả gán thêm Sales trong tab **Chia data** của chi tiết khách). Xoá khách, nhập Excel và gỡ UTM hàng loạt **không** có hoàn tác.

## Giải thích các cột của bảng

Mẫu dưới là bảng với dữ liệu giả. Bạn có thể kéo thanh cuộn sang ngang để xem đủ cột.

```az-demo
customer-table
```

| Cột | Ý nghĩa |
|---|---|
| **STT** | Số thứ tự trong trang đang xem. |
| **Ngày nhập** | Ngày nhập data. Bấm tiêu đề cột để sắp xếp. |
| **Họ và tên** | Tên khách. Rê chuột vào biểu tượng **ⓘ** để xem **Tạo bởi** (ai, lúc nào) và **Sửa cuối**. |
| **SĐT** | Số điện thoại. Để trống thì hiện chữ mờ "Chưa có SDT". |
| **Nguồn** | Nguồn khách (Facebook, TikTok...), hiện bằng tag màu. |
| **UTM** | Tag UTM của khách. |
| **Sales (Chính + Phụ)** | Sales chính và Sales được chia (xem mục dưới). |
| **Marketing** | Người Marketing phụ trách. Chưa có thì hiện "Chưa gán". |
| **Trạng thái** | Trạng thái của khách (bấm đổi nhanh được). |
| **Đã joined nhóm** | Các nhóm khách đã tham gia; nhóm thứ hai trở đi gộp thành `+N` (rê chuột xem tên). Chưa tham gia: "Chưa join". |
| **Nạp tiền** | Tổng tiền nạp (USD) trong khoảng ngày ghi dưới tiêu đề cột. |
| **Ghi chú gần nhất** | Rê chuột để xem các ghi chú mới nhất. Ô **Ghi chú gần nhất** trên thanh công cụ chọn hiện 3 hoặc 5 ghi chú. |
| **Thao tác** | Nút **Xoá** (dành cho người có quyền Xoá khách hàng). |

Có thể bấm tiêu đề để sắp xếp theo: **Ngày nhập**, **Họ và tên**, **SĐT**, **Trạng thái**, **Nạp tiền**.

> Bảng không có nút Xem/Sửa/Chia sẻ trên từng dòng. Muốn xem hoặc sửa, bấm vào dòng; muốn chia data, tick dòng rồi **Gán cho Sales**.

### Sales chính, Sales phụ, Marketing

- **Sales chính:** người chịu trách nhiệm chính của khách, hiện bằng **tag xanh dương**.
- **Sales phụ (được chia):** những người được chia thêm để hỗ trợ, gộp thành tag **`+N`**; rê chuột để xem tên.
- **Marketing phụ trách:** tag màu tím, tách riêng khỏi Sales.
- Chưa có ai: hiện chữ mờ **Chưa gán**.

```az-demo
sales-assignment-cell
```

Ai xuất hiện trong ô chọn Sales/Marketing phụ trách do Admin cấu hình ở trang **Quản lý phụ trách**.

### Màu của trạng thái và nguồn

Tên và màu do Admin đặt ở **Quản lý Status khách** và **Quản lý nguồn**:

```az-demo
status-tags
```

```az-demo
source-tags
```

## Thẻ thống kê

- Đầu trang có dải **Giai đoạn thống kê** với các nút **Ngày / Tuần / Tháng / Năm** và ô chọn mốc. Mặc định là **tháng hiện tại**, tính **trọn tháng** (ví dụ 01/12/2026 → 31/12/2026), không phải 30 ngày gần nhất.
- Dải này và khối **Thống kê khách hàng theo giai đoạn** bên dưới dùng **chung một kỳ**: đổi ở chỗ nào thì cả hai cùng đổi, nên số trên thẻ luôn khớp với khối bên dưới.
- Dưới mỗi thẻ có dòng ghi khoảng ngày đang tính.
- **Tổng khách hàng**: toàn bộ khách trong phạm vi bạn được xem (không theo kỳ), ghi rõ "Toàn bộ thời gian".
- **Khách mới (kỳ)**: khách có **Ngày nhập** trong kỳ (= "Nhập mới" ở khối bên dưới). Bấm để xem danh sách, kèm 50 khách nhập gần nhất trước kỳ.
- **Chốt thành công (kỳ)**: khách **Đã chốt** có **Ngày chốt** trong kỳ (= "Đã chốt" ở khối bên dưới). Bấm để xem tab **Đã chốt trong kỳ** và **Nhập trong kỳ, chưa chốt**.
- **Tổng nạp / Đã rút / Nạp thực (kỳ, USD)**: tiền nạp / rút có ngày trong kỳ; **Nạp thực = Tổng nạp − Đã rút**, có thể âm (rút nhiều hơn nạp) và hiện màu đỏ. Bấm thẻ để mở danh sách phiếu nạp, phiếu rút, hoặc danh sách gộp nạp và rút; Modal mở sẵn đúng khoảng ngày của kỳ (đổi tiếp được trong Modal). Đã rút / Nạp thực tự ẩn khi quản trị viên ẩn phần Nạp/Rút tiền với bạn.
- Trong mọi danh sách mở từ thẻ (Khách mới, Chốt thành công, Tổng nạp, Đã rút, Nạp thực), **bấm tên khách** để mở khung **Chi tiết khách hàng** ngay trên danh sách; đóng khung chi tiết là quay lại danh sách đang xem.
- Các thẻ **không chạy theo bộ lọc của bảng** (Sales, Nguồn, Từ ngày...), để luôn khớp với khối thống kê.
- Đầu khung chi tiết của từng khách cũng có 3 chỉ số **Tổng nạp / Đã rút / Nạp thực** tính trên **toàn bộ thời gian**.
- Số liệu luôn tính theo phạm vi khách của bạn, nên mỗi người có thể thấy con số khác nhau.

## Trên điện thoại

Bộ lọc thu trong mục **Bộ lọc & Tìm kiếm** và danh sách hiện dạng **thẻ** thay vì bảng. Chia data bằng **Gán cho Sales** dùng trên máy tính.

## Xem thêm

- [Bắt đầu sử dụng AZWorkbase](/huong-dan/bat-dau)
- [Hướng dẫn đọc bài](/huong-dan/huong-dan-su-dung)
