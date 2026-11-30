import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpException,
  HttpStatus,
  Post,
} from '@nestjs/common';
import { ApiHeader, ApiOperation, ApiTags } from '@nestjs/swagger';
import { timingSafeEqual } from 'crypto';
import { FanpageKpiService } from './fanpage-kpi.service';
import { IngestFanpageKpiDto } from './dto/fanpage-kpi.dto';

/**
 * ⚠️ CONTROLLER RIÊNG cho bot quét Facebook - xác thực bằng secret tĩnh `FANPAGE_KPI_BOT_SECRET` (header `x-bot-secret`),
 * KHÔNG phải JWT (mirror cách `FanpagesCronController` dùng `CRON_SECRET`). Chưa đặt env -> endpoint trả 503, không mở cửa.
 */
@ApiTags('Fanpage KPI Bot (nội bộ - dùng cho bot)')
@ApiHeader({
  name: 'x-bot-secret',
  required: true,
  description: 'FANPAGE_KPI_BOT_SECRET',
})
@Controller('fanpage-kpi-bot')
export class FanpageKpiBotController {
  constructor(private readonly service: FanpageKpiService) {}

  private assertSecret(provided?: string): void {
    const expected = process.env.FANPAGE_KPI_BOT_SECRET;
    if (!expected) {
      throw new HttpException(
        'FANPAGE_KPI_BOT_SECRET chưa được cấu hình trên server.',
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    }
    const a = Buffer.from(provided ?? '');
    const b = Buffer.from(expected);
    if (a.length !== b.length || !timingSafeEqual(a, b)) {
      throw new HttpException('Secret không hợp lệ.', HttpStatus.UNAUTHORIZED);
    }
  }

  @Get('pages')
  @ApiOperation({
    summary:
      'Danh sách Page Facebook (chưa lưu trữ) trong module Fanpage để bot quét.',
  })
  pages(@Headers('x-bot-secret') secret?: string) {
    this.assertSecret(secret);
    return this.service.listPagesForBot();
  }

  @Post('ingest')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Bot gửi số liệu 1 ngày KPI. Gửi lại cùng (Page, ngày) sẽ ghi đè.',
  })
  ingest(
    @Headers('x-bot-secret') secret: string | undefined,
    @Body() dto: IngestFanpageKpiDto,
  ) {
    this.assertSecret(secret);
    return this.service.ingest(dto);
  }
}
