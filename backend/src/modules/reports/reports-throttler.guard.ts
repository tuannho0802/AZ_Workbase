import { Injectable } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';

/** Ngưỡng/phút/user cho 1 endpoint báo cáo TỔNG HỢP (mỗi request = hàng chục câu SQL aggregate). */
export const REPORT_AGGREGATE_LIMIT_PER_MIN = 60;
/** Ngưỡng/phút/user cho drill-down (danh sách/chi tiết khách - phân trang, tìm kiếm gọi dày hơn). */
export const REPORT_DRILLDOWN_LIMIT_PER_MIN = 120;
export const REPORT_THROTTLE_TTL_MS = 60_000;

/**
 * Rate-limit cho /reports/* theo TỪNG USER đã đăng nhập (không theo IP): cả văn phòng đi chung 1 IP NAT nên
 * chặn theo IP sẽ khoá nhầm mọi người; còn theo user thì 1 tài khoản bị chiếm / script spam không thể kéo
 * nghẽn DB. Fallback IP khi (lý thuyết) chưa có req.user. Phải đứng SAU JwtAuthGuard trong @UseGuards.
 *
 * ⚠️ Storage của ThrottlerModule là in-memory theo từng instance (serverless có thể nhiều instance) - đây là
 * lớp chặn "ứng dụng" tối thiểu; chặn DDoS thật cần thêm ở tầng edge/WAF.
 */
@Injectable()
export class ReportsThrottlerGuard extends ThrottlerGuard {
  protected getTracker(req: Record<string, any>): Promise<string> {
    const user = req.user as { id?: number | string } | undefined;
    const ip = req.ip as string | undefined; // req.ip (trust proxy) - KHÔNG tin header client tự gắn
    if (user?.id !== undefined && user.id !== null)
      return Promise.resolve(`user:${user.id}`);
    return Promise.resolve(`ip:${ip ?? 'unknown'}`);
  }
}
