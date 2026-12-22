---
title: Báo cáo KPI Fanpage
slug: bao-cao-kpi-fanpage
sortOrder: 157
published: true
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
- **Cài đặt KPI & ra lệnh bot** (`fanpage_kpi.manage`): lưu Cài đặt KPI, bấm nút quét / huỷ yêu cầu quét.

Người không có quyền xem không thấy mục menu, gõ thẳng đường dẫn sẽ bị đưa về Trang chủ.

## Bắt đầu nhanh

1. Mở **Báo cáo KPI Fanpage** từ menu (hoặc Ctrl+K).
2. Chọn ngày ở ô phía trên. Cạnh ô chọn ngày có nhãn trạng thái của ngày đó: **Đã chốt** (bot đã quét sau 9:00 sáng hôm sau), **Tạm tính** (mới có lượt quét tối, số còn tăng) hoặc **Chưa tính** (bot chưa quét lượt nào).
3. Bấm vào một dòng để xem chi tiết từng clip.
4. Bấm **Xuất Excel**, chọn khoảng ngày (tối đa 31 ngày) để tải file báo cáo: sheet **Theo ngày** (từng Page từng ngày), **Theo Page** (gộp cả kỳ: số ngày đạt / chấm KPI, tỷ lệ đạt, tổng clip / lượt xem, follower đầu → cuối kỳ) và **Theo người** (gộp theo người phụ trách).
5. Chuyển sang tab **Thống kê tăng trưởng** để xem Page tăng follower, clip, lượt xem qua nhiều ngày.
6. Bấm **Cài đặt KPI** để đổi mức KPI.

## Giải thích từng phần

- **Ngày KPI**: tính từ 9:00 sáng ngày đó đến 9:00 sáng hôm sau (giờ Việt Nam).
- **Số lượng clip**: số clip (reel/video) Page đăng trong khung giờ trên.
- **Lượt xem**: Facebook làm tròn số view (ví dụ 1,8K) nên tổng là số gần đúng.
- **Follower mới**: so với số follower của ngày KPI trước. Ngày đầu tiên sẽ hiện "—".
- **Lọc nhanh**: phía trên bảng có bộ lọc Tất cả / Chưa đạt / Đạt / Chưa tính / Không chấm, lọc theo người phụ trách và ô tìm tên Page.
- **Độ tin cậy số liệu**: dưới ô Trạng thái ghi "Đã chốt x/y Page · n tạm tính · m chưa quét" - xem nhanh số liệu ngày đó đã đủ chưa trước khi so sánh / xuất Excel.
- **Lần quét**: dưới tên Page ghi giờ bot quét số liệu ngày đó và **đã chốt** / **tạm tính**. Page bot chưa quét ngày đó bị làm mờ.
- **KPI**: Page **Đạt** khi có đủ số clip tối thiểu và mỗi clip được tính đạt mức view tối thiểu. Dòng chữ nhỏ bên dưới nói rõ lý do.

## Bot quét Facebook & nút quét

Thẻ **Bot quét Facebook** ở đầu trang cho biết bot đang **Online**, **Đang quét** hay **Offline** (máy chạy bot tắt hoặc mất mạng). Khi đang quét, thẻ có thanh tiến độ **X/Y Page** và thời gian còn lại ước tính, kèm dòng bot đang làm gì (ví dụ "Đang quét "Page A" (12/42 Page)"), bot báo về web khoảng 30 giây một lần trong lúc quét.

Nút quét luôn gắn với **ngày đang xem** ở ô chọn ngày phía trên, thẻ ghi rõ khung giờ của ngày đó (ví dụ 09:00 30/11 → 09:00 01/12):

- **Quét lại ngày dd/mm**: ngày đã chốt. Bot quét lại đúng khung giờ của ngày đó và ghi đè số liệu cũ.
- **Quét tạm tính ngày dd/mm**: ngày đang diễn ra. Bot lấy số liệu từ 09:00 tới lúc quét.
- **Quét bù ngày còn thiếu**: giống lượt quét sáng, bot tự tìm các ngày đã chốt chưa gửi (mặc định tối đa 7 ngày gần nhất) và quét bù. Page mới thêm thì dùng nút **Kéo số liệu Page mới** (xem mục Page mới thêm).

Trước khi gửi, web hỏi lại ngày và khung giờ sẽ quét để tránh nhầm. Bot nhận yêu cầu trong khoảng 1 phút, xong thì bảng tự làm mới. Bot Offline thì yêu cầu vẫn được giữ tối đa 24 giờ. Có thể bấm **Huỷ** khi yêu cầu còn đang chờ.

### Tài khoản Facebook của bot

Cạnh trạng thái bot có dòng **Facebook: …**, lấy từ lần bot **mở Facebook kiểm tra thật** gần nhất. Bot kiểm tra trước mỗi lượt quét và tự kiểm tra định kỳ (mặc định 3 giờ một lần khi rảnh).

- **Đăng nhập tốt**: bot quét bình thường.
- **Bị đăng xuất** hoặc **bị Facebook bắt xác minh**: bot **dừng quét, không ghi gì** để giữ nguyên số liệu cũ. Trang hiện cảnh báo đỏ và người có quyền quản lý báo cáo nhận thông báo ngay. Khi tài khoản hoạt động lại cũng có thông báo.

Cách xử lý: trên máy chạy bot, mở giao diện bot, bấm **Mở Chromium - phiên đang dùng**: cửa sổ Chromium của bot hiện trên màn hình (với VPS là màn hình RDP), xem Facebook đang hiện gì và đăng nhập / xác minh lại. Facebook báo "Invalid request" hoặc kẹt ở bước xác minh thì dùng **Đăng nhập lại từ đầu** (bỏ cookie cũ). Có thể lưu thêm vài **phiên dự phòng** (tài khoản Facebook khác): phiên chính hỏng thì bot tự đổi sang phiên dự phòng còn tốt.

### Lịch quét của bot

Mỗi ngày bot quét 2 lượt chính (giờ đổi được trên máy bot, thẻ bot hiện **Lịch: sáng … · tối …**):

- **Sáng** (mặc định 09:00): **chốt** ngày hôm qua (khung 9:00 hôm qua → 9:00 sáng nay) và quét bù các ngày đã chốt còn thiếu. Giờ quét sáng phải **từ 09:00 trở đi**: quét sớm hơn thì ngày hôm qua chưa kết thúc, số liệu chỉ được tính tạm và bỏ sót bài đăng tới 9:00. Bot bản mới tự dời về 09:00, web cũng hiện cảnh báo vàng nếu bot đang đặt sớm hơn.
- **Tối** (mặc định 18:00): **tạm tính** ngày hôm nay (từ 9:00 sáng tới lúc quét). Lượt tối xong thì hệ thống gửi luôn nhắc "chưa đăng bài" (xem bên dưới).

Ngày chưa có lượt quét nào hiện **Chưa tính**, không phải "Tạm tính". Máy bot tắt hoặc bot đang bận lúc tới giờ thì bot chạy bù lượt đó ngay khi rảnh trong ngày; lượt lỗi thì 60 phút sau thử lại.

### Nhắc "chưa đăng bài" của trang Fanpage

Bài đăng của Page do bot quét gửi lên, nên hệ thống chỉ nhắc Page **im lặng nhiều ngày** hoặc **nguy cơ không đạt mục tiêu tuần** khi bot đã quét Page đó **sau 17:00 hôm nay** (hoặc sau giờ quét tối nếu giờ đó sớm hơn 17:00). Thường là ngay sau lượt quét tối. Page bot chưa quét kịp thì chưa nhắc, tránh nhắc nhầm Page đã đăng.

### Báo sự cố bot

Chỉ **những người được chỉ định** mới nhận thông báo của bot: bấm **Người nhận thông báo** ở thanh nút của thẻ bot để chọn. Chưa chọn ai thì chỉ **Admin gốc** nhận. Người nhận thấy ở chuông thông báo, và thông báo đẩy nếu đã bật ở **Cài đặt → Thông báo đẩy** (mục Bot KPI Fanpage). Có thông báo khi:

- Lượt quét **bị lỗi**, hoặc xong nhưng **từ 3 Page lỗi** trở lên. Các lượt lỗi trong cùng **10 phút** được **gom thành 1 thông báo** (ví dụ bot bù 10 Page mới, mỗi Page 1 lượt, thì chỉ nhận 1 thông báo "10 lượt quét gặp sự cố", kèm tên các Page). Lượt bị **dừng bằng tay** trên máy bot không tính là sự cố.
- Lượt quét **bị dừng giữa chừng**: bot bị tắt / khởi động lại giữa lượt, hoặc mất liên lạc quá 10 phút. Lượt đó chuyển sang **Lỗi** ngay, không phải chờ 3 giờ như trước.
- Đã quá giờ lượt sáng / tối **30 phút** mà bot chưa chạy lượt đó.
- Bot **mất liên lạc quá 30 phút** (máy tắt, mất mạng, bot treo) hoặc bị tắt bằng nút nguồn; khi bot liên lạc lại cũng có thông báo.

Tài khoản Facebook của bot hỏng thì có thông báo riêng (mục trên), không báo trùng.

### Page mới thêm

Bot đồng bộ danh sách Page với web mỗi lần liên lạc (thẻ bot hiện **Page: bot X/Y**). Ngoài 2 lượt chính, bot còn tự kiểm tra Page nào **còn thiếu ngày đã chốt**, tính từ ngày cũ nhất có số liệu trong Workbase. Page mới thêm (hoặc Page lỡ quét) được bot bù **lần lượt từng Page**, đúng các ngày còn thiếu, để có số liệu cùng khung ngày với các Page cũ.

Phiên Facebook của bot vẫn tốt mà Page **không có reel nào** trong khoảng quét (ví dụ Page nghỉ T7 / CN) thì những ngày đó được ghi **0 clip**, không tính là lỗi và không bị kéo bù lại.

Bot không kéo bù những ngày **không thể có số liệu**:

- **Page mới chưa có reel nào** (chưa đăng reel / video): bot đánh dấu **Page mới - chưa có reel**, không kéo bù và không quét ở lượt sáng; lượt tối vẫn kiểm tra lại, Page đăng reel đầu tiên là được quét bình thường. Báo cáo ghi "Page mới - chưa có reel" và không tính Page đó vào số "Page đạt KPI".
- **Page mới đăng reel đầu tiên vài ngày trước**: bot ghi nhận ngày reel đầu tiên, các ngày trước đó không tính là thiếu, không kéo bù, báo cáo ghi "Chưa có reel ngày này".

Thẻ bot **chỉ cảnh báo** khi có Page **thiếu ngày thật** (Page đã có số liệu mà lỡ ngày) hoặc **Kẹt** (bot báo lỗi Page đó trong 24 giờ qua - rê chuột xem lý do). Page mới, Page có reel đầu tiên mới hơn lịch sử chung, Page chưa có reel nào **không** bị cảnh báo. Trong lúc bot đang quét, cảnh báo được ẩn đi (số liệu đang thay đổi). Bấm **Xem chi tiết** / **Kiểm tra Page thiếu số liệu** để mở bảng phân loại đầy đủ: Kẹt, Thiếu ngày, Page mới, Chưa có reel, kèm các ngày thiếu và ghi chú. Nhãn Đang kéo bù / Kẹt / Chưa có reel cũng hiện ở cột **Bot quét** của trang Fanpage (Page mới không gắn nhãn), cùng dòng "chưa quét hôm nay" nếu hôm nay bot chưa quét Page đó.

### Chặn ghi 0 và Bản sao lưu

- Nếu bot gửi **0 clip** cho một ngày đang có clip (thường do bot không đọc được Facebook), hệ thống **giữ nguyên số liệu cũ**. Trong **Chi tiết** lượt quét, Page đó có nhãn "Giữ nguyên".
- Mỗi lần bot ghi đè số liệu một ngày (quét lại, quét bù), số liệu cũ của từng Page được **sao lưu tự động** và giữ 7 ngày. Bấm **Bản sao lưu** ở thanh nút quét để xem các bản của ngày đang xem và **Khôi phục** nếu lượt quét lại bị sai. Khôi phục cũng sao lưu số hiện tại trước, nên làm ngược lại được.

### Lịch sử chạy & Chi tiết từng lượt quét

**Lịch sử chạy** liệt kê các lượt gần đây, cột **Loại / Ngày KPI** ghi rõ ngày thật đã quét. Bấm **Chi tiết** (hoặc bấm vào dòng) để xem:

- **Từng Page bot đọc được**: Page nào quét OK hay lỗi (kèm lý do), bao nhiêu clip, chia theo từng ngày KPI, follower đọc được, mất bao lâu, và cột **Chẩn đoán** (thấy bao nhiêu video ở tab Reels / Video, bao nhiêu nằm trong khung giờ, bao nhiêu cũ hơn). Page ra 0 clip thì xem cột này để biết lý do.
- **Số liệu đã ghi: trước → sau**: với mỗi ngày KPI bot gửi, số clip, lượt xem, thích, bình luận, follower trước và sau lượt quét, bao nhiêu clip mới hoặc không còn thấy, và phần đã đồng bộ sang trang Fanpage.
- **Nhật ký từng bước**: từng bước bot đã làm, theo giờ.

Lịch sử hiện **20 lượt mỗi trang** (mới nhất trước), chuyển trang ở cuối bảng. Người có quyền Cài đặt KPI & ra lệnh bot còn có:

- Nút **xoá** ở từng lượt (xoá cả Chi tiết của lượt đó).
- **Cài đặt log**: số ngày giữ lịch sử (mặc định 30 ngày = 1 tháng), bật/tắt **cron tự xoá log cũ** mỗi ngày lúc 03:30 (mặc định **tắt**), và nút dọn ngay: **Xoá log cũ hơn N ngày** hoặc **Xoá tất cả**. Lượt đang chạy không bị xoá.

Lượt **đang chạy** chưa có Chi tiết: bot gửi nhật ký một lần lúc xong, cửa sổ tự làm mới mỗi 10 giây. Lượt bị dừng giữa chừng (bot tắt, mất liên lạc) chỉ có phần tóm tắt.

## Thống kê tăng trưởng

Tab **Thống kê tăng trưởng** xem nhiều ngày một lúc (7, 14, 30 hoặc 90 ngày, lọc 1 Page nếu cần):

- Biểu đồ **Follower theo ngày** và **Clip, lượt xem mỗi ngày**.
- **Top 5 clip của kỳ** theo lượt xem (bấm mở clip / Page).
- Bảng **Tăng trưởng** đổi được **Theo Page / Theo người phụ trách / Theo Team**:
  - Theo Page: follower đầu → cuối kỳ, tổng clip, lượt xem, cột **Chất lượng** (lượt xem **trung vị** mỗi clip, tỷ lệ **tương tác** = (cảm xúc + bình luận + chia sẻ) / lượt xem, nhãn **View giảm mạnh** khi 7 ngày cuối kỳ giảm từ 50%, **Follower giảm** khi giảm từ 1%), số ngày đạt / ngày chấm KPI và dải ô màu từng ngày.
  - Theo người phụ trách / Team: số Page, tỷ lệ đạt KPI, tổng clip, lượt xem, view trung vị; **▲▼ so với kỳ trước** cùng độ dài (Page nhiều người phụ trách tính cho mỗi người; Team lấy theo thành viên ở Fanpage → Team).

## Trạng thái Page & ngày không chấm KPI

Mỗi Page chỉ có **1 nhãn trạng thái** ngắn (rê chuột xem lý do; bấm **Chú thích** ở đầu bảng để xem giải thích mọi nhãn):

- **Hoạt động** (không hiện nhãn), **Đang khởi động** (chưa đủ 7 ngày từ reel đầu tiên - chưa chấm KPI), **Im lặng** (quá 7 ngày không có clip - vẫn chấm KPI), **Chưa có reel**, **Nghi bị ẩn** (Page có clip gần đây mà bot không thấy video nào 2 lượt liền - kiểm tra link Page / Page bị ẩn, khoá; tạm không chấm KPI, không kéo bù, có thông báo cho người nhận đã chỉ định).
- Nhãn có dấu ⚠: nên đổi Tình trạng Page sang "Ngưng hoạt động" ở trang Fanpage (im lặng quá 30 ngày / nghi bị ẩn quá 3 ngày).
- **Ngày nghỉ**: ngày ngoài "Ngày áp KPI" (Cài đặt KPI, mặc định T2–T6). Vẫn ghi số liệu nhưng không chấm Đạt / Chưa đạt.

"Page đạt KPI" chỉ tính các Page **có chấm KPI** ngày đó. Ở trang Fanpage, cột **Bot quét** hiện cùng nhãn trạng thái; cột **Nhịp đăng** đếm mọi bài đăng theo ngày lịch, còn **Số lượng clip** ở báo cáo chỉ đếm reel / video trong khung 9:00 → 9:00 (rê chuột lên tên cột để xem).

## Cài đặt KPI

**Ngày áp KPI**: chọn các thứ trong tuần có chấm KPI (mặc định T2–T6). Ngày không chọn là Ngày nghỉ.

KPI tính cho **từng Page**, không theo người phụ trách:

- **KPI chung cho mọi Page**: một mức áp cho mọi Page.
- **KPI riêng từng Page**: đặt mức riêng cho từng Page. Ô để trống sẽ dùng mức chung. Page dùng mức riêng có nhãn **KPI riêng**, cột KPI ghi rõ mức đang áp cho Page.

Nếu trước đây đã đặt KPI riêng theo người, mỗi Page của người đó được điền sẵn mức cũ; bấm **Lưu** để giữ.

## Liên kết với trang Fanpage

Bot quét xong Page nào là gửi số liệu Page đó ngay, hệ thống tự cập nhật sang module **Fanpage** của đúng Page đó (không đợi hết lượt quét):

- **Bài đăng**: mỗi clip thành một bài đăng (gắn nhãn **Bot** ở tab Bài đăng). Lần quét sau chỉ cập nhật lượt xem, tiêu đề, ngày đăng của bài do bot tạo.
- **Follower**: ghi vào tab **Số liệu** của ngày quét (giờ VN).
- **Nhật ký cập nhật**: tab mới trong chi tiết Page, ghi lại cả thao tác tay lẫn lần bot đồng bộ (lọc Tất cả / Thủ công / Bot).

Bài đăng hoặc dòng số liệu **nhập tay** thì bot không đụng tới. Bài do bot tạo mà bạn sửa tay thì thành bài thủ công, bot không ghi đè nữa.

Hai trang nối nhau hai chiều: ở báo cáo, bấm link **Chi tiết Page** dưới tên Page để mở Page đó trong trang Fanpage; ở trang Fanpage, cột **Bot quét** (người có quyền xem báo cáo) cho biết lần quét gần nhất và link **Xem Báo cáo KPI** mở đúng ngày và Page đó.

## Câu hỏi thường gặp

- **Vì sao Page hiện "Chưa tính"?** Bot chưa gửi số liệu ngày đó cho Page này (ví dụ máy chạy bot chưa bật, hoặc ngày hôm nay chưa tới lượt quét tối). Page mới thêm thì bấm **Kéo số liệu Page mới**. Chọn ngày đó ở ô chọn ngày rồi bấm **Quét lại ngày dd/mm**, sau đó bấm **Chi tiết** ở Lịch sử chạy để xem Page đó quét OK hay lỗi.
- **Page mới thêm có tự vào báo cáo không?** Có. Mọi Page Facebook chưa lưu trữ trong module Fanpage đều được bot quét, **trừ Page đang ở tình trạng "Ngưng hoạt động"** (xem câu dưới).
- **Page "Đã bỏ" / "Bị khoá" có bị quét không?** Không. Page có **tình trạng** thuộc loại **Ngưng hoạt động** (cài ở **Fanpage → Tình trạng Page**, vd "Đã bỏ", "Bị khoá") không được gửi cho bot, không hiện trong báo cáo, biểu đồ xu hướng và danh sách **Cài đặt KPI**, và **không tính** vào số "Page đạt". Đổi Page về tình trạng thường (vd "Bình thường") là Page tự xuất hiện lại từ lần quét kế tiếp; số liệu cũ và mức KPI riêng của Page vẫn được giữ.
- **Lượt quét "Đang chạy" rất lâu thì sao?** Bot bản 1.0.7 trở lên báo web mỗi ~30 giây khi đang quét. Nếu bot tắt / mất liên lạc giữa lượt, web tự chuyển lượt đó sang **Lỗi** trong khoảng 10 phút và báo cho người quản lý. Lượt có nghỉ 30 giây giữa 2 Page nên quét nhiều Page mất khá lâu là bình thường, xem tiến độ X/Y Page ở thẻ bot.
