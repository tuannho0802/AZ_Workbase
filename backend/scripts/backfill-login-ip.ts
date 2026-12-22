/**
 * USERS-IP-03: chạy lại RIÊNG phần backfill IP đăng nhập của migration 1786548000000 (khi lúc chạy migration bảng
 * `ip_access_logs` đang bận nên backfill bị bỏ qua). Chỉ ghi vào tài khoản còn trống; chạy bao nhiêu lần cũng được.
 * Dùng cùng biến môi trường DB với `npm run migration:run`.
 *   npm run backfill:login-ip
 */
import { AppDataSource } from '../src/database/data-source';
import { AddUsersLastAttemptIp1786548000000 } from '../src/database/migrations/1786548000000-AddUsersLastAttemptIp';

async function main(): Promise<void> {
  await AppDataSource.initialize();
  const q = AppDataSource.createQueryRunner();
  try {
    const cols: unknown[] = await q.query(
      `SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'last_attempt_ip'`,
    );
    if (!cols.length) throw new Error('Chưa có cột users.last_attempt_ip - chạy "npm run migration:run" trước.');
    await new AddUsersLastAttemptIp1786548000000().backfill(q);
  } finally {
    await q.release();
    await AppDataSource.destroy();
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
