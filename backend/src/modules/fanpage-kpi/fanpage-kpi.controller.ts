import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Post,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { PermissionGuard } from '../../common/guards/permission.guard';
import { RequirePermission } from '../../common/decorators/require-permission.decorator';
import { GetUser } from '../../common/decorators/get-user.decorator';
import { FanpageKpiBotControlService } from './fanpage-kpi-bot-control.service';
import { FanpageKpiService } from './fanpage-kpi.service';
import {
  FanpageKpiReportQueryDto,
  FanpageKpiTrendQueryDto,
  RequestBotScanDto,
  UpdateFanpageKpiSettingsDto,
} from './dto/fanpage-kpi.dto';

/**
 * Trang Báo cáo KPI Fanpage. Quyền qua bảng Phân quyền (migration SeedFanpageKpiPermissions, mặc định CHỈ role admin):
 *   fanpage_kpi.view   xem báo cáo, ngày, cài đặt, trạng thái bot, lần quét cuối từng Page
 *   fanpage_kpi.manage lưu Cài đặt KPI, Quét ngay / huỷ yêu cầu quét
 */
@ApiTags('Fanpage KPI')
@ApiBearerAuth()
@Controller('fanpage-kpi')
@UseGuards(JwtAuthGuard, PermissionGuard)
export class FanpageKpiController {
  constructor(
    private readonly service: FanpageKpiService,
    private readonly botControl: FanpageKpiBotControlService,
  ) {}

  @RequirePermission('fanpage_kpi.view')
  @Get('report')
  @ApiOperation({
    summary:
      'Báo cáo KPI theo ngày (khung 9:00 -> 9:00 hôm sau, giờ VN), đã chấm Đạt/Chưa đạt theo Cài đặt KPI.',
  })
  report(@Query() query: FanpageKpiReportQueryDto) {
    return this.service.getReport(query.date);
  }

  @RequirePermission('fanpage_kpi.view')
  @Get('trend')
  @ApiOperation({
    summary:
      'Thống kê tăng trưởng theo khoảng ngày KPI: từng Page (clip, view, follower, đạt KPI theo ngày) + tổng mọi Page.',
  })
  trend(@Query() query: FanpageKpiTrendQueryDto) {
    return this.service.getTrend(query);
  }

  @RequirePermission('fanpage_kpi.view')
  @Get('dates')
  @ApiOperation({ summary: 'Các ngày KPI đã có dữ liệu (mới nhất trước).' })
  dates() {
    return this.service.listDates();
  }

  @RequirePermission('fanpage_kpi.view')
  @Get('settings')
  @ApiOperation({
    summary: 'Cài đặt KPI hiện tại + danh sách Page Facebook (KPI đặt theo từng Page).',
  })
  settings() {
    return this.service.getSettings();
  }

  @RequirePermission('fanpage_kpi.manage')
  @Put('settings')
  @ApiOperation({
    summary: 'Lưu Cài đặt KPI (chung cho tất cả hoặc riêng từng Page).',
  })
  updateSettings(@Body() dto: UpdateFanpageKpiSettingsDto) {
    return this.service.updateSettings(dto);
  }

  @RequirePermission('fanpage_kpi.view')
  @Get('pages/last-scans')
  @ApiOperation({ summary: 'Lần bot quét gần nhất của từng Page (trang Fanpage hiện cột "Bot quét").' })
  lastScans() {
    return this.service.lastScans();
  }

  @RequirePermission('fanpage_kpi.view')
  @Get('bot')
  @ApiOperation({
    summary:
      'Trạng thái bot quét Facebook: Online/Offline, đang quét hay rảnh, yêu cầu đang chờ, lịch sử chạy gần nhất.',
  })
  botStatus() {
    return this.botControl.getStatus();
  }

  @RequirePermission('fanpage_kpi.view')
  @Get('bot/runs/:id')
  @ApiOperation({
    summary:
      'Chi tiết 1 lượt quét: từng Page (OK/lỗi, clip theo ngày, follower), số liệu trước/sau khi gửi, nhật ký bước của bot.',
  })
  botRunDetail(@Param('id') id: string) {
    return this.botControl.getRunDetail(id);
  }

  @RequirePermission('fanpage_kpi.manage')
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

  @RequirePermission('fanpage_kpi.manage')
  @Delete('bot/scan')
  @ApiOperation({ summary: 'Huỷ yêu cầu "Quét ngay" đang chờ (bot chưa nhận).' })
  cancelScan() {
    return this.botControl.cancelScan();
  }
}
