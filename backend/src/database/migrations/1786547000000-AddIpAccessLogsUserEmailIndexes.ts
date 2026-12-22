import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * USERS-IP-01: trang Nhân viên hiện "Lần thử đăng nhập gần nhất" của từng tài khoản (kể cả tài khoản chờ duyệt / bị
 * từ chối / chưa đăng nhập thành công lần nào) = dòng `ip_access_logs` mới nhất theo `user_id` hoặc `email` ở
 * `endpoint = 'auth/login'`. Bảng chỉ có index theo IP / thời gian -> thêm 2 index để tra theo 1 trang user không
 * phải quét cả bảng (InnoDB kèm sẵn khoá chính `id` trong index nên `MAX(id)` đọc thẳng từ index).
 * Code chạy được khi chưa có index (chỉ chậm hơn). Idempotent.
 */
export class AddIpAccessLogsUserEmailIndexes1786547000000 implements MigrationInterface {
  name = 'AddIpAccessLogsUserEmailIndexes1786547000000';

  private readonly indexes: Array<[string, string]> = [
    ['idx_ip_access_logs_user_endpoint', '(`user_id`, `endpoint`)'],
    ['idx_ip_access_logs_email_endpoint', '(`email`, `endpoint`)'],
  ];

  private async has(q: QueryRunner, name: string): Promise<boolean> {
    const rows = await q.query(
      `SELECT 1 FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'ip_access_logs' AND INDEX_NAME = ? LIMIT 1`,
      [name],
    );
    return !!rows?.length;
  }

  public async up(q: QueryRunner): Promise<void> {
    for (const [name, cols] of this.indexes) {
      if (!(await this.has(q, name))) await q.query(`CREATE INDEX \`${name}\` ON \`ip_access_logs\` ${cols}`);
    }
  }

  public async down(q: QueryRunner): Promise<void> {
    for (const [name] of this.indexes) {
      if (await this.has(q, name)) await q.query(`DROP INDEX \`${name}\` ON \`ip_access_logs\``);
    }
  }
}
