---
title: Quản lý Fanpage
slug: fanpage
sortOrder: 65
published: true
roles: []
positions: []
departments: []
permissions: [fanpages.view]
---

## Trang này để làm gì

Mỗi nhân viên có thể phụ trách nhiều **Page** (kênh) trên Facebook, TikTok, Instagram... Trang **Quản lý Fanpage** giúp bạn trả lời nhanh bốn câu hỏi:

- **Hôm nay tôi cần đăng bài ở Page nào?** (tab **Hôm nay**)
- **Page nào đang bị bỏ quên hoặc sắp trễ mục tiêu tuần?** (tab **Danh sách**)
- **Follower và bài đăng tăng giảm ra sao?** (tab **Thống kê**, số liệu do bot quét Facebook tự động)
- **Page nào mang về khách hàng?** (khối **Page → Khách & Tiền nạp**)

Mỗi Page là **một link**, thuộc **một nền tảng** và có **một hoặc nhiều người phụ trách**.

## Ai dùng được & thấy gì

Vào trang cần quyền **Xem Fanpage** (`fanpages.view`). Phạm vi xem tính theo **người phụ trách** Page:

| Phạm vi | Thấy các Page |
|---|---|
| Của tôi | Page mình phụ trách |
| Phòng ban | Page mình phụ trách + Page của nhân viên thuộc phòng ban mình quản lý |
| Tất cả | Mọi Page |

Theo cấu hình mặc định: Admin / Assistant xem **Tất cả**, Manager xem **Phòng ban**, Employee xem **Của tôi**. Phạm vi thật do Admin cấu hình ở trang **Phân quyền** nên có thể khác.

Các tab và nút chỉ hiện khi bạn có quyền tương ứng:

| Bạn thấy | Cần quyền | Mặc định |
|---|---|---|
| Tab **Hôm nay**, **Danh sách**, **Đã lưu trữ** | `fanpages.view` | Cả 4 vai trò |
| Đặt **mục tiêu follower tháng** (tab Số liệu của Page) | `fanpage_metrics.manage` | Cả 4 vai trò |
| Tab **Thống kê** | `fanpage_stats.view` | Cả 4 vai trò |
| Khối **Xếp hạng đóng góp** | `fanpage_rankings.view` | Admin, Assistant, Manager (Employee không có) |
| Cột **Tiền nạp** trong thống kê | `fanpage_revenue.view` (và thêm điều kiện ở mục *Quy tắc*) | Admin, Assistant, Manager |
| Nút **Xuất Excel** | `fanpages.export` | Cả 4 vai trò |
| Nút **Team** (phân nhân sự vào Team A, B, C...) | `fanpage_teams.manage` | Chỉ Admin |
| Nút **Nền tảng** / **Tình trạng** | `fanpage_platforms.manage` / `fanpage_statuses.manage` | Admin, Assistant |
| Nút **Thêm Page** | `fanpages.create` | Cả 4 vai trò |

Người chỉ có phạm vi **Của tôi** mở trang là vào thẳng tab **Hôm nay**; người xem phạm vi rộng hơn vào tab **Danh sách**. Các nút Sửa, Xoá Page và ghi chú chỉ hiện khi bạn có quyền tương ứng **trên đúng Page đó**. **Follower, lượt xem và bài đăng là chỉ xem với mọi người, kể cả Admin** — chỉ bot quét Facebook ghi các số này để số liệu minh bạch.

## Bắt đầu nhanh

1. Bấm **Thêm Page**, chọn **Nền tảng**, nhập **Tên Page** và **Link Page** (bắt đầu bằng `http://` hoặc `https://`), có thể đặt **mục tiêu số bài mỗi tuần**, rồi bấm **Thêm**.
2. Mỗi ngày mở tab **Hôm nay**: Page nào cần đăng sẽ nằm trong mục **Cần đăng bài**. Sau khi bạn đăng trên Facebook, bot quét (khung 9:00 → 9:00) tự thêm bài vào Page — không cần nhập tay.
3. Follower, lượt xem, cảm xúc, bình luận, chia sẻ cũng do bot quét tự cập nhật (xem trang **Báo cáo KPI Fanpage**).
4. Mở tab **Thống kê** để xem biểu đồ tăng trưởng, số bài theo tuần và top bài.

## Các tab trên trang

### Hôm nay

Danh sách việc cần làm của bạn: các Page còn hoạt động (không lưu trữ, không ở tình trạng chặn như *Tạm ngừng*) mà **chưa đăng hôm nay**.

- **Cần đăng bài**: Page im lặng hoặc có nguy cơ trễ mục tiêu tuần, kèm số ngày còn lại trong tuần (tính cả hôm nay).
- **Đã đăng hôm qua (DD/MM/YY)**: Page có bài ngày hôm qua — bot quét và chốt số liệu của ngày hôm qua, nên đây là con số đã chắc chắn. Số liệu hôm nay chỉ là tạm tính (tag *Hôm nay có bài*).
- **Đang ổn**: các Page còn lại.
- Bấm vào 3 ô tóm tắt (hoặc thanh chuyển nhóm) để xem từng nhóm; góc phải ghi giờ **bot quét gần nhất**.
- Chỉ cần **một** người phụ trách đăng là Page biến mất khỏi danh sách của **tất cả** người phụ trách Page đó.
- Hết việc sẽ hiện *"Hôm nay không còn Page nào cần đăng gấp"*.
- Mục **Quản lý Fanpage** ở thanh bên có **số đỏ** = số Page đang cần hành động (cùng nguồn với tab này).

### Danh sách

Phía trên là các **thẻ thống kê** — bấm vào thẻ để lọc bảng, bấm lần nữa để bỏ lọc:

| Thẻ | Nghĩa |
|---|---|
| Tổng Page | Số Page (kèm số còn hoạt động) |
| Im lặng | Lâu chưa có bài mới |
| Nguy cơ trễ tuần | Phải đăng mỗi ngày còn lại mới kịp mục tiêu tuần |
| Đã đăng hôm qua | Số Page có bài ngày hôm qua (số đã chốt); dòng phụ là số tạm tính hôm nay |
| Bài tuần này | Số bài từ Thứ Hai đến nay (kèm số bài 30 ngày) |
| Follower 30 ngày | Tăng giảm follower trong 30 ngày |
| Chưa có người phụ trách | Người phụ trách đã nghỉ hoặc bị khoá |

**Bộ lọc**: ô tìm theo tên hoặc link Page, **Nền tảng**, **Người phụ trách** (chỉ hiện khi bạn xem được Page của người khác), **Tình trạng Page**, **UTM**.

**Cột trong bảng**:

- **Nhịp đăng**: thanh `số bài tuần này / mục tiêu`, kèm "đăng gần nhất" và trạng thái. Di chuột để xem ngày đăng cuối, chuỗi ngày liên tiếp, tổng bài và số bài 30 ngày. Nhịp đăng tính cả **reel** lẫn **bài viết** (ảnh / chữ / link) mà bot quét được; bài mới đăng chỉ được tính sau lượt quét của bot, nên Page chỉ đăng bài viết vẫn không bị coi là *Im lặng*.
- **Tình trạng**: tình trạng thực của Page ngoài đời (ví dụ Bình thường, Bị hạn chế, Bị khoá...).
- **Người phụ trách**: người đầu tiên là người phụ trách chính.

Menu **⋯** ở mỗi dòng có **Lưu trữ** (và **Xoá vĩnh viễn** ở tab **Đã lưu trữ**).

**Trạng thái nhịp đăng** (luôn kèm biểu tượng và chữ, không chỉ màu):

| Trạng thái | Khi nào |
|---|---|
| ⏸ Tạm ngừng | Page đang ở tình trạng chặn (như *Tạm ngừng*, *Bị khoá*, *Đã bỏ*) hoặc đã lưu trữ |
| ✦ Mới | Page mới tạo, chưa quá hạn chờ bài đầu tiên |
| ⚠ Im lặng | Chưa đăng bài quá số ngày quy định (mặc định **3 ngày**) |
| ◔ Nguy cơ trễ | Còn thiếu bài so với mục tiêu tuần và số bài thiếu ≥ số ngày còn lại |
| ✓ Ổn | Còn lại |

### Số liệu: chỉ xem, do bot cập nhật

Không còn tab nhập số liệu. **Follower**, **lượt xem**, và bài đăng (link, lượt xem, cảm xúc, bình luận, chia sẻ) do **bot quét Facebook** ghi tự động; **không ai — kể cả Admin — nhập, sửa hay xoá tay**. Số nhập tay trước đây vẫn được giữ để xem lịch sử (ghi nguồn *nhập tay cũ*); bot cập nhật đè số liệu bài khi quét lại.

### Thống kê

**Chọn kỳ**: bấm nhanh **7 / 30 / 90 ngày / 12 tháng**, hoặc chọn **khoảng ngày** bất kỳ (có sẵn *Tháng này*, *Tháng trước*; tối đa 366 ngày, không chọn ngày tương lai). Kỳ được lưu trên link nên gửi link cho đồng nghiệp sẽ mở đúng kỳ.

**Bộ lọc**: dùng **chung** thanh lọc với tab Danh sách (tìm tên, nền tảng, người phụ trách, tình trạng, team, UTM) — áp cho mọi khối, trừ *Khách & Tiền nạp* và *Xếp hạng* (chỉ theo kỳ).

Mỗi khối tải riêng nên một khối lỗi không làm hỏng khối khác:

- **Ô tổng quan** (trên cùng): tổng bài (**▲/▼ % so với kỳ trước** cùng độ dài), bài trung bình mỗi tuần, tuần đạt mục tiêu, Page có bài / đang theo dõi (bấm vào để xem các Page **không có bài**), lượt xem (trung bình mỗi bài), tương tác (cảm xúc + bình luận + chia sẻ), follower tăng. Di chuột vào ô có biểu tượng ⓘ để xem chi tiết.
- **Số bài theo tuần**: so với đường mục tiêu.
- **Phân bổ số bài**: chuyển giữa **Theo thứ** (ngày nào trong tuần đăng nhiều), **Nền tảng**, **Người phụ trách**.
- **Chi tiết từng Page**: số bài (chênh lệch so kỳ trước), ngày có bài, bài/tuần so với mục tiêu, tuần đạt, lượt xem, tương tác, bài gần nhất. Lọc nhanh: *Tất cả / Đạt mục tiêu / Chưa đạt / Không có bài*; bấm tiêu đề cột để sắp xếp.
- **Tăng trưởng follower**: tổng và so sánh giữa các Page. Page không có số liệu đúng ngày dùng **giá trị gần nhất trước đó**; Page chưa từng nhập số liệu được ghi chú riêng và không làm sai tổng.
- **Top bài**: các bài có nhiều **lượt xem** nhất (chỉ tính bài đã nhập lượt xem).
- **Page → Khách & Tiền nạp**: xem mục bên dưới.
- **Xếp hạng đóng góp**: chỉ hiện khi bạn có quyền xem xếp hạng.

#### So sánh Team

Bảng và biểu đồ so sánh các **Team** (Team A, B, C...) trong kỳ đang chọn:

- **Tăng trưởng follower** của từng team (số tăng và **%** so với đầu kỳ), xếp hạng theo số tăng — team dẫn đầu có biểu tượng cúp.
- **Số bài** kỳ này so với **kỳ trước cùng độ dài** (kèm % tăng/giảm), **bài / Page**, **lượt xem**, **xem / bài**, **cảm xúc · bình luận · chia sẻ**.
- Biểu đồ **Follower theo thời gian** (mỗi team một đường) hoặc **Bài & tương tác** (cột).
- Page thuộc team của **người phụ trách chính**. Page của người chưa được phân team nằm ở nhóm **Chưa có team**.

### Team nhân sự

Admin bấm nút **Team** ở đầu trang để phân nhân sự. Chỉ chọn được người đang là **người phụ trách chính** của ít nhất 1 Page (người không phụ trách Page nào không có trong danh sách). Mỗi team (mặc định có sẵn **Team A, Team B, Team C**) cần **ít nhất 1 người**, mỗi người chỉ ở **1 team**. Chọn người đang ở team khác nghĩa là chuyển người đó sang; hệ thống không cho chuyển nếu team cũ sẽ không còn ai. Có thể đổi tên, màu, thêm hoặc xoá team (xoá team không ảnh hưởng Page hay số liệu). Ở danh sách Page, thẻ team hiện dưới người phụ trách và có bộ lọc **Team**.

#### Page → Khách & Tiền nạp

Bảng cho biết mỗi Page mang về bao nhiêu khách, dựa trên **UTM** gắn cho Page (xem tab **UTM** trong khung chi tiết).

- Một UTM có thể gắn cho nhiều Page nhưng chỉ có **một Page chính**. Chỉ **Page chính** được ghi công khách và tiền; các Page còn lại hiện ở cột **Tham gia** với nhãn *"Dùng chung — không cộng vào Tổng"*.
- Dòng **Tổng** đếm khách **khác nhau** (không cộng các dòng), nên luôn bằng tổng cột ghi công của các Page chính.
- Dòng **Chưa quy về Page**: khách không có UTM, hoặc UTM chưa có Page chính (chỉ người xem phạm vi rộng thấy).
- Số khách tính **theo phạm vi dữ liệu khách hàng của bạn**: hai người cùng xem một Page có thể thấy số khác nhau.
- Khách tính theo **ngày nhập khách**, tiền theo **ngày nạp**.

#### Xếp hạng đóng góp

Xếp hạng người phụ trách có đóng góp dữ liệu trong kỳ, gồm **Số bài đã ghi**, **Lần nhập số liệu**, **Số Page** và **% tuần đạt nhịp**. Không có điểm tổng hợp ẩn, không có khách hay tiền. Bấm tiêu đề cột để đổi cách sắp xếp.

- Chỉ tính **người phụ trách Page** và dữ liệu do **chính họ** ghi. Người nhập hộ không phụ trách Page không lên hạng (dữ liệu vẫn được lưu).
- Bài trùng link chỉ tính một lần; sửa lại số liệu không tính thêm.
- Thứ hạng tính **trong nhóm người bạn được phép xem**: phạm vi *Của tôi* chỉ thấy dòng của mình.

### Đã lưu trữ

Page đã đóng hẳn: ẩn khỏi danh sách chính, bị loại khỏi thống kê và nhắc việc nhưng **giữ nguyên toàn bộ lịch sử**. Có thể **Bỏ lưu trữ** bất cứ lúc nào. **Xoá vĩnh viễn** chỉ làm được từ tab này và chỉ với Page **đang lưu trữ**: nếu người khác vừa **Bỏ lưu trữ** Page đó, thao tác xoá bị chặn (tải lại trang để thấy trạng thái mới). Page đã lưu trữ cũng không gắn/gỡ UTM hay đổi Page chính được, hãy bỏ lưu trữ trước.

## Khung chi tiết của một Page

Bấm tên Page để mở. Các tab:

- **Tổng quan**: nhịp tuần, chuỗi ngày đăng liên tiếp, follower, biểu đồ nhiệt 12 tuần và mục tiêu đăng mỗi tuần (sửa tại chỗ).
- **Thông tin**: nền tảng, link, người phụ trách, tình trạng.
- **Bài đăng**: chỉ xem — danh sách bài bot quét được, gồm **reel** (kèm lượt xem, cảm xúc, bình luận, chia sẻ) và **bài viết** (nhãn "Bài viết", không có số liệu, không sửa ghi chú). Bài viết chỉ có sau khi bot quét. Heatmap, tab Thống kê, xếp hạng và file Excel cũng tính cả bài viết.
- **Số liệu**: chỉ xem — biểu đồ follower và bảng số liệu; người có quyền vẫn đặt được **mục tiêu follower tháng**.
- **UTM**: gắn hoặc gỡ UTM cho Page, đổi Page chính.
- **Data khách hàng**: chỉ hiện khi bạn có quyền xem Khách hàng.
- **Ghi chú tiến trình**: ghi lại diễn biến của Page.
- **Lịch sử**: ai đã đổi người phụ trách, tình trạng hoặc lưu trữ, và khi nào.

### Gắn UTM cho Page

- Page **đầu tiên** gắn một UTM tự thành **Page chính** của UTM đó.
- **Đổi Page chính** làm số liệu cả các kỳ cũ dồn sang Page chính mới — hộp xác nhận sẽ cảnh báo trước. Cần quyền sửa trên **cả hai** Page.
- **Gỡ UTM khỏi Page chính** khi UTM còn Page khác sẽ bị chặn: hãy chọn Page chính mới trước.
- **Xoá vĩnh viễn một Page đang là Page chính** của UTM dùng chung: Page gắn UTM đó **sớm nhất** còn lại (ưu tiên Page chưa lưu trữ) tự lên làm Page chính, nên khách của UTM không bị rơi về *Chưa quy về Page*.
- UTM hạn chế mà bạn không có quyền dùng hiện tên *"UTM hạn chế"* và bị khoá, không gỡ được.

### Tab Nhật ký cập nhật

Ghi lại ai đã đổi gì ở Page này: sửa thông tin Page, lưu trữ, thêm/sửa/xoá bài đăng, nhập/xoá số liệu, và các lần **bot** quét Facebook đồng bộ sang (bài đăng mới, lượt xem, follower). Lọc nhanh Tất cả / Thủ công / Bot. Người có quyền xem Báo cáo KPI Fanpage còn thấy lần bot quét gần nhất và link sang báo cáo. Bài đăng và dòng số liệu do bot tạo có nhãn **Bot**.

## Data khách hàng của Page (Lead)

Mở một Page → tab **Data khách hàng** (chỉ hiện khi bạn có quyền xem Khách hàng).

- **Thêm khách:** bấm **Thêm khách**, nhập Họ tên, **Số điện thoại (bắt buộc)**, Email, Nguồn, Ghi chú. Nếu để trống Nguồn, hệ thống dùng nền tảng của Page khi trùng với một nguồn đang mở; nếu không trùng bạn phải chọn nguồn.
- **Thêm từ Ghi chú tiến trình:** khi viết ghi chú, mở mục **＋ Thêm khách hàng từ ghi chú này** để tạo khách cùng lúc. Cần quyền ghi chú Page **và** quyền tạo Khách hàng.
- **Trùng số điện thoại:** hệ thống cảnh báo và **không lưu** (kể cả ghi chú). Khách cũ không tự gắn vào Page.
- **Bạn thấy gì:** danh sách theo phạm vi dữ liệu khách hàng của bạn — hai người có thể thấy số khách khác nhau trên cùng một Page.
- **Sửa/xoá khách:** bấm biểu tượng mở sang trang Khách hàng (đúng quyền sửa/xoá của bạn).
- **Tính vào thống kê Page:** khách nhập từ Page ghi công cho đúng Page đó (ưu tiên hơn UTM). Mỗi khách chỉ ghi công cho một Page nên tổng không bị đếm trùng.
- Page đã lưu trữ không thêm khách mới được — bỏ lưu trữ trước.

## Xuất Excel

Nút **Xuất Excel** (đầu trang) mở hộp chọn:

| Kiểu xuất | File gồm |
|---|---|
| **Danh sách** | Các sheet bảng như trước (Page, Bài đăng, Số liệu, Khách & Tiền nạp) |
| **Thống kê** | Sheet **Thống kê**: tổng quan kỳ, số bài theo tuần, follower, theo thứ / nền tảng / người phụ trách, chi tiết từng Page, top bài — **kèm biểu đồ Excel** (sửa số trong bảng thì biểu đồ đổi theo) |
| **Cả 2 (1 file)** | Sheet Thống kê đứng đầu, sau đó các sheet danh sách |

- **Khoảng ngày**: mặc định là kỳ đang xem ở tab Thống kê, chọn lại được. Thống kê bắt buộc có kỳ (tối đa 366 ngày); Danh sách để trống = toàn bộ dữ liệu.
- **Bộ lọc**: đúng bộ lọc đang áp dụng trên trang (hiện sẵn trong hộp để kiểm tra trước khi xuất).
- Kiểu **Thống kê / Cả 2** cần quyền xem tab Thống kê.

Sheet trong kiểu **Danh sách**:

- Sheet **Page** và **Bài đăng** — luôn có.
- Sheet **Số liệu** — khi bạn có quyền xem số liệu.
- Sheet **Khách & Tiền nạp** — khi bạn có quyền xem Thống kê **và** có phạm vi xem khách hàng; cột tiền chỉ có khi qua đủ điều kiện ở mục *Quy tắc*.
- Mỗi sheet tối đa **20.000 dòng**; vượt quá sẽ có ghi chú, hãy thu hẹp bộ lọc để xuất phần còn lại.

## Nhắc việc tự động

Hệ thống gửi thông báo cho **mọi người phụ trách** Page (tắt/bật trong trang tuỳ chọn thông báo):

- **Page im lặng**: khi Page vượt các mốc **3, 7, 14 và 30 ngày** chưa đăng — mỗi mốc nhắc đúng một lần.
- **Nguy cơ trễ tuần**: lần đầu Page rơi vào trạng thái nguy cơ trong tuần — nhắc một lần mỗi tuần.

Thông báo chỉ gửi **sau 17:00 giờ Việt Nam** cho Page chưa đăng hôm nay, để bạn có cả ngày để đăng. Bấm thông báo sẽ mở thẳng khung chi tiết của Page.

## Quy tắc & lưu ý nghiệp vụ

- **Link Page không được trùng** với Page khác trong hệ thống (dấu `/` ở cuối được bỏ qua khi so sánh).
- **Chỉ Page còn hoạt động mới được tính** vào thống kê, thẻ KPI, tab **Hôm nay** và nhắc việc. Page đã **lưu trữ** hoặc có tình trạng chặn (như *Tạm ngừng*, *Bị khoá*, *Đã bỏ*) bị loại ra. Muốn tạm ngừng một Page, đổi **Tình trạng Page** sang *Tạm ngừng*.
- Người tạo Page mặc định là người phụ trách. Chỉ người có quyền Sửa Fanpage phạm vi **Phòng ban** hoặc **Tất cả** mới giao Page cho người khác (phòng ban: chỉ giao trong phòng ban mình quản lý).
- **Nền tảng, Tình trạng đã khoá** không chọn được cho dữ liệu mới; dữ liệu cũ vẫn hiện đúng. Các danh mục này không xoá được.
- **Bài đăng và số liệu không ai xoá được** (kể cả Admin). **Xoá Page, ghi chú** mặc định chỉ **Admin**. Chỉ xoá được Page **đã lưu trữ** (lưu trữ trước, rồi xoá ở tab **Đã lưu trữ**). Xoá Page sẽ xoá luôn toàn bộ bài đăng, ghi chú và số liệu của Page đó — nên ưu tiên chỉ **Lưu trữ**.
- **Tiền nạp theo Page** chỉ hiện khi **đủ cả bốn điều kiện**: có quyền xem tiền nạp theo Page; khách nằm trong phạm vi xem khách hàng của bạn; tab **Tiền nạp** của khách hàng không bị Admin ẩn với bạn; và chỉ hiển thị **Tổng nạp**. Thiếu một điều kiện thì cột tiền **biến mất hoàn toàn** (không hiện số 0).

## Vì sao tôi không thấy …?

- **Không thấy nút thêm / sửa bài đăng hay số liệu**: đây là chủ ý — số liệu chỉ do bot quét ghi.
- **Không thấy tab Thống kê / Xếp hạng, hoặc nút Xuất Excel, Nền tảng, Tình trạng**: tài khoản của bạn chưa được cấp quyền tương ứng — nhờ Admin kiểm tra ở trang **Phân quyền**.
- **Không thấy Page của đồng nghiệp**: phạm vi của bạn là *Của tôi* hoặc *Phòng ban*.
- **Không thấy cột Tiền nạp**: thiếu một trong bốn điều kiện ở mục *Quy tắc* — đây là chủ ý để không lộ dữ liệu.
- **Số khách của tôi khác số của đồng nghiệp trên cùng Page**: số khách tính theo phạm vi khách hàng của từng người.
- **Không thấy tab Data khách hàng**: bạn chưa có quyền xem Khách hàng.
- **Page biến mất khỏi danh sách**: kiểm tra tab **Đã lưu trữ**, hoặc các bộ lọc đang bật.
- **Page không xuất hiện trong tab Hôm nay**: Page đã đăng hôm nay, đang ổn, hoặc đang tạm ngừng/lưu trữ.
- **Không nhận được nhắc việc**: chỉ gửi sau 17:00, cho Page chưa đăng hôm nay; kiểm tra thêm tuỳ chọn thông báo của bạn.

## Xem thêm

- [Quản lý UTM](/huong-dan/quan-ly-utm)
- [Khách hàng](/huong-dan/khach-hang)
- [Thông báo](/huong-dan/thong-bao)
