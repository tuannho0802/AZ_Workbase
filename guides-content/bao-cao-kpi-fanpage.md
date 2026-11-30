---
title: Báo cáo KPI Fanpage
slug: bao-cao-kpi-fanpage
sortOrder: 157
published: false
roles: [admin]
positions: []
departments: []
permissions: []
---

## Trang này để làm gì

Trang **Báo cáo KPI Fanpage** cho Admin xem mỗi ngày từng Page Facebook đăng bao nhiêu clip, được bao nhiêu lượt xem, lượt thích, lượt bình luận và follower mới, rồi tự chấm **Đạt** hoặc **Chưa đạt** theo KPI Admin đặt. Số liệu do bot quét Facebook tự động gửi lên, nhân viên không phải nhập tay.

## Ai dùng được & thấy gì

Chỉ **Admin**. Các vai trò khác không thấy mục menu, và gõ thẳng đường dẫn sẽ bị đưa về Trang chủ. Quyền này không cấp được qua trang Phân quyền.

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

## Câu hỏi thường gặp

- **Vì sao Page hiện "Chưa quét"?** Bot chưa gửi số liệu ngày đó cho Page này (ví dụ máy chạy bot chưa bật). Xem thẻ Bot quét Facebook, rồi bấm **Quét lại 1 ngày** nếu cần.
- **Page mới thêm có tự vào báo cáo không?** Có. Mọi Page Facebook chưa lưu trữ trong module Fanpage đều được bot quét.
