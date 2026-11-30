---
title: Báo cáo KPI Fanpage
slug: bao-cao-kpi-fanpage
sortOrder: 157
published: false
roles: []
positions: []
departments: []
permissions: [fanpage_kpi.view]
---

## Trang này để làm gì

Trang **Báo cáo KPI Fanpage** cho Admin xem mỗi ngày từng Page Facebook đăng bao nhiêu clip, được bao nhiêu lượt xem, lượt thích, lượt bình luận và follower mới, rồi tự chấm **Đạt** hoặc **Chưa đạt** theo KPI Admin đặt. Số liệu do bot quét Facebook tự động gửi lên, nhân viên không phải nhập tay.

## Ai dùng được & thấy gì

Mặc định chỉ **Admin**. Admin có thể cấp thêm cho vai trò khác ở trang **Phân quyền**:

- **Xem Báo cáo KPI Fanpage** (`fanpage_kpi.view`): xem báo cáo, trạng thái bot và cột **Bot quét** ở trang Fanpage.
- **Cài đặt KPI & ra lệnh bot** (`fanpage_kpi.manage`): lưu Cài đặt KPI, bấm **Quét ngay** / huỷ yêu cầu quét.

Người không có quyền xem không thấy mục menu, gõ thẳng đường dẫn sẽ bị đưa về Trang chủ.

## Bắt đầu nhanh

1. Mở **Báo cáo KPI Fanpage** từ menu (hoặc Ctrl+K).
2. Chọn ngày ở ô phía trên. Ngày chưa qua 9:00 sáng hôm sau sẽ ghi "tạm tính".
3. Bấm vào một dòng để xem chi tiết từng clip.
4. Bấm **Cài đặt KPI** để đổi mức KPI.

## Giải thích từng phần

- **Ngày KPI**: tính từ 9:00 sáng ngày đó đến 9:00 sáng hôm sau (giờ Việt Nam).
- **Số lượng clip**: số clip (reel/video) Page đăng trong khung giờ trên.
- **Lượt xem**: Facebook làm tròn số view (ví dụ 1,8K) nên tổng là số gần đúng.
- **Follower mới**: so với số follower của ngày KPI trước. Ngày đầu tiên sẽ hiện "—".
- **KPI**: Page **Đạt** khi có đủ số clip tối thiểu và mỗi clip được tính đạt mức view tối thiểu. Dòng chữ nhỏ bên dưới nói rõ lý do.

## Bot quét Facebook & nút Quét ngay

Thẻ **Bot quét Facebook** ở đầu trang cho biết bot đang **Online**, **Đang quét** hay **Offline** (máy chạy bot tắt hoặc mất mạng).

1. Chọn loại quét: **Ngày đã chốt còn thiếu**, **Tạm tính hôm nay** hoặc **Quét lại 1 ngày** (chọn ngày).
2. Bấm **Quét ngay**. Bot nhận yêu cầu trong khoảng 1 phút và hiện tiến độ ngay trên thẻ.
3. Xong thì bảng tự làm mới. Bấm **Lịch sử chạy** để xem các lần quét gần đây và lý do nếu bị lỗi.

Bot Offline thì yêu cầu vẫn được giữ tối đa 24 giờ, bot bật lại sẽ tự chạy. Có thể bấm **Huỷ** khi yêu cầu còn đang chờ.

## Cài đặt KPI

- **KPI chung cho tất cả**: một mức áp cho mọi Page.
- **KPI riêng từng người**: đặt mức riêng cho từng người phụ trách. Ô để trống sẽ dùng mức chung. Dòng nào dùng mức riêng có nhãn **KPI riêng**.

## Liên kết với trang Fanpage

Mỗi lần bot gửi số liệu một ngày KPI, hệ thống tự cập nhật sang module **Fanpage** của đúng Page đó:

- **Bài đăng**: mỗi clip thành một bài đăng (gắn nhãn **Bot** ở tab Bài đăng). Lần quét sau chỉ cập nhật lượt xem, tiêu đề, ngày đăng của bài do bot tạo.
- **Follower**: ghi vào tab **Số liệu** của ngày quét (giờ VN).
- **Nhật ký cập nhật**: tab mới trong chi tiết Page, ghi lại cả thao tác tay lẫn lần bot đồng bộ (lọc Tất cả / Thủ công / Bot).

Bài đăng hoặc dòng số liệu **nhập tay** thì bot không đụng tới. Bài do bot tạo mà bạn sửa tay thì thành bài thủ công, bot không ghi đè nữa.

Hai trang nối nhau hai chiều: ở báo cáo, bấm **Chi tiết Page trong Fanpage** để mở Page; ở trang Fanpage, cột **Bot quét** (người có quyền xem báo cáo) cho biết lần quét gần nhất và link **Xem Báo cáo KPI** mở đúng ngày và Page đó.

## Câu hỏi thường gặp

- **Vì sao Page hiện "Chưa quét"?** Bot chưa gửi số liệu ngày đó cho Page này (ví dụ máy chạy bot chưa bật). Xem thẻ Bot quét Facebook, rồi bấm **Quét lại 1 ngày** nếu cần.
- **Page mới thêm có tự vào báo cáo không?** Có. Mọi Page Facebook chưa lưu trữ trong module Fanpage đều được bot quét.
