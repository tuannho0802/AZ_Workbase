# Tab "Lịch sử cập nhật" trong Chi tiết khách hàng

Đọc `audit_logs` (Nhật ký hệ thống) của RIÊNG 1 khách: ai làm gì, lúc nào, dữ liệu trước / sau.

## Luồng dữ liệu

- `audit_logs.customer_id` (migration `AddAuditLogsCustomerId1786545000000`, index `(customer_id, created_at)`).
  - Log `entity_type='customer'` tự gắn `customer_id = entity_id` (sửa / tạo / xoá / khôi phục khách, chia data hàng loạt, đổi trạng thái hàng loạt, nhóm liên kết).
  - Log ghi chú / phiếu nạp / phiếu rút / lượt chia data truyền `options.customerId` vào `AuditService.logAction(..., { customerId })` -> vẫn thuộc khách kể cả khi ghi chú / phiếu đã bị xoá cứng.
  - Backfill log cũ: theo `entity_id` (khách) hoặc JOIN bảng gốc (bản ghi con còn tồn tại).
- Code chạy được cả khi CHƯA chạy migration: `AuditService.hasCustomerIdColumn()` (cache) -> thiếu cột thì ghi log như cũ, API lịch sử dùng truy vấn JOIN dự phòng.
- API: `GET /customers/:id/history?page&limit&userId&action` (`customers.view`). Trả `data`, `total`, `performers` (người thực hiện + số thao tác), `actions` (loại thao tác + số lượng).

## Quyền và ẩn / hiện

- Cùng cổng phạm vi xem khách với API nạp / rút / chia data (`CustomerAccessHelper.applyViewFilter`): ngoài phạm vi -> 404.
- `tab:history` (trang Vị trí > Hiển thị dữ liệu) -> ẩn tab ở FE và API trả 403.
- Tab đang ẩn với người xem thì log tương ứng bị loại: `tab:deposits` (phiếu nạp), `tab:withdrawals` (phiếu rút), `tab:assignments` (lượt chia data + ASSIGN_CUSTOMER), `tab:groups` (SET_CUSTOMER_GROUP_MEMBERSHIP).
- Field đang ẩn bị bỏ khỏi dữ liệu trước / sau của log khách: Sales phụ trách, Marketing phụ trách, Ngày nhận khách, Ngày chốt.

## Spec

| Id | Nội dung | File |
|---|---|---|
| CH-LOG-01..04 | Gắn `customer_id` khi ghi log; chưa có cột thì ghi như cũ; log không thuộc khách không đụng cột | `audit/audit.service.spec.ts` |
| CH-01..07 | Truy vấn theo khách, JOIN dự phòng, 404 ngoài phạm vi, 403 khi ẩn tab, lọc tab / field ẩn, tham số rác | `customers/customer-history.service.spec.ts` |
| CH-ROUTE-01 | Route + quyền `customers.view`, id rác -> 400 | `customers/customers-withdrawals.controller.spec.ts` |
| CH-FE-01..04 | Hiển thị, xem chi tiết trước / sau, lọc người thực hiện, trạng thái trống | `frontend/.../CustomerHistoryTab.test.tsx` |

## Giới hạn

- Log của ghi chú / phiếu nạp / phiếu rút đã bị xoá cứng TRƯỚC khi chạy migration không truy ngược được về khách.
- Lịch sử liên kết Công việc định kỳ nằm ở bảng riêng (`periodic_task_audit_logs`), không thuộc tab này.
