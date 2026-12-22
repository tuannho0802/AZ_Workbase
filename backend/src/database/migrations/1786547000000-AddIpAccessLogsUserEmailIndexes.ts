import { MigrationInterface } from 'typeorm';

/**
 * USERS-IP-01 -> BỎ (USERS-IP-03). Bản đầu thêm 2 index vào `ip_access_logs` để tra "lần thử đăng nhập gần nhất".
 * Trên prod bảng này rất lớn và luôn bận (mọi request API đều ghi vào): CREATE INDEX kẹt khoá metadata, làm đứng prod,
 * rồi lần chạy lại liên tục báo "Lock wait timeout". Không cần index nữa: lần thử đăng nhập gần nhất giờ lưu thẳng trên
 * `users.last_attempt_*` (migration 1786548000000). Migration này giữ lại để hàng đợi migration không bị lệch, KHÔNG làm gì.
 * Máy nào đã lỡ tạo 2 index thì cứ để (vô hại).
 */
export class AddIpAccessLogsUserEmailIndexes1786547000000 implements MigrationInterface {
  name = 'AddIpAccessLogsUserEmailIndexes1786547000000';

  public async up(): Promise<void> {
    // cố ý để trống
  }

  public async down(): Promise<void> {
    // cố ý để trống
  }
}
