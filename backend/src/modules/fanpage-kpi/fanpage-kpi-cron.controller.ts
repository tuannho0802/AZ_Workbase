import { Controller, Get, Headers, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { assertCronSecret } from '../retention/retention-cron.controller';
import { FanpageKpiBotControlService } from './fanpage-kpi-bot-control.service';
import { FanpageKpiService } from './fanpage-kpi.service';

/**
 * Cron dọn LOG LỊCH SỬ bot quét (Báo cáo KPI Fanpage). Không JWT - bảo vệ bằng `CRON_SECRET` qua header
 * (`Authorization: Bearer ...` do Vercel Cron tự gửi, hoặc `x-cron-secret`), dùng chung `assertCronSecret` của Retention.
 * Kích hoạt hằng ngày (vercel.json); MẶC ĐỊNH TẮT: chưa bật ở Cài đặt log lịch sử thì trả `skipped: DISABLED`.
 */
@ApiTags('Fanpage KPI Cron (nội bộ)')
@Controller('fanpage-kpi-cron')
export class FanpageKpiCronController {
  constructor(
    private readonly botControl: FanpageKpiBotControlService,
    private readonly kpi: FanpageKpiService,
  ) {}

  @Get('cleanup-runs')
  @ApiOperation({
    summary:
      'Xoá log lịch sử lượt quét cũ hơn số ngày giữ (mặc định 30) NẾU đã bật cron ở Cài đặt log lịch sử. Yêu cầu CRON_SECRET.',
  })
  async cleanupRuns(
    @Headers('authorization') authorization?: string,
    @Headers('x-cron-secret') secretHeader?: string,
  ) {
    assertCronSecret(authorization, secretHeader);
    // Kèm dọn bản sao lưu số liệu quá hạn giữ (FANPAGE_KPI_BACKUP_DAYS) - luôn chạy, không phụ thuộc cài đặt log.
    const [runs, backups] = await Promise.all([this.botControl.cleanupByCron(), this.kpi.cleanupBackups()]);
    return { ...runs, ...backups };
  }

  @Get('bot-watchdog')
  @ApiOperation({
    summary:
      'Kiểm tra sự cố bot (Uptime gọi mỗi 10-15 phút): báo bot offline quá 30 phút, lượt lịch bị lỡ, đóng lượt quét bị treo. Yêu cầu CRON_SECRET.',
  })
  async botWatchdog(
    @Headers('authorization') authorization?: string,
    @Headers('x-cron-secret') secretHeader?: string,
    @Query('secret') secretQuery?: string,
  ) {
    assertCronSecret(authorization, secretHeader ?? secretQuery);
    return this.botControl.watchdog();
  }
}
