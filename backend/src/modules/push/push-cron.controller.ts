import {
  Controller,
  Get,
  Headers,
  HttpException,
  HttpStatus,
  Logger,
  Query,
} from '@nestjs/common';
import { ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { timingSafeEqual } from 'crypto';
import { PushDispatchService } from './push-dispatch.service';

/**
 * Gửi bù thông báo đẩy sau giờ yên lặng (PLAN_PUSH_NOTIFICATIONS mục 7). Gọi bởi dịch vụ Uptime mỗi 15-30 phút:
 *   GET https://<domain>/api/push-cron/catch-up?secret=<CRON_SECRET>   (hoặc header x-cron-secret / Bearer)
 * Endpoint RIÊNG vì `deadline-reminders` bị bỏ qua trước 18:00 giờ VN (main.ts) - không chạy được lúc 07:00.
 * Không có ping này vẫn gửi bù khi người đó có thông báo kế tiếp sau giờ yên lặng. Idempotent.
 */
@ApiTags('Cron')
@Controller('push-cron')
export class PushCronController {
  private readonly logger = new Logger(PushCronController.name);

  constructor(private readonly dispatch: PushDispatchService) {}

  @Get('catch-up')
  @ApiOperation({
    summary:
      'Gửi bù thông báo đẩy cho người vừa hết giờ yên lặng (CRON_SECRET)',
  })
  @ApiQuery({ name: 'secret', required: false })
  async catchUp(
    @Query('secret') secretQuery?: string,
    @Headers('x-cron-secret') secretHeader?: string,
    @Headers('authorization') authorization?: string,
  ) {
    const expected = process.env.CRON_SECRET;
    if (!expected)
      throw new HttpException(
        'CRON_SECRET chưa được cấu hình trên server.',
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    const bearer = authorization?.startsWith('Bearer ')
      ? authorization.slice(7)
      : undefined;
    const provided = secretHeader || bearer || secretQuery || '';
    const a = Buffer.from(provided);
    const b = Buffer.from(expected);
    if (a.length !== b.length || !timingSafeEqual(a, b))
      throw new HttpException('Secret không hợp lệ.', HttpStatus.UNAUTHORIZED);
    const r = await this.dispatch.runCatchupDue();
    if (r.sent)
      this.logger.log(
        `[Cron] Gửi bù thông báo đẩy: checked=${r.checked}, sent=${r.sent}`,
      );
    return r;
  }
}
