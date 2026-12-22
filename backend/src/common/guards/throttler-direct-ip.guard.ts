import {
  ExecutionContext,
  HttpException,
  HttpStatus,
  Injectable,
} from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';
import type { ThrottlerLimitDetail } from '@nestjs/throttler';
import { getDirectClientIp } from '../security/client-ip';

/**
 * [SECURITY-RL-02] Rate-limit theo IP TRỰC TIẾP cho các route trình duyệt gọi THẲNG BE (`/auth/login`, `/auth/refresh`).
 *
 * Khác `ThrottlerBehindProxyGuard`: KHÔNG đọc header `x-az-client-ip` (client tự gắn được) mà chỉ `req.ip` (đã qua
 * `trust proxy: 1`, Vercel edge ghi đè X-Forwarded-For nên không giả mạo được) - cùng nguồn IP với khoá đăng nhập theo IP.
 *
 * Đây là lớp CHẶN DỒN DẬP rẻ (bộ nhớ, trước mọi query DB/bcrypt), bổ sung - KHÔNG thay thế - khoá theo tài khoản/IP lưu
 * DB (`login-ip-block.service.ts`). Lưu ý: storage mặc định của throttler là in-memory -> trên serverless mỗi instance
 * đếm riêng; giới hạn thật cho DDoS phải đặt thêm ở tầng edge (Vercel Firewall rate-limit rule, xem báo cáo bảo mật).
 *
 * Khi vượt ngưỡng trả 429 kèm `code=RATE_LIMITED` + `retryAfterSeconds` (FE login đã hiển thị banner đếm ngược theo
 * `retryAfterSeconds` cho mọi 429).
 */
@Injectable()
export class ThrottlerDirectIpGuard extends ThrottlerGuard {
  protected getTracker(req: Record<string, any>): Promise<string> {
    return Promise.resolve(getDirectClientIp(req) ?? req.ip ?? 'unknown');
  }

  protected throwThrottlingException(
    _context: ExecutionContext,
    detail: ThrottlerLimitDetail,
  ): Promise<void> {
    const retryAfterSeconds = Math.max(
      1,
      Math.ceil(detail.timeToBlockExpire || detail.timeToExpire || 1),
    );
    return Promise.reject(
      new HttpException(
        {
          statusCode: HttpStatus.TOO_MANY_REQUESTS,
          code: 'RATE_LIMITED',
          retryAfterSeconds,
          message: `Quá nhiều yêu cầu từ địa chỉ IP này. Vui lòng thử lại sau ${retryAfterSeconds} giây.`,
        },
        HttpStatus.TOO_MANY_REQUESTS,
      ),
    );
  }
}
