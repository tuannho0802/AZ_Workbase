import { Controller, Get, Param, ParseIntPipe, Query, UseGuards, Request } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { ReportsService } from './reports.service';
import { ReportsMarketingService } from './reports-marketing.service';
import { QueryMarketingReportDto } from './dto/query-marketing-report.dto';
import { ReportsGroupQualityService } from './reports-group-quality.service';
import { QueryGroupQualityReportDto } from './dto/query-group-quality-report.dto';
import { ReportsUtmQualityService } from './reports-utm-quality.service';
import { QueryUtmQualityReportDto } from './dto/query-utm-quality-report.dto';
import { ReportsCustomerListService } from './reports-customer-list.service';
import { ReportsCustomerDetailService } from './reports-customer-detail.service';
import { QueryReportCustomerListDto } from './dto/query-report-customer-list.dto';
import { QueryReportDto } from './dto/query-report.dto';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { PermissionGuard } from '../../common/guards/permission.guard';
import { RequirePermission } from '../../common/decorators/require-permission.decorator';
import { GetPermissionScope } from '../../common/decorators/get-permission-scope.decorator';
import { Throttle } from '@nestjs/throttler';
import {
  REPORT_AGGREGATE_LIMIT_PER_MIN,
  REPORT_DRILLDOWN_LIMIT_PER_MIN,
  REPORT_THROTTLE_TTL_MS,
  ReportsThrottlerGuard,
} from './reports-throttler.guard';

/**
 * Báo cáo doanh số - xem bảng phân quyền + quyết định thiết kế đầy đủ ở đầu
 * `reports.service.ts`. Mở cho cả 4 role (kể cả Employee) vì Employee vẫn
 * cần xem CHỈ SỐ CỦA CHÍNH MÌNH - phạm vi thật do service tự khoanh vùng
 * thuần theo `scope` (own/department/all) đọc từ `role_permissions` qua
 * `@GetPermissionScope()`, KHÔNG còn hardcode theo Role trong service (trừ
 * `Role.ADMIN` - ngoại lệ duy nhất, xem reports.service.ts).
 */
@ApiTags('Reports')
@ApiBearerAuth()
// ReportsThrottlerGuard PHẢI đứng sau JwtAuthGuard (cần req.user để rate-limit theo từng user) - xem reports-throttler.guard.ts.
@UseGuards(JwtAuthGuard, PermissionGuard, ReportsThrottlerGuard)
@Throttle({ default: { limit: REPORT_AGGREGATE_LIMIT_PER_MIN, ttl: REPORT_THROTTLE_TTL_MS } })
@Controller('reports')
export class ReportsController {
  constructor(
    private readonly reportsService: ReportsService,
    private readonly reportsMarketingService: ReportsMarketingService,
    private readonly reportsCustomerListService: ReportsCustomerListService,
    private readonly reportsCustomerDetailService: ReportsCustomerDetailService,
    private readonly reportsGroupQualityService: ReportsGroupQualityService,
    private readonly reportsUtmQualityService: ReportsUtmQualityService,
  ) {}

  @Get('revenue')
  @RequirePermission('reports.view')
  @ApiOperation({
    summary:
      'Báo cáo doanh thu (tiền) theo Cá nhân/Phòng ban/Tổng tất cả - phạm vi tự động theo role (xem PERMISSIONS.md)',
  })
  async getRevenueReport(
    @Query() query: QueryReportDto,
    @Request() req: any,
    @GetPermissionScope() scope: string | null,
  ) {
    return this.reportsService.getRevenueReport(query, req.user.id, req.user.role, scope);
  }

  @Get('customers')
  @RequirePermission('reports.view')
  @ApiOperation({
    summary:
      'Báo cáo doanh số khách (tổng data / đã chốt / đã join nhóm) theo Cá nhân/Phòng ban/Tổng tất cả - phạm vi tự động theo role',
  })
  async getCustomerReport(
    @Query() query: QueryReportDto,
    @Request() req: any,
    @GetPermissionScope() scope: string | null,
  ) {
    return this.reportsService.getCustomerReport(query, req.user.id, req.user.role, scope);
  }

  @Get('quality')
  @RequirePermission('reports.view')
  @ApiOperation({
    summary:
      'Báo cáo CHẤT LƯỢNG data (data đổ về trong kỳ chia theo Status hiện tại) theo Cá nhân/Phòng ban/Tổng tất cả - phạm vi tự động theo role',
  })
  async getCustomerQualityReport(
    @Query() query: QueryReportDto,
    @Request() req: any,
    @GetPermissionScope() scope: string | null,
  ) {
    return this.reportsService.getCustomerQualityReport(query, req.user.id, req.user.role, scope);
  }

  @Get('marketing')
  @RequirePermission('reports.view')
  @ApiOperation({
    summary:
      'Báo cáo MARKETING đa chiều: doanh số/khách nạp quy về Marketing phụ trách + Người tạo data (độc lập với Sales), kèm xu hướng, so kỳ trước, đối soát 2 chiều - phạm vi theo scope (xem reports-marketing.service.ts)',
  })
  async getMarketingReport(
    @Query() query: QueryMarketingReportDto,
    @Request() req: any,
    @GetPermissionScope() scope: string | null,
  ) {
    return this.reportsMarketingService.getMarketingReport(query, req.user.id, req.user.role, scope);
  }

  @Get('group-quality')
  @RequirePermission('reports.view')
  @ApiOperation({
    summary:
      'Báo cáo CHẤT LƯỢNG NHÓM: mỗi nhóm liên kết có bao nhiêu khách join, đã nạp/đã chốt, doanh thu, thời gian từ join tới nạp, cơ cấu status/nguồn/Sales - phạm vi theo scope (xem reports-group-quality.service.ts)',
  })
  async getGroupQualityReport(
    @Query() query: QueryGroupQualityReportDto,
    @Request() req: any,
    @GetPermissionScope() scope: string | null,
  ) {
    return this.reportsGroupQualityService.getGroupQualityReport(query, req.user.id, req.user.role, scope);
  }

  @Get('utm-quality')
  @RequirePermission('reports.view')
  @ApiOperation({
    summary:
      'Báo cáo CHẤT LƯỢNG UTM: mỗi UTM đem về bao nhiêu khách, đã nạp/đã chốt, doanh thu + lịch sử nạp, cơ cấu status, Sales & Marketing tham gia - chia 3 góc nhìn Tất cả/Hoạt động/Đã khoá (state), phạm vi theo scope (xem reports-utm-quality.service.ts)',
  })
  async getUtmQualityReport(
    @Query() query: QueryUtmQualityReportDto,
    @Request() req: any,
    @GetPermissionScope() scope: string | null,
  ) {
    return this.reportsUtmQualityService.getUtmQualityReport(query, req.user.id, req.user.role, scope);
  }

  @Get('customer-list')
  @RequirePermission('reports.view')
  @Throttle({ default: { limit: REPORT_DRILLDOWN_LIMIT_PER_MIN, ttl: REPORT_THROTTLE_TTL_MS } })
  @ApiOperation({
    summary:
      'Danh sách KHÁCH đứng sau 1 con số của báo cáo (Tổng data/Đã chốt/Đã join nhóm/Đã nạp/Chưa gán Marketing) - Mini Table drill-down, có tìm kiếm + lọc nhanh + phân trang; phạm vi khớp tab đang xem',
  })
  async getCustomerList(
    @Query() query: QueryReportCustomerListDto,
    @Request() req: any,
    @GetPermissionScope() scope: string | null,
  ) {
    return this.reportsCustomerListService.getList(query, req.user.id, req.user.role, scope);
  }

  @Get('customer-detail/:id')
  @RequirePermission('reports.view')
  @Throttle({ default: { limit: REPORT_DRILLDOWN_LIMIT_PER_MIN, ttl: REPORT_THROTTLE_TTL_MS } })
  @ApiOperation({
    summary:
      'Chi tiết 1 khách (chỉ xem) cho Mini Table báo cáo: thông tin chung, lịch sử nạp chia giai đoạn (nạp đầu/nạp lại), nhóm đã join - phạm vi khớp tab đang xem',
  })
  async getCustomerDetail(
    @Param('id', ParseIntPipe) id: number,
    @Query('context') context: string | undefined,
    @Request() req: any,
    @GetPermissionScope() scope: string | null,
  ) {
    const ctx =
      context === 'marketing' ? 'marketing' : context === 'groups' ? 'groups' : context === 'utms' ? 'utms' : 'customers';
    return this.reportsCustomerDetailService.getDetail(id, ctx, req.user.id, req.user.role, scope);
  }
}
