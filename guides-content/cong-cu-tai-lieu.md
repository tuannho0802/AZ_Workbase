---
title: Công cụ tài liệu
slug: cong-cu-tai-lieu
sortOrder: 45
published: true
roles: []
positions: []
departments: []
permissions: [document_tools.use]
---

## Trang này để làm gì

Trang **Công cụ tài liệu** gom các việc hay làm với giấy tờ văn phòng: gộp và tách PDF, xoay hoặc xoá trang, đánh số trang, chuyển ảnh sang PDF và ngược lại, lấy chữ từ PDF ra Word, in Word/Excel ra PDF, nhận dạng chữ trong ảnh chụp (OCR) và xoá thông tin ẩn trong PDF.

**File của bạn không rời khỏi máy.** Mọi thao tác chạy trong trình duyệt trên máy bạn. File không được tải lên AZ Workbase, không lưu vào hệ thống. Kết quả tải thẳng về thư mục Tải xuống của bạn. Đóng trang là dữ liệu biến mất.

## Ai dùng được

| Việc | Cần quyền | Mặc định |
|---|---|---|
| Mở trang và dùng mọi công cụ | `document_tools.use` | Mọi người |

Không có quyền thì mục này không hiện ở thanh bên, và mở thẳng đường dẫn sẽ được đưa về Trang chủ. Admin đổi ở trang [Phân quyền](/huong-dan/phan-quyen), nhóm quyền **Công cụ tài liệu**.

## Bắt đầu nhanh

1. Mở **Công cụ tài liệu** ở thanh bên trái (nếu bạn bật nhóm menu ở trang Cài đặt, mục này nằm trong nhóm **Công cụ**), hoặc nhấn **Ctrl + K** và gõ tên trang.
2. Bấm vào thẻ công cụ cần dùng.
3. Kéo thả file vào khung, hoặc bấm vào khung để chọn file.
4. Chọn tuỳ chọn, rồi bấm nút chạy (vd **Gộp & tải về**). File kết quả tự tải về máy.
5. Bấm **Tất cả công cụ** để quay lại danh sách.

Đang chạy mà muốn dừng thì bấm **Huỷ**. Đổi file hoặc rời trang giữa chừng cũng tự huỷ việc đang làm.

## Các công cụ

| Công cụ | Dùng để | Ghi chú |
|---|---|---|
| **Gộp PDF** | Ghép nhiều PDF và ảnh thành 1 file | Dùng mũi tên lên/xuống để sắp thứ tự |
| **Tách / trích trang PDF** | Lấy các trang cần, mỗi trang 1 file, hoặc chia đều N trang/file | Nhiều file kết quả được gom vào 1 file ZIP |
| **Xoay / xoá trang PDF** | Xoay trang bị ngược, xoá trang thừa | Không xoá được hết mọi trang |
| **Đánh số trang** | Thêm số trang vào góc trên hoặc dưới | Gõ `2-` để bỏ trang bìa |
| **Ảnh → PDF** | Gom ảnh chụp/scan thành 1 PDF | Ảnh chụp điện thoại tự xoay đúng chiều |
| **PDF → Ảnh** | Xuất từng trang thành JPG/PNG | Tối đa 200 trang mỗi lần |
| **PDF → Word / văn bản** | Lấy chữ ra file .docx hoặc .txt | Có nhãn **Thử nghiệm**. Chỉ lấy chữ, không giữ bảng/ảnh/bố cục |
| **Word → PDF** | Xem trước file .docx rồi lưu thành PDF | Dùng hộp thoại In của trình duyệt |
| **Excel / CSV → PDF** | In bảng tính ra PDF | Dùng hộp thoại In của trình duyệt |
| **Nhận dạng chữ (OCR)** | Đọc chữ từ ảnh chụp hoặc PDF scan | Tiếng Việt và tiếng Anh, tối đa 30 trang mỗi lượt |
| **Xem & xoá thông tin ẩn PDF** | Xem tác giả, phần mềm, ngày tạo ẩn trong PDF; xoá trước khi gửi ra ngoài | Nội dung trang giữ nguyên |

## Chọn trang

Ở các ô **Trang cần lấy**, **Trang cần xoay**... bạn gõ:
- `1-3, 5, 8-` nghĩa là trang 1 đến 3, trang 5, và từ trang 8 tới hết.
- `chẵn` hoặc `lẻ` để chọn trang chẵn/lẻ.
- Để trống nghĩa là tất cả các trang (riêng **Xoá trang** bắt buộc gõ trang cần xoá).

Khi trích trang, thứ tự bạn gõ là thứ tự trong file mới: gõ `3,1,2` để đưa trang 3 lên đầu.

## Lưu thành PDF từ Word và Excel

Hai công cụ **Word → PDF** và **Excel / CSV → PDF** mở hộp thoại **In** của trình duyệt:
1. Ở mục máy in, chọn **Lưu thành PDF** (Chrome/Edge ghi *Save as PDF*, Windows có *Microsoft Print to PDF*).
2. Bỏ chọn **Đầu trang và chân trang** để không in thêm ngày giờ và đường dẫn.
3. Bấm **Lưu** và chọn nơi lưu file.

Với Excel, chọn trang tính cần in, khổ **ngang** hoặc **dọc**, có **lặp dòng đầu mỗi trang** và **kẻ ô** hay không. Bảng lấy giá trị đã lưu trong file, không tính lại công thức, không giữ màu ô, biểu đồ, ảnh. Cột và dòng đang ẩn trong Excel không được in.

## Lần đầu dùng OCR và PDF → Ảnh

Một số công cụ cần tải thêm thành phần xử lý ở lần dùng đầu (cần mạng):
- **OCR**: khoảng 4 đến 7 MB (bộ nhận dạng và dữ liệu ngôn ngữ), sau đó trình duyệt lưu sẵn.
- **PDF → Ảnh**, **PDF → Word**, **OCR** với PDF: bộ đọc PDF khoảng 1,5 MB.

Phần tải về chỉ là phần mềm xử lý. File của bạn không gửi đi đâu.

## Quy tắc & lưu ý

- Mỗi file tối đa **50 MB**. Công cụ nhận nhiều file: tối đa 30 file, tổng 150 MB (OCR tổng 100 MB).
- File PDF có **mật khẩu** hoặc bị khoá chỉnh sửa không xử lý được. Mở file bằng trình xem PDF, chọn In rồi lưu thành PDF mới để có bản không khoá.
- File Word/Excel đời cũ (`.doc`, `.xls`) cần mở bằng Word/Excel rồi **Lưu thành** `.docx`/`.xlsx` trước.
- **OCR** đọc tốt ảnh rõ, thẳng, chữ in. Chữ viết tay, ảnh mờ hoặc nghiêng sẽ sai nhiều. Luôn đọc lại và sửa trong ô kết quả trước khi tải về.
- **PDF → Word** chỉ lấy chữ và ngắt đoạn. PDF scan (ảnh chụp) không có chữ, cần dùng **OCR**.
- Máy yếu hoặc điện thoại xử lý file lớn sẽ chậm. Nên dùng máy tính với file nhiều trang.

## Vì sao tôi không thấy …?

- **Không thấy mục Công cụ tài liệu**: role của bạn chưa có quyền `document_tools.use`. Nhờ Admin bật ở trang Phân quyền.
- **Bấm Lưu thành PDF không thấy gì**: trình duyệt chặn cửa sổ in. Thử lại, hoặc dùng Chrome/Edge bản mới.
- **OCR báo không tải được thành phần xử lý**: máy chưa có mạng hoặc mạng công ty chặn trang `cdn.jsdelivr.net`. Nhờ bộ phận IT mở trang này.

## Xem thêm

- [Phân quyền](/huong-dan/phan-quyen)
- [Hướng dẫn sử dụng](/huong-dan/huong-dan-su-dung)
