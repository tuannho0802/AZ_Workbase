---
title: Nhân viên
slug: nhan-vien
sortOrder: 110
published: false
roles: []
positions: []
departments: []
permissions: [users.view]
---

## Trang này để làm gì

Trang **Quản lý nhân viên** là nơi tạo và quản lý tài khoản đăng nhập: thêm nhân viên, sửa vai trò / phòng ban / vị trí, khoá hoặc mở tài khoản, đặt lại mật khẩu, **duyệt hoặc từ chối** người tự đăng ký, và xoá tài khoản (có thùng rác để khôi phục). Trang có 3 tab: **Danh sách nhân viên**, **Chờ duyệt đăng ký** và **Đã xoá**.

## Ai dùng được & thấy gì

Vào trang cần quyền **Xem nhân viên** (`users.view`). Mỗi việc trên trang cần thêm một quyền riêng:

- **Thêm, Sửa, Reset Pass, Duyệt, Từ chối** cần `users.manage`.
- **Xoá**, tab **Đã xoá** và **Khôi phục** cần `users.delete`; **Xoá vĩnh viễn** cần thêm quyền riêng `users.hard_delete`.
- Cột và nút **Thiết bị** (xem thiết bị đang đăng nhập của người khác, đăng xuất cưỡng bức) cần quyền riêng `users.sessions`. **Mặc định chỉ Admin có**; Admin cấp thêm cho vai trò khác ở trang **Phân quyền** (phạm vi toàn hệ thống hoặc theo phòng ban). Có `users.manage` mà không có `users.sessions` thì không thấy cột này.

Theo cấu hình mặc định: Admin, Assistant và Manager có `users.view` và `users.manage`; **chỉ Admin có `users.delete` và `users.hard_delete`**. Employee không có quyền nào ở trên (mục menu ẩn; nếu gõ thẳng đường dẫn sẽ bị đưa về trang Khách hàng kèm thông báo “Bạn không có quyền truy cập trang này”). Admin có thể đổi các quyền này ở trang **Phân quyền**, nên bảng dưới là *mặc định*.

Phạm vi nhân viên bạn thấy và quản lý phụ thuộc **phạm vi** của quyền, không phải tên vai trò:

- **Toàn bộ** (mặc định của Admin, Assistant): thấy và quản lý mọi nhân viên.
- **Phòng ban** (mặc định của Manager): chỉ thấy nhân viên thuộc phòng ban mình **quản lý**, cộng với **chính mình**. Phòng ban “mình quản lý” là phòng ban bạn được gán làm Quản lý ở trang Phòng ban, **không nhất thiết là phòng ban bạn thuộc về**.

```az-demo
user-actions-by-viewer
```

```az-demo
users-table viewer=admin
```

```az-demo
users-table viewer=manager
```

Dữ liệu trong mẫu là giả định. Ở bản Manager, bảng chỉ có nhân viên phòng “Kinh doanh 1” (phòng người đó quản lý) và không có tab **Đã xoá**.

## Bắt đầu nhanh

**Thêm một nhân viên**

1. Ở tab **Danh sách nhân viên**, bấm **Thêm nhân viên**.
2. Nhập **Email**, **Họ và tên**, **Mật khẩu**, chọn **Hạn mật khẩu** (**Vô hạn** hoặc **Có hạn** + số ngày), chọn **Vai trò** (và **Phòng ban**, **Vị trí** nếu cần).
3. Bấm **OK**. Nhân viên đăng nhập bằng email và mật khẩu bạn vừa đặt, nhưng sẽ **bị yêu cầu đổi mật khẩu ngay lần đăng nhập đầu tiên** (xem mục *Mật khẩu được cấp & hạn mật khẩu*).

**Sửa một nhân viên**: bấm **Sửa** ở dòng đó, đổi thông tin rồi bấm **OK**.

**Duyệt người tự đăng ký**: chuyển sang tab **Chờ duyệt đăng ký**, bấm **Duyệt**, kiểm tra lại vai trò / phòng ban / vị trí rồi bấm **Xác nhận duyệt**.

## Cửa sổ Thêm / Sửa nhân viên

```az-demo
user-form mode=create viewer=admin
```

```az-demo
user-form mode=edit viewer=manager
```

| Ô | Ý nghĩa |
|---|---|
| **Email** | Là tên đăng nhập. **Khoá khi Sửa**, không đổi được ở đây. Email đã tồn tại sẽ báo lỗi. |
| **Mã nhân viên** | Để trống thì hệ thống tự sinh mã kế tiếp (AZ001, AZ002...). Tự nhập thì chỉ gồm chữ, số, dấu gạch ngang, tối đa 20 ký tự, và **không được trùng** mã đã có. |
| **Họ và tên** | Bắt buộc, ít nhất 2 ký tự. |
| **Số điện thoại** | Không bắt buộc. Nếu nhập phải là số Việt Nam hợp lệ (bắt đầu 09, 08, 07, 03 hoặc 05, đủ 10 số). |
| **Mật khẩu** | Chỉ có khi **Thêm mới**. Tối thiểu 8 ký tự, có chữ hoa, chữ thường, số và ký tự đặc biệt. Muốn đổi mật khẩu người đã có tài khoản, dùng nút **Reset Pass**. |
| **Hạn mật khẩu** | Chỉ có khi **Thêm mới**. **Vô hạn** (mặc định) hoặc **Có hạn** với số ngày từ 1 đến 365 (khi chọn **Có hạn** ô số ngày mặc định là 90). Dù chọn gì, nhân viên vẫn phải đổi mật khẩu ở lần đăng nhập đầu tiên. |
| **Vai trò** | Bắt buộc. Danh sách lấy từ các vai trò đang có (kể cả vai trò Admin đã tạo thêm). **Chỉ Admin mới thấy và gán được vai trò Admin**; Assistant và Manager không có lựa chọn này. |
| **Phòng ban** | Phòng ban nhân viên thuộc về. Với Manager (phạm vi Phòng ban) khi **Thêm mới** thì **bắt buộc chọn** một phòng ban mình quản lý. |
| **Vị trí** | Không bắt buộc, không cần cùng phòng ban đã chọn. Xoá lựa chọn rồi lưu để gỡ vị trí cũ. |
| **Người duyệt nghỉ phép (ngoại lệ)** | Chỉ dùng khi nhân viên này cần một Manager cụ thể duyệt nghỉ phép dù không cùng phòng ban với Manager đó. Để trống = duyệt theo Manager của phòng ban như bình thường. Chỉ liệt kê người có vai trò Manager. Chỉ ảnh hưởng module Nghỉ phép. |
| **Trạng thái** | **Hoạt động** hoặc **Khóa**. Tài khoản bị khoá không đăng nhập được. |
| **Root Admin** | Chỉ hiện với **Root Admin**, và chỉ khi Vai trò đang chọn là Admin. Xem mục “Root Admin” bên dưới. |

```az-demo
user-form mode=edit viewer=root
```

## Giải thích bảng danh sách

- **Mã NV**: mã nhân viên; dòng chưa có mã hiện “—”.
- **Chức vụ**: vai trò của nhân viên, tô màu theo màu Admin đặt cho vai trò đó. Người là Root Admin có thêm nhãn vàng **Root Admin**.
- **Phòng ban**, **Vị trí**: hiện “-” nếu chưa gán.
- **Trạng thái**: **Đang hoạt động** (xanh), **Không hoạt động** (đỏ, tài khoản bị khoá), **Đang chờ duyệt** (cam) hoặc **Đã bị từ chối** (đỏ).
- **Bộ lọc** phía trên bảng: ô **Tìm theo tên, email, mã NV...**, và các ô **Vai trò**, **Phòng ban**, **Vị trí**, **Trạng thái**. Đổi bộ lọc thì bảng quay về trang 1. Ô tìm kiếm hiện **chỉ tìm theo tên và email**, dù gợi ý trong ô có ghi “mã NV”.
- **Làm mới**: tải lại trang.
- Trên điện thoại, mỗi nhân viên hiện thành một thẻ với cùng các nút **Sửa**, **Reset Pass** và nút xoá (hình thùng rác).

## Các thao tác trên một nhân viên

| Nút | Ai thấy | Việc làm |
|---|---|---|
| **Sửa** | Có `users.manage`, và nhân viên đó nằm trong phạm vi của bạn | Mở cửa sổ **Sửa thông tin nhân viên**. |
| **Reset Pass** | Như **Sửa** | Mở **Đặt lại mật khẩu cho: ...**, nhập **Mật khẩu mới** (ít nhất 8 ký tự), chọn **Hạn mật khẩu** (**Vô hạn** hoặc **Có hạn** + số ngày) và xác nhận. Người đó dùng mật khẩu mới ở lần đăng nhập kế tiếp và **bị yêu cầu đổi lại ngay** lúc đó. |
| **Xoá** | Có `users.delete` (mặc định chỉ Admin) | Chuyển tài khoản vào **thùng rác** (xoá mềm). **Không hiện** với chính bạn và với Root Admin. |

Xoá mềm không mất dữ liệu: người đó **không đăng nhập được ngay lập tức**, dữ liệu vẫn giữ nguyên, và có thể khôi phục ở tab **Đã xoá**.

Nút **Sửa** và **Reset Pass** có thể vẫn hiện trên một số dòng, nhưng hệ thống sẽ **từ chối** khi bạn lưu trong các trường hợp sau:

- Bạn **không phải Admin** mà thao tác lên **tài khoản Admin** (sửa thông tin, đổi vai trò, chuyển **Khóa**, đặt lại mật khẩu hay mở khoá đăng nhập). Chỉ Admin làm được việc này với tài khoản Admin.
- Bạn là Admin nhưng **không phải Root Admin** mà đặt lại mật khẩu hoặc chuyển **Khóa** một **Root Admin**.
- Bạn bấm **Reset Pass** cho **chính mình**. Muốn đổi mật khẩu của mình, dùng **Đổi mật khẩu** ở trang [Profile](/huong-dan/profile) (phải nhập mật khẩu hiện tại).

## Mật khẩu được cấp & hạn mật khẩu

- **Tài khoản bạn tạo** (nút **Thêm nhân viên**) và tài khoản vừa được **Reset Pass** đều bị buộc đổi mật khẩu ở lần đăng nhập kế tiếp: người đó bị đưa sang trang **Đổi mật khẩu để tiếp tục**, nhập **Mật khẩu được cấp** (mật khẩu bạn đặt), **Mật khẩu mới** và nhập lại.
- Máy chủ **chặn cả các thao tác khác** cho tới khi họ đổi xong, không chỉ ẩn trang trên giao diện. Họ vẫn đăng xuất và xem hồ sơ của mình được.
- **Hạn mật khẩu**: chọn **Có hạn** thì sau số ngày đã chọn kể từ lần đổi mật khẩu gần nhất, người đó bị buộc đổi lại. Mỗi lần đổi xong, hạn mới được tính lại với **cùng số ngày**. Chọn **Vô hạn** thì mật khẩu không bao giờ hết hạn.
- **Tự đăng ký** (rồi được duyệt) không bị buộc đổi mật khẩu và không có hạn.
- Tài khoản có từ **trước** khi có tính năng này không bị ép đổi mật khẩu.
- Mọi mật khẩu mới (tạo, đặt lại, tự đổi, đăng ký) đều phải **ít nhất 8 ký tự** có chữ hoa, chữ thường, số và ký tự đặc biệt. Người đang dùng mật khẩu ngắn hơn không bị ép đổi, quy tắc chỉ áp khi họ đặt mật khẩu mới.
- Đổi mật khẩu bắt buộc xong, các thiết bị khác của người đó phải đăng nhập lại, và việc đổi được ghi vào **Nhật ký hệ thống**.

## Chặn IP chủ động (tab IP bị khoá)

Chỉ hiện khi bạn có quyền quản lý nhân viên **phạm vi toàn hệ thống** (Admin mặc định có).

- Thấy một IP đáng ngờ (dò nhiều email, quốc gia lạ)? Ở tab **IP bị khoá**, bấm **Chặn IP** ngay trên dòng của IP đó, hoặc **Chặn IP mới** ở khối **IP bị chặn chủ động** để nhập IP tay.
- Chọn **thời hạn** (1 giờ, 24 giờ, 7 ngày, 30 ngày, vĩnh viễn) và ghi **lý do**. Nên đặt hạn thay vì vĩnh viễn.
- IP bị chặn **không đăng nhập và không làm mới phiên được ngay**, kể cả khi mật khẩu đúng. Người bị chặn chỉ thấy thông báo chung, không biết lý do hay thời hạn.
- **Gỡ chặn** bất kỳ lúc nào ở cùng khối. Một IP không thể vừa bị chặn vừa nằm trong whitelist: chặn sẽ tự gỡ whitelist, thêm whitelist sẽ tự gỡ chặn.
- Hệ thống **không cho** chặn IP hiện tại của chính bạn hoặc IP nội bộ (để không tự khoá mình).
- Lưu ý: nếu IP là mạng dùng chung (văn phòng, 4G), **mọi người** sau IP đó đều bị chặn. Phiên đang mở bị đẩy ra ở lần làm mới phiên kế tiếp, không phải tức thì.
- Ở khối **IP được miễn khoá**, bấm vào **ghi chú** (hoặc biểu tượng bút chì cạnh ghi chú) để sửa, nhấn Enter để lưu. Xoá hết chữ rồi Enter là xoá ghi chú. Mỗi lần sửa được ghi vào Hoạt động bảo mật.

## IP đăng nhập của từng tài khoản

Cũng chỉ hiện với người quản lý nhân viên **phạm vi toàn hệ thống**. Cột **IP đăng nhập** có ở tab **Danh sách nhân viên**, **Chờ duyệt đăng ký** (tên cột **IP đăng ký / đăng nhập**) và **Đã xoá**:

- **Đăng nhập**: IP của lần đăng nhập thành công gần nhất.
- **Thử đăng nhập**: lần gần nhất có người đăng nhập bằng email này, kèm kết quả (sai mật khẩu, bị từ chối vì đang chờ duyệt, IP đang bị khoá...). Nhờ dòng này mà tài khoản **chưa vào được lần nào** (vd tài khoản lạ tự đăng ký) vẫn thấy IP.
- **Đăng ký**: IP lúc tự đăng ký (tài khoản đăng ký từ bản cập nhật này trở đi).
- **Chưa xác nhận IP**: hệ thống chưa có IP nào của tài khoản này (thường là tài khoản cũ, từ trước khi hệ thống bắt đầu lưu IP). Chỉ cần người đó thử đăng nhập một lần là IP sẽ hiện.
- Bấm **Chặn** cạnh một IP để chặn vĩnh viễn IP đó ngay (gỡ được ở tab **IP bị khoá**). IP nội bộ không có nút Chặn.

## Duyệt đăng ký mới

Người tự đăng ký ở trang đăng nhập **luôn** vào trạng thái **Đang chờ duyệt** với vai trò Employee, và chưa đăng nhập được. Tab **Chờ duyệt đăng ký** liệt kê họ, kèm **Mã NV**, **Liên hệ**, **Phòng ban đăng ký**, **Vị trí đăng ký** và **Ngày đăng ký**; chữ **Chưa chọn** nghĩa là người đó bỏ trống ô đó. Số trên tab cho biết còn bao nhiêu người đang chờ.

- **Duyệt**: mở cửa sổ **Duyệt tài khoản**, cho phép bạn **chốt lại Vai trò, Phòng ban, Vị trí** chính thức (không phải cứ theo ý người đăng ký) rồi bấm **Xác nhận duyệt**. Từ lúc này người đó đăng nhập được.
- **Từ chối**: mở cửa sổ **Từ chối tài khoản**, có ô **Lý do từ chối (không bắt buộc)**. Tài khoản bị từ chối **không còn trong Danh sách nhân viên**, không đăng nhập được, và được chuyển vào tab **Đã xoá** kèm nhãn “Bị từ chối đăng ký” và lý do.
- Manager (phạm vi Phòng ban) chỉ thấy và chỉ duyệt / từ chối được người đăng ký vào **phòng ban mình quản lý**. Nếu Manager đổi phòng ban lúc duyệt, phòng ban mới cũng phải là phòng ban mình quản lý. Chỉ Admin duyệt được ai đó thành vai trò Admin.
- Mỗi người chỉ xử lý được một lần: tài khoản đã duyệt hoặc đã từ chối thì không còn ở trạng thái chờ. Nếu hai người cùng bấm Duyệt / Từ chối một tài khoản, người bấm sau sẽ được báo là tài khoản đã được xử lý.
- Người **đang chờ duyệt** chưa xuất hiện trong các ô chọn nhân viên ở những trang khác (giao việc, chia data...) cho tới khi được duyệt.

## Thùng rác: tab Đã xoá

Chỉ người có `users.delete` thấy tab này; nút **Xoá vĩnh viễn** trong tab chỉ hiện với người có thêm `users.hard_delete`. Mỗi dòng cho biết **Đã xoá lúc**, **Người xoá**, **Lý do xoá** (có nội dung khi là tài khoản bị từ chối đăng ký) và **IP đăng nhập** (nếu bạn có quyền xem). Bảng rộng thì cuộn ngang, cột **Thao tác** (Khôi phục / Xoá vĩnh viễn) luôn ghim bên phải.

- **Khôi phục**: tài khoản đăng nhập được lại và quay về **Danh sách nhân viên**. Riêng tài khoản từng bị **từ chối đăng ký** thì khi khôi phục sẽ quay về **Đang chờ duyệt** để duyệt lại, chứ không tự có quyền đăng nhập.
- **Xoá vĩnh viễn**: chỉ làm được với tài khoản **đã ở thùng rác** (phải xoá mềm trước). **Không thể hoàn tác.** Khách hàng, khoản nạp và các dữ liệu khác đang đứng tên người đó sẽ **chuyển sang cho chính bạn** (người bấm xoá); lịch sử giao nhận data liên quan đến người đó bị xoá hẳn. Hãy chắc chắn trước khi bấm **Tôi hiểu, xoá vĩnh viễn**.

## Root Admin

**Root Admin** là Admin đặc biệt luôn giữ đủ quyền dù ma trận phân quyền của vai trò Admin có bị sửa hay thu hồi thế nào. Có thể có nhiều Root Admin.

- Chỉ **Root Admin** thấy công tắc **Root Admin** ở cửa sổ Thêm / Sửa, và chỉ khi Vai trò đang chọn là Admin.
- Mỗi lần **đổi** trạng thái Root Admin của ai đó, bạn phải nhập lại **Mật khẩu hiện tại của bạn** (mật khẩu của chính bạn, không phải của người kia).
- Bạn **không tự đổi** được trạng thái Root Admin của chính mình, phải nhờ Root Admin khác.
- Không gỡ được **Root Admin cuối cùng** của hệ thống; phải chỉ định ít nhất một người khác trước.
- Tài khoản Root Admin **không xoá được** (cả xoá mềm lẫn xoá vĩnh viễn) cho tới khi gỡ trạng thái Root Admin.
- Chỉ **Root Admin** mới **đặt lại mật khẩu** hoặc **khoá** (chuyển Trạng thái sang **Khóa**) một Root Admin khác. Admin thường không làm được hai việc này.

## Quy tắc & lưu ý

- **Không tự làm với chính mình**: bạn không tự đổi **Vai trò** của mình (ô **Vai trò** bị khoá khi bạn sửa chính mình), không tự chuyển mình sang **Khóa** (ô **Trạng thái** ẩn khi bạn sửa chính mình), không tự **Reset Pass** cho mình, và không tự xoá mình. Cần thì nhờ người khác có quyền.
- **Chỉ Admin quản lý được tài khoản Admin**: Assistant, Manager và các vai trò khác dù có `users.manage` phạm vi Toàn bộ cũng không sửa, đặt lại mật khẩu, khoá hay mở khoá đăng nhập cho tài khoản Admin.
- **Phòng ban khi sửa (Manager)**: Manager chỉ chuyển được nhân viên sang phòng ban mình quản lý.
- **Đổi có hiệu lực nhanh**: khi bạn đổi vai trò, phòng ban hoặc khoá một tài khoản, quyền của người đó cập nhật gần như ngay (trong khoảng vài giây).
- **Ai làm gì được ghi vào Nhật ký hệ thống**: tạo, sửa, duyệt, từ chối, đặt lại mật khẩu, xoá, khôi phục và xoá vĩnh viễn.
- **Người duyệt nghỉ phép (ngoại lệ) nên đặt ở bước Sửa**: ô này có cả ở cửa sổ **Thêm nhân viên mới**, nhưng hiện máy chủ chỉ nhận giá trị này khi **Sửa**. Nếu chọn ngay lúc thêm mà bị báo lỗi, hãy bỏ trống, tạo xong rồi bấm **Sửa** để chọn.
- Danh sách phân trang, mặc định 20 dòng mỗi trang.

## Vì sao tôi không thấy …?

- **Không thấy mục Nhân viên trong menu**: tài khoản của bạn chưa có quyền `users.view`. Nhờ Admin cấp ở trang **Phân quyền**.
- **Thấy danh sách nhưng không có nút Sửa / Reset Pass / Thêm nhân viên**: bạn có xem nhưng chưa có `users.manage`.
- **Không thấy cột/nút Thiết bị**: chưa có `users.sessions` (mặc định chỉ Admin). Manager cũng không đăng xuất được thiết bị của Admin.
- **Không thấy nút Xoá hay tab Đã xoá**: chưa có `users.delete` (mặc định chỉ Admin). Không thấy nút **Xoá vĩnh viễn**: chưa có `users.hard_delete`.
- **Không thấy nút Xoá ở một dòng**: dòng đó là chính bạn hoặc là Root Admin.
- **Manager không thấy một nhân viên**: người đó không thuộc phòng ban bạn **quản lý** (kể cả khi bạn cùng thuộc phòng ban đó nhưng không được gán làm Quản lý). Nhờ Admin kiểm tra ở trang **Phòng ban**.
- **Không thấy người vừa đăng ký trong Danh sách nhân viên**: họ đang ở tab **Chờ duyệt đăng ký**, hoặc đã bị từ chối nên nằm ở **Đã xoá**.
- **Không chọn được vai trò Admin**: chỉ Admin được gán vai trò này.
- **Sửa hoặc Reset Pass một tài khoản Admin bị báo không có quyền**: chỉ Admin mới thao tác được trên tài khoản Admin (và chỉ Root Admin với tài khoản Root Admin). Nhờ Admin làm giúp.
- **Reset Pass cho chính mình bị từ chối**: dùng **Đổi mật khẩu** ở trang Profile.
- **Nhân viên báo bị bắt đổi mật khẩu khi vừa đăng nhập**: đúng thiết kế, vì tài khoản mới tạo, vừa Reset Pass hoặc mật khẩu đã hết hạn. Bảo họ nhập mật khẩu bạn cấp ở ô **Mật khẩu được cấp**.
- **Không sửa được Email**: Email là tên đăng nhập, bị khoá khi Sửa. Người dùng tự đổi email ở trang **Profile** nếu được cấp quyền.

## Xem thêm

- [Profile](/huong-dan/profile): người dùng tự đổi tên, số điện thoại, mật khẩu của mình.
- [Duyệt phép](/huong-dan/duyet-phep): “Người duyệt nghỉ phép (ngoại lệ)” ảnh hưởng ai duyệt đơn.
- [Thùng rác](/huong-dan/thung-rac): thùng rác khách hàng, khác với tab **Đã xoá** của nhân viên.
