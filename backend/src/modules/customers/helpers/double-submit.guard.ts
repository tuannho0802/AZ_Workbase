import { EntityManager } from 'typeorm';

/**
 * Chống ghi TRÙNG phiếu nạp/rút do bấm "Lưu" 2 lần (double-click, mạng chậm bấm lại, FE retry).
 * Không có cột idempotency-key (tránh migration) -> coi 2 phiếu GIỐNG HỆT nhau (cùng khách, cùng người tạo,
 * cùng số tiền/ngày/sàn/ghi chú) tạo cách nhau <= cửa sổ này là 1 lần submit lặp.
 */
export const DOUBLE_SUBMIT_WINDOW_SECONDS = 10;

/**
 * Khoá hàng `customers` (SELECT ... FOR UPDATE) trong transaction hiện tại: mọi request ghi phiếu cho CÙNG 1
 * khách xếp hàng tuần tự, nên bước "đã có phiếu giống hệt chưa?" ngay sau đó không bị 2 request cùng lọt qua.
 */
export async function lockCustomerRow(
  em: EntityManager,
  customerId: number,
): Promise<void> {
  await em.query('SELECT id FROM customers WHERE id = ? FOR UPDATE', [
    customerId,
  ]);
}
