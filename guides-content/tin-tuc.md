---
title: Tin tức thị trường
slug: tin-tuc
sortOrder: 5
published: true
roles: []
positions: []
departments: []
permissions: [market_news.view]
---

## Trang này để làm gì

Trang **Tin tức thị trường** gom 3 thứ hay xem khi theo dõi vàng và ngoại hối vào một chỗ:
- **Tin tức** tiếng Việt từ Investing.com,
- **Lịch kinh tế** của Forex Factory,
- **Biểu đồ** giá các mã hay dùng như XAUUSD.

Mục này nằm ngay dưới **Trang chủ** ở thanh bên trái.

## Ai dùng được

| Việc | Cần quyền | Mặc định |
|---|---|---|
| Xem tin, lịch kinh tế, biểu đồ | `market_news.view` | Mọi người, **trừ phòng ban Media** |
| Bấm **Đồng bộ ngay** | `market_news.sync` | Chỉ Admin |

Không có quyền xem thì mục này không hiện ở thanh bên, và mở thẳng đường dẫn sẽ được đưa về Trang chủ. Admin đổi lại ở trang [Phân quyền](/huong-dan/phan-quyen), nhóm quyền **Tin tức thị trường**. Phòng Media bị chặn bằng override phòng ban; nếu tạo thêm phòng Media mới thì Admin tự thêm override cho phòng đó.

## Tin tức tự cập nhật thế nào

- Hệ thống tự lấy tin **mỗi 3 tiếng**, và chạy thêm một lượt lúc **06:00 sáng** mỗi ngày. Lượt buổi sáng cũng dọn tin cũ hơn 60 ngày.
- Khi bạn mở trang mà tin đã cũ hơn 3 tiếng, hệ thống tự lấy tin mới ở chế độ chạy nền. Lúc đó trang hiện dòng "Đang cập nhật tin mới…"; tải lại sau ít phút để xem tin mới.
- Góc trên hiện thời điểm cập nhật thành công gần nhất. Nếu có chữ "lần gần nhất bị lỗi" nghĩa là nguồn tạm thời không phản hồi; tin cũ vẫn xem bình thường.

## Tab Tin tức

- Bấm vào tiêu đề để mở **bài gốc trên Investing.com** ở tab mới. Hệ thống chỉ lưu tiêu đề, ảnh đại diện, thời gian và đường dẫn, không chép nội dung bài.
- Chọn danh mục ở hàng trên cùng: **Phổ biến**, **Forex**, **Hàng hoá**, **Kinh tế**, **Chỉ báo kinh tế**, **Thế giới**, **Chứng khoán**, **Tiền điện tử**, **Tổng quan thị trường**. Một bài có thể thuộc nhiều danh mục.
- Ô **Tìm theo tiêu đề** chỉ tìm trong tiêu đề bài.

## Tab Lịch kinh tế

- Mặc định hiện **tuần này**, từ Thứ 2 đến Chủ nhật. Dùng nút mũi tên để xem tuần trước hoặc tuần sau, và nút **Tuần này** để quay lại.
- **Giờ hiển thị theo giờ Việt Nam.** Sự kiện chỉ có ngày, không có giờ, được ghi là **Cả ngày**.
- **Mức độ** cho biết mức ảnh hưởng tới thị trường: **Cao** (đỏ), **Trung bình** (cam), **Thấp** (vàng), **Nghỉ lễ**. Lọc theo mức độ bằng các ô tick, và theo tiền tệ (USD, EUR…) bằng ô chọn.
- Forex Factory **không có bản tiếng Việt**. Tên các sự kiện phổ biến (CPI, Bảng lương phi nông nghiệp, lãi suất Fed…) được dịch sẵn, kèm tên gốc tiếng Anh ở dòng dưới. Sự kiện chưa có bản dịch thì giữ tên gốc.
- Forex Factory chỉ công bố lịch của tuần hiện tại, nên **tuần sau thường trống** cho tới khi bước sang tuần mới.
- Cột **Thực tế** trống vì nguồn lịch không gửi số thực tế. Hãy xem số thực tế trong tin tức sau khi sự kiện diễn ra.

## Tab Biểu đồ

- Chọn mã ở ô bên trái (mặc định **Vàng XAU/USD**; còn có Bạc, EUR/USD, GBP/USD, USD/JPY, AUD/USD, DXY, dầu WTI, US30, Nasdaq 100, Bitcoin) và khung thời gian (15 phút đến 1 tuần).
- Biểu đồ do **TradingView** cung cấp trực tiếp; hệ thống không lưu dữ liệu giá. Giao diện sáng hoặc tối đi theo chế độ bạn chọn ở [Cài đặt](/huong-dan/cai-dat).

## Nút Đồng bộ ngay (Admin)

Lấy ngay tin và lịch kinh tế mới nhất, không chờ lịch tự động. Xong sẽ báo số bài mới và số sự kiện lịch. Nếu báo "Đang có lượt đồng bộ khác chạy" thì chờ vài phút rồi thử lại. Mỗi lần bấm được ghi vào [Nhật ký hệ thống](/huong-dan/nhat-ky-he-thong).

## Vì sao tôi không thấy …?

- **Không thấy mục Tin tức ở thanh bên:** bạn thuộc phòng Media, hoặc Admin đã thu hồi quyền `market_news.view`.
- **Không thấy nút Đồng bộ ngay:** nút này mặc định chỉ dành cho Admin.
- **Không thấy ảnh của một vài bài:** ảnh tải trực tiếp từ Investing.com; ảnh lỗi thì hệ thống tự ẩn.
