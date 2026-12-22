import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * USERS-IP-01: trang Nhân viên hiện "Lần thử đăng nhập gần nhất" của từng tài khoản (kể cả tài khoản chờ duyệt / bị
 * từ chối / chưa đăng nhập thành công lần nào) = dòng `ip_access_logs` mới nhất theo `user_id` hoặc `email` ở
 * `endpoint = 'auth/login'`. Bảng chỉ có index theo IP / thời gian -> thêm 2 index để tra theo 1 trang user không
 * phải quét cả bảng (InnoDB kèm sẵn khoá chính `id` trong index nên `MAX(id)` đọc thẳng từ index).
 * Code chạy được khi chưa có index (chỉ chậm hơn). Idempotent.
 *
 * USERS-IP-02 (sự cố prod): bản đầu chạy `CREATE INDEX` thường trong transaction. Khi đang có câu SELECT dài trên bảng,
 * CREATE INDEX chờ khoá metadata VÔ HẠN và mọi INSERT log xếp hàng sau nó -> toàn bộ API đứng. Giờ:
 *  - `lock_wait_timeout = 5` giây: không lấy được khoá trong 5 s thì BỎ CUỘC, báo lỗi rõ, prod không bị kẹt;
 *  - `ALGORITHM=INPLACE, LOCK=NONE`: tạo index online, vẫn đọc/ghi bảng bình thường trong lúc tạo.
 * Lỗi khoá -> chạy lại `npm run migration:run` lúc ít người dùng (index nào tạo xong rồi sẽ được bỏ qua).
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

  private async withShortLockWait(q: QueryRunner, fn: () => Promise<void>): Promise<void> {
    const rows: Array<{ v: unknown }> = await q.query(`SELECT @@SESSION.lock_wait_timeout AS v`);
    const v = rows?.[0]?.v;
    await q.query(`SET SESSION lock_wait_timeout = 5`);
    try {
      await fn();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (/lock wait timeout/i.test(msg)) {
        throw new Error(
          `Bảng ip_access_logs đang bận nên chưa tạo được index (đã bỏ cuộc sau 5 giây để không làm kẹt prod). ` +
          `Hãy chạy lại "npm run migration:run" lúc ít người dùng. Lỗi gốc: ${msg}`,
        );
      }
      throw err;
    } finally {
      await q.query(`SET SESSION lock_wait_timeout = ?`, [Number(v) || 31536000]);
    }
  }

  public async up(q: QueryRunner): Promise<void> {
    await this.withShortLockWait(q, async () => {
      for (const [name, cols] of this.indexes) {
        if (await this.has(q, name)) continue;
        await q.query(`ALTER TABLE \`ip_access_logs\` ADD INDEX \`${name}\` ${cols}, ALGORITHM=INPLACE, LOCK=NONE`);
      }
    });
  }

  public async down(q: QueryRunner): Promise<void> {
    await this.withShortLockWait(q, async () => {
      for (const [name] of this.indexes) {
        if (await this.has(q, name)) await q.query(`ALTER TABLE \`ip_access_logs\` DROP INDEX \`${name}\`, ALGORITHM=INPLACE, LOCK=NONE`);
      }
    });
  }
}
