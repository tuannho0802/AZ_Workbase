import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * STATS-SYNC-02: khách đang "Đã chốt" nhưng `closed_date` trống không bao giờ được đếm vào "Chốt thành công" của
 * kỳ nào (thẻ thống kê + khối "Thống kê theo giai đoạn" ở /customers đều tính theo `closed_date`), nên số chốt theo
 * tháng lệch hẳn với số "Đã chốt" toàn hệ thống. Nguyên nhân: tạo mới / import Excel ở trạng thái Đã chốt không tự
 * đặt Ngày chốt (code đã sửa), chỉ đổi trạng thái qua Sửa / đổi hàng loạt mới đặt.
 *
 * Điền `closed_date` cho các khách đó (CHỈ những dòng đang trống, không đụng ngày đã có), ưu tiên:
 *   1. Ngày (giờ VN) của lần gần nhất Nhật ký hệ thống ghi khách chuyển sang `status = 'closed'`.
 *   2. Ngày nhập (`input_date`) - trường hợp tạo / import thẳng ở trạng thái Đã chốt.
 *   3. Ngày tạo (giờ VN).
 * Idempotent; down() không hoàn tác được (không biết dòng nào trước đây trống) nên để trống.
 */
export class BackfillCustomersClosedDate1786546000000 implements MigrationInterface {
  name = 'BackfillCustomersClosedDate1786546000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`
      UPDATE customers c
        LEFT JOIN (
          SELECT l.entity_id AS customer_id, MAX(l.created_at) AS closed_at
            FROM audit_logs l
           WHERE l.entity_type = 'customer'
             AND l.entity_id > 0
             AND JSON_UNQUOTE(JSON_EXTRACT(l.new_data, '$.status')) = 'closed'
             AND (l.old_data IS NULL OR COALESCE(JSON_UNQUOTE(JSON_EXTRACT(l.old_data, '$.status')), '') <> 'closed')
           GROUP BY l.entity_id
        ) a ON a.customer_id = c.id
         SET c.closed_date = COALESCE(DATE(DATE_ADD(a.closed_at, INTERVAL 7 HOUR)), c.input_date, DATE(DATE_ADD(c.created_at, INTERVAL 7 HOUR)))
       WHERE c.status = 'closed'
         AND c.closed_date IS NULL
    `);
  }

  public async down(): Promise<void> {
    // Không hoàn tác: không phân biệt được ngày do migration điền với ngày người dùng nhập sau đó.
  }
}
