import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Post,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { GetUser } from '../../common/decorators/get-user.decorator';
import { AdminRoleGuard } from './admin-role.guard';
import { FanpageKpiBotControlService } from './fanpage-kpi-bot-control.service';
import { FanpageKpiService } from './fanpage-kpi.service';
import {
  FanpageKpiReportQueryDto,
  RequestBotScanDto,
  UpdateFanpageKpiSettingsDto,
} from './dto/fanpage-kpi.dto';

/** Trang Báo cáo KPI Fanpage - CHỈ Admin. */
@ApiTags('Fanpage KPI (Admin)')
@ApiBearerAuth()
@Controller('fanpage-kpi')
@UseGuards(JwtAuthGuard, AdminRoleGuard)
export class FanpageKpiController {
  constructor(
    private readonly service: FanpageKpiService,
    private readonly botControl: FanpageKpiBotControlService,
  ) {}

  @Get('report')
  @ApiOperation({
    summary:
      'Báo cáo KPI theo ngày (khung 9:00 -> 9:00 hôm sau, giờ VN), đã chấm Đạt/Chưa đạt theo Cài đặt KPI.',
  })
  report(@Query() query: FanpageKpiReportQueryDto) {
    return this.service.getReport(query.date);
  }

  @Get('dates')
  @ApiOperation({ summary: 'Các ngày KPI đã có dữ liệu (mới nhất trước).' })
  dates() {
    return this.service.listDates();
  }

  @Get('settings')
  @ApiOperation({
    summary: 'Cài đặt KPI hiện tại + danh sách người phụ trách Page Facebook.',
  })
  settings() {
    return this.service.getSettings();
  }

  @Put('settings')
  @ApiOperation({
    summary: 'Lưu Cài đặt KPI (chung cho tất cả hoặc riêng từng người).',
  })
  updateSettings(@Body() dto: UpdateFanpageKpiSettingsDto) {
    return this.service.updateSettings(dto);
  }

  @Get('bot')
  @ApiOperation({
    summary:
      'Trạng thái bot quét Facebook: Online/Offline, đang quét hay rảnh, yêu cầu đang chờ, lịch sử chạy gần nhất.',
  })
  botStatus() {
    return this.botControl.getStatus();
  }

  @Post('bot/scan')
  @HttpCode(200)
  @ApiOperation({
    summary:
      '"Quét ngay": tạo yêu cầu cho bot. Bot nhận ở lần heartbeat kế tiếp (≤ 1 phút trong giờ làm việc).',
  })
  requestScan(
    @Body() dto: RequestBotScanDto,
    @GetUser() user: { id: number; name?: string } | undefined,
  ) {
    if (dto.mode === 'date' && !dto.date)
      throw new BadRequestException('Chọn ngày KPI cần quét lại');
    return this.botControl.requestScan(
      { mode: dto.mode, ...(dto.mode === 'date' ? { date: dto.date } : {}) },
      user ? { id: user.id, name: user.name ?? '' } : null,
    );
  }

  @Delete('bot/scan')
  @ApiOperation({ summary: 'Huỷ yêu cầu "Quét ngay" đang chờ (bot chưa nhận).' })
  cancelScan() {
    return this.botControl.cancelScan();
  }
}
