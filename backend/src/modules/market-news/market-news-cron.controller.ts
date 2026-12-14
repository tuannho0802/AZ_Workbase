import { Controller, Get, Headers, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { assertCronSecret } from '../retention/retention-cron.controller';
import { MarketNewsService } from './market-news.service';

/**
 * Cron đồng bộ Tin tức + Lịch kinh tế. Không JWT - bảo vệ bằng `CRON_SECRET` qua header (`Authorization: Bearer ...`
 * do Vercel Cron tự gửi, hoặc `x-cron-secret`).
 *  - Vercel Cron (vercel.json) hằng ngày 06:00 VN: `?mode=daily` -> đồng bộ + dọn dữ liệu cũ.
 *  - GitHub Actions `.github/workflows/market-news-sync.yml` mỗi 12 tiếng (12:17 + 00:17 VN): cập nhật tin.
 */
@ApiTags('Market News Cron (nội bộ)')
@Controller('market-news-cron')
export class MarketNewsCronController {
  constructor(private readonly service: MarketNewsService) {}

  @Get('sync')
  @ApiOperation({ summary: 'Đồng bộ tin + lịch kinh tế. `mode=daily` kèm dọn tin > 60 ngày, sự kiện > 180 ngày. Yêu cầu CRON_SECRET.' })
  sync(
    @Headers('authorization') authorization?: string,
    @Headers('x-cron-secret') secretHeader?: string,
    @Query('mode') mode?: string,
  ) {
    assertCronSecret(authorization, secretHeader);
    const daily = mode === 'daily';
    return this.service.syncAll(daily ? 'cron_daily' : 'cron', { cleanup: daily });
  }
}
