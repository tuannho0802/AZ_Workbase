import { Body, Controller, Get, Put, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { AdminRoleGuard } from './admin-role.guard';
import { FanpageKpiService } from './fanpage-kpi.service';
import {
  FanpageKpiReportQueryDto,
  UpdateFanpageKpiSettingsDto,
} from './dto/fanpage-kpi.dto';

/** Trang Báo cáo KPI Fanpage - CHỈ Admin. */
@ApiTags('Fanpage KPI (Admin)')
@ApiBearerAuth()
@Controller('fanpage-kpi')
@UseGuards(JwtAuthGuard, AdminRoleGuard)
export class FanpageKpiController {
  constructor(private readonly service: FanpageKpiService) {}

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
}
