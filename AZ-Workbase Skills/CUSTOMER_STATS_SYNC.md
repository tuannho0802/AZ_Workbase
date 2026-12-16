# Đồng bộ thẻ thống kê /customers theo một kỳ chung

Mọi thẻ phía trên trang Khách hàng tính theo **cùng một kỳ** với khối "Thống kê khách hàng theo giai đoạn" (một state `periodSelection`, một query `GET /customers/stats/period`). Mặc định **tháng hiện tại, trọn tháng** (ngày 1 → ngày cuối tháng).

| Thẻ | Số | Modal |
|---|---|---|
| Tổng khách hàng | Toàn bộ thời gian (không theo kỳ) | - |
| Khách mới (kỳ) | `current.input.entered` = khách có `inputDate` trong kỳ | `GET /customers/stats/today?from&to`: nhập trong kỳ (tối đa 1000 + tổng thật) + 50 gần nhất trước kỳ |
| Chốt thành công (kỳ) | `current.handled.closed` = status closed + `closedDate` trong kỳ | `GET /customers/stats/by-status?from&to`: Đã chốt trong kỳ / Nhập trong kỳ chưa chốt (+ tổng) |
| Tổng nạp / Đã rút / Nạp thực (kỳ) | `current.cash.*` | Modal nạp / rút / gộp, mở sẵn khoảng ngày của kỳ |

- Dải "Giai đoạn thống kê" ở đầu trang dùng chung `PeriodPicker` với khối bên dưới.
- `from/to` thiếu cả 2 = hành vi cũ (client cũ). Thiếu 1 đầu / sai định dạng / ngược / quá 1 năm -> 400 (`helpers/stats-window.util.ts`).

## Ngày chốt trống (STATS-SYNC-02)

Khách "Đã chốt" có `closed_date` trống không được đếm vào kỳ nào, nên "Chốt thành công" theo kỳ lệch với số Đã chốt toàn hệ thống.
- Nguyên nhân: tạo mới / import Excel ở trạng thái Đã chốt không đặt Ngày chốt. Đã sửa: tạo mới -> hôm nay; import -> Ngày nhập của dòng.
- Migration `BackfillCustomersClosedDate1786546000000` điền cho dữ liệu cũ (chỉ dòng đang trống): ngày (VN) Nhật ký ghi chuyển sang Đã chốt -> Ngày nhập -> ngày tạo.

## Spec

| Id | File |
|---|---|
| STATS-SYNC-01 (BE) | `customers/customers-stats-select.spec.ts`, `customers/helpers/stats-window.util.spec.ts` |
| STATS-SYNC-02 (BE) | `customers/customers.service.spec.ts` (create), `customers/customers.import.service.spec.ts` |
| STATS-SYNC-01 (FE) | `components/customers/StatsCards.test.tsx`, `components/customers/StatModals.period.test.tsx` |

## Bổ sung 16/12/2026

- **CLICK-DRAWER-01**: tên khách trong các Modal thẻ thống kê (Khách mới, Chốt, Tổng nạp, Đã rút, Nạp thực) bấm được -> mở Drawer Chi tiết khách hàng (`CustomerNameLink`). Drawer đặt `zIndex` 1100 khi có Modal đang mở để nằm trên Modal; đóng Drawer là quay lại Modal. Spec: `StatModals.period.test.tsx`, `WithdrawalStatModals.test.tsx`.
- **DEP-FILTER-01**: bộ lọc bảng "Nạp tiền" (`depositStatus=deposited|not_deposited`): EXISTS / NOT EXISTS phiếu nạp, toàn bộ lịch sử. Áp ở `applyCustomerListFilters` nên dùng chung cho danh sách, định vị deep-link, Xuất Excel. Giá trị lạ -> 400 (DTO). Spec: `customers.service.spec.ts` (DEP-FILTER-01), `CustomerFilters.deposit.test.tsx`.
- Thẻ "Tổng khách hàng" giữ nguyên là toàn bộ thời gian.
