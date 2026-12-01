import { Controller, Get, Headers } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { assertCronSecret } from '../retention/retention-cron.controller';
import { FanpageKpiBotControlService } from './fanpage-kpi-bot-control.service';

/**
 * Cron dọn LOG LỊCH SỬ bot quét (Báo cáo KPI Fanpage). Không JWT - bảo vệ bằng `CRON_SECRET` qua header
 * (`Authorization: Bearer ...` do Vercel Cron tự gửi, hoặc `x-cron-secret`), dùng chung `assertCronSecret` của Retention.
 * Kích hoạt hằng ngày (vercel.json); MẶC ĐỊNH TẮT: chưa bật ở Cài đặt log lịch sử thì trả `skipped: DISABLED`.
 */
@ApiTags('Fanpage KPI Cron (nội bộ)')
@Controller('fanpage-kpi-cron')
export class FanpageKpiCronController {
  constructor(private readonly botControl: FanpageKpiBotControlService) {}

  @Get('cleanup-runs')
  @ApiOperation({
    summary:
      'Xoá log lịch sử lượt quét cũ hơn số ngày giữ (mặc định 30) NẾU đã bật cron ở Cài đặt log lịch sử. Yêu cầu CRON_SECRET.',
  })
  cleanupRuns(
    @Headers('authorization') authorization?: string,
    @Headers('x-cron-secret') secretHeader?: string,
  ) {
    assertCronSecret(authorization, secretHeader);
    return this.botControl.cleanupByCron();
  }
}
