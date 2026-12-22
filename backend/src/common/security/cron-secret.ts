import { HttpException, HttpStatus } from '@nestjs/common';
import { timingSafeEqual } from 'crypto';

/**
 * [SECURITY-CRON-01] So sánh secret HẰNG THỜI GIAN. Trước đây 3 controller cron (periodic-tasks-cron, fanpages-cron,
 * zk-device-cron) so bằng `!==` - thời gian trả lời lộ dần từng ký tự đúng (timing attack), khác các cron khác
 * (`retention-cron`, `push-cron`, `fanpage-kpi-bot`) đã dùng `timingSafeEqual`.
 */
export function safeSecretEquals(
  provided: string | undefined | null,
  expected: string | undefined | null,
): boolean {
  if (!provided || !expected) return false;
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * Xác thực `CRON_SECRET` cho endpoint do dịch vụ Uptime bên ngoài gọi (vẫn nhận `?secret=` vì UptimeRobot/cron-job.org
 * đang cấu hình theo URL - xem JSDoc từng controller). Ưu tiên header `x-cron-secret` > `Authorization: Bearer` > query.
 * Thiếu `CRON_SECRET` -> 503 (fail-closed), sai -> 401. Thông báo lỗi GIỮ NGUYÊN như bản cũ.
 */
export function assertCronSecretAllowQuery(
  secretQuery?: string,
  secretHeader?: string,
  authorization?: string,
  env: NodeJS.ProcessEnv = process.env,
): void {
  const expected = env.CRON_SECRET;
  if (!expected) {
    throw new HttpException(
      'CRON_SECRET chưa được cấu hình trên server - liên hệ admin để bật endpoint này.',
      HttpStatus.SERVICE_UNAVAILABLE,
    );
  }
  const bearer = authorization?.startsWith('Bearer ')
    ? authorization.slice(7)
    : undefined;
  const provided =
    secretHeader ||
    bearer ||
    (typeof secretQuery === 'string' ? secretQuery : undefined);
  if (!safeSecretEquals(provided, expected)) {
    throw new HttpException('Secret không hợp lệ.', HttpStatus.UNAUTHORIZED);
  }
}
