import { Controller, Get, HttpCode, Post, Query, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { PermissionGuard } from '../../common/guards/permission.guard';
import { RequirePermission } from '../../common/decorators/require-permission.decorator';
import { AuditService } from '../audit/audit.service';
import { MarketNewsService } from './market-news.service';
import { EconomicCalendarQueryDto, MarketNewsQueryDto } from './dto/market-news.dto';

/**
 * Tin tức thị trường (vn.investing.com) + Lịch kinh tế (Forex Factory).
 * `market_news.view` mặc định mở cho mọi role trừ phòng ban Media; `market_news.sync` (đồng bộ tay) mặc định chỉ admin.
 */
@ApiTags('Market News')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionGuard)
@Controller('market-news')
export class MarketNewsController {
  constructor(
    private readonly service: MarketNewsService,
    private readonly audit: AuditService,
  ) {}

  @Get()
  @RequirePermission('market_news.view')
  @ApiOperation({ summary: 'Danh sách tin (mới nhất trước), lọc danh mục / tìm tiêu đề. Dữ liệu cũ hơn 3 tiếng -> tự đồng bộ nền.' })
  async list(@Query() query: MarketNewsQueryDto) {
    const [data, refreshing] = await Promise.all([this.service.listNews(query), this.service.refreshInBackgroundIfStale()]);
    return { ...data, refreshing };
  }

  @Get('calendar')
  @RequirePermission('market_news.view')
  @ApiOperation({ summary: 'Lịch kinh tế trong khoảng [from, to) - mặc định tuần này (giờ VN).' })
  calendar(@Query() query: EconomicCalendarQueryDto) {
    return this.service.listCalendar(query);
  }

  @Get('status')
  @RequirePermission('market_news.view')
  @ApiOperation({ summary: 'Lần đồng bộ gần nhất / lần thành công gần nhất của tin và lịch kinh tế.' })
  status() {
    return this.service.status();
  }

  @Post('sync')
  @HttpCode(200)
  @RequirePermission('market_news.sync')
  @ApiOperation({ summary: 'Đồng bộ ngay tin tức + lịch kinh tế từ nguồn (chờ xong mới trả kết quả).' })
  async sync(@Req() req: { user: { id: number } }) {
    const result = await this.service.syncAll('manual');
    this.audit.logActionAsync(req.user.id, 'SYNC_MARKET_NEWS', 'market_news', 0, null, result as Record<string, unknown>);
    return result;
  }
}
