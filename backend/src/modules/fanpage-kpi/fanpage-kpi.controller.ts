import {
  BadRequestException,
  Body,
  Patch,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseIntPipe,
  Post,
  Put,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Response } from 'express';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { PermissionGuard } from '../../common/guards/permission.guard';
import { RequirePermission } from '../../common/decorators/require-permission.decorator';
import { GetUser } from '../../common/decorators/get-user.decorator';
import { FanpageKpiBotControlService } from './fanpage-kpi-bot-control.service';
import { FanpageKpiService } from './fanpage-kpi.service';
import { kpiDateOf, weekDates } from './fanpage-kpi-window';
import {
  BotRunsQueryDto,
  DeleteBotRunsQueryDto,
  FanpageKpiExportQueryDto,
  FanpageKpiReportQueryDto,
  FanpageKpiTrendQueryDto,
  FanpageKpiWeeklyQueryDto,
  RequestBotScanDto,
  UpdateFanpageKpiSettingsDto,
  UpdateAlertRecipientsDto,
  UpdateRunLogSettingsDto,
  AssignBotPagesDto,
  RebalanceBotPagesDto,
  RenameBotAgentDto,
  BotScanPreviewQueryDto,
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
  @Get('report/export')
  @ApiOperation({
    summary: 'Xuất Excel Báo cáo KPI theo khoảng ngày (tối đa 31 ngày): sheet Theo ngày (từng Page x ngày) + Theo Page (gộp kỳ).',
  })
  async exportReport(@Query() query: FanpageKpiExportQueryDto, @Res() res: Response) {
    const { buffer, filename } = await this.service.exportReport(query.from, query.to);
    res.set({
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`,
    });
    res.send(buffer);
  }

  @RequirePermission('fanpage_kpi.manage')
  @Get('bot/alert-recipients')
  @ApiOperation({ summary: 'Người nhận thông báo bot (tài khoản Facebook + sự cố bot) + danh sách người dùng để chọn.' })
  alertRecipients() {
    return this.botControl.getAlertRecipients();
  }

  @RequirePermission('fanpage_kpi.manage')
  @Put('bot/alert-recipients')
  @ApiOperation({ summary: 'Chỉ định người nhận thông báo bot. Trống = chỉ Admin gốc.' })
  updateAlertRecipients(@Body() dto: UpdateAlertRecipientsDto) {
    return this.botControl.setAlertRecipients(dto.userIds);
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
  @Get('pages/missing-data')
  @ApiOperation({
    summary: 'Page Facebook còn thiếu số liệu so với các Page khác (Page mới thêm / lỡ quét) - để bấm "Kéo số liệu Page mới".',
  })
  missingData() {
    return this.service.pagesMissingData();
  }

  @RequirePermission('fanpage_kpi.view')
  @Get('backups')
  @ApiOperation({
    summary: 'Bản sao lưu số liệu của 1 ngày KPI (chụp ngay trước mỗi lần bot ghi đè / khôi phục), giữ FANPAGE_KPI_BACKUP_DAYS ngày.',
  })
  backups(@Query() query: FanpageKpiReportQueryDto) {
    if (!query.date) throw new BadRequestException('Thiếu ngày');
    return this.service.listBackups(query.date);
  }

  @RequirePermission('fanpage_kpi.manage')
  @Post('backups/:id/restore')
  @HttpCode(200)
  @ApiOperation({ summary: 'Khôi phục số liệu (Page, ngày) về bản sao lưu; số hiện tại được sao lưu trước.' })
  restoreBackup(@Param('id', ParseIntPipe) id: number, @GetUser() user: { id: number } | undefined) {
    return this.service.restoreBackup(id, user?.id);
  }

  @RequirePermission('fanpage_kpi.view')
  @Get('pages/links')
  @ApiOperation({ summary: 'Tên + link Facebook của mọi Page (kể cả đã lưu trữ) - để tên Page ở Báo cáo KPI bấm mở đúng Page.' })
  pageLinks() {
    return this.service.pageLinks();
  }

  @RequirePermission('fanpage_kpi.view')
  @Get('weekly')
  @ApiOperation({
    summary:
      'Tổng kết tuần: số liệu T2-T7 của tuần chứa `date` (mặc định tuần hiện tại), tách reel/video và bài viết, kèm kết quả lượt Tổng kết tuần gần nhất (reel / bài viết được cập nhật hay không).',
  })
  weekly(@Query() query: FanpageKpiWeeklyQueryDto) {
    return this.service.getWeekly(query.date);
  }

  @RequirePermission('fanpage_kpi.view')
  @Get('pages/last-scans')
  @ApiOperation({ summary: 'Lần bot quét gần nhất của từng Page (trang Fanpage hiện cột "Bot quét").' })
  lastScans() {
    return this.service.lastScans();
  }

  @RequirePermission('fanpage_kpi.manage')
  @Post('pages/:id/dismiss-flag')
  @HttpCode(200)
  @ApiOperation({ summary: 'Bỏ cờ Nghi ngờ follower của 1 Page (đã xem xét).' })
  dismissFlag(@Param('id', ParseIntPipe) id: number, @GetUser() user: { id: number } | undefined) {
    return this.service.dismissFollowerFlag(id, user?.id);
  }

  @RequirePermission('fanpage_kpi.view')
  @Get('bot')
  @ApiOperation({
    summary:
      'Trạng thái bot quét Facebook: Online/Offline, đang quét hay rảnh, yêu cầu đang chờ, lịch sử chạy gần nhất.',
  })
  async botStatus() {
    // Kèm số Page trên web -> so với số Page bot đang biết (`heartbeat.pageCount`) để thấy bot đã đồng bộ chưa.
    const [st, ids] = await Promise.all([this.botControl.getStatus(), this.service.botPageIds().catch(() => null)]);
    if (!ids) return st;
    // v1.1.9 nhiều máy (VPS): số Page từng máy phụ trách + cách chia. Lỗi (vd chưa migrate) -> không kèm, web vẫn hiện như 1 máy.
    const fleet = await this.botControl.agentsOverview(ids).catch(() => null);
    return { ...st, pagesTotal: ids.length, ...(fleet ? { fleet } : {}) };
  }

  @RequirePermission('fanpage_kpi.view')
  @Get('bot/runs')
  @ApiOperation({
    summary:
      'Lịch sử lượt bot quét, mới nhất trước, phân trang (mặc định 20 lượt/trang). Kèm cài đặt giữ log hiện tại.',
  })
  botRuns(@Query() query: BotRunsQueryDto) {
    return this.botControl.listRuns(query);
  }

  @RequirePermission('fanpage_kpi.manage')
  @Delete('bot/runs')
  @ApiOperation({
    summary:
      'Xoá log lịch sử lượt quét: `?olderThanDays=30` (cũ hơn N ngày) hoặc `?all=true` (tất cả). Xoá cả Chi tiết; lượt đang chạy được giữ.',
  })
  deleteBotRuns(@Query() query: DeleteBotRunsQueryDto) {
    return this.botControl.deleteRuns({
      ...(query.olderThanDays != null ? { olderThanDays: query.olderThanDays } : {}),
      ...(query.all === 'true' ? { all: true } : {}),
    });
  }

  @RequirePermission('fanpage_kpi.view')
  @Get('bot/run-log-settings')
  @ApiOperation({ summary: 'Cài đặt log lịch sử: số ngày giữ (mặc định 30) + bật/tắt cron tự dọn (mặc định tắt).' })
  runLogSettings() {
    return this.botControl.getRunLogSettings();
  }

  @RequirePermission('fanpage_kpi.manage')
  @Put('bot/run-log-settings')
  @ApiOperation({ summary: 'Lưu cài đặt log lịch sử (số ngày giữ, bật/tắt cron tự dọn).' })
  updateRunLogSettings(@Body() dto: UpdateRunLogSettingsDto) {
    return this.botControl.updateRunLogSettings(dto);
  }

  @RequirePermission('fanpage_kpi.manage')
  @Delete('bot/runs/:id')
  @ApiOperation({ summary: 'Xoá log 1 lượt quét (kèm Chi tiết). Lượt đang chạy không xoá được.' })
  deleteBotRun(@Param('id') id: string) {
    return this.botControl.deleteRuns({ id });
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
  async requestScan(
    @Body() dto: RequestBotScanDto,
    @GetUser() user: { id: number; name?: string } | undefined,
  ) {
    const needsDate = dto.mode === 'date' || dto.mode === 'backfill';
    if (needsDate && !dto.date)
      throw new BadRequestException(dto.mode === 'backfill' ? 'Chọn ngày KPI cần quét bù số liệu' : 'Chọn ngày KPI cần quét lại');
    if (dto.mode === 'page' && !dto.fanpageId) throw new BadRequestException('Chọn Page cần quét');
    if (dto.verify && dto.mode !== 'page') throw new BadRequestException('Xác minh chỉ dùng khi quét riêng 1 Page');
    // Tổng kết tuần: tuần chưa có ngày nào đã bắt đầu (T2 chưa tới 9:00) -> không có gì để quét.
    if (dto.mode === 'weekly') {
      const current = kpiDateOf(new Date());
      const week = weekDates(dto.date ?? current);
      if (week[0] >= current) throw new BadRequestException('Tuần này chưa có ngày KPI nào kết thúc để tổng kết');
    }
    const page = dto.mode === 'page' ? await this.service.botPage(dto.fanpageId!) : null;
    return this.botControl.requestScan(
      {
        mode: dto.mode,
        ...(page ? { fanpageId: page.id, pageName: page.name, ...(dto.verify ? { verify: true } : {}) } : {}),
        ...(needsDate || (dto.mode === 'weekly' && dto.date) ? { date: dto.date } : {}),
        ...(dto.mode === 'date' && dto.write ? { write: dto.write } : {}),
      },
      user ? { id: user.id, name: user.name ?? '' } : null,
    );
  }

  @RequirePermission('fanpage_kpi.view')
  @Get('bot/scan-preview')
  @ApiOperation({
    summary:
      'v1.2.1: trước khi "Quét lại ngày" - ngày đó đã có số liệu chốt / tạm tính của bao nhiêu Page, Page nào còn thiếu, quét lần cuối lúc nào.',
  })
  async botScanPreview(@Query() q: BotScanPreviewQueryDto) {
    const { pages } = await this.service.listPagesForBot();
    const st = (await this.service.finalStatus([q.date]))[q.date];
    const ids = new Set(pages.map((p) => p.id));
    const final = new Set(st.final.filter((id) => ids.has(id)));
    const provisional = new Set(st.provisional.filter((id) => ids.has(id)));
    const missing = pages.filter((p) => !final.has(p.id) && !provisional.has(p.id));
    // Page chưa CHỐT (chưa có số liệu hoặc mới tạm tính) - đúng phạm vi lựa chọn "Chỉ quét Page còn thiếu".
    const notFinal = pages.filter((p) => !final.has(p.id));
    return {
      date: q.date,
      isCurrent: q.date >= kpiDateOf(new Date()),
      total: pages.length,
      final: final.size,
      provisional: provisional.size,
      missing: missing.length,
      missingPages: missing.slice(0, 20).map((p) => p.name),
      notFinal: notFinal.length,
      notFinalPages: notFinal.slice(0, 20).map((p) => p.name),
      lastScannedAt: st.lastScannedAt,
    };
  }

  @RequirePermission('fanpage_kpi.manage')
  @Delete('bot/scan')
  @ApiOperation({ summary: 'Huỷ yêu cầu "Quét ngay" đang chờ (bot chưa nhận).' })
  cancelScan() {
    return this.botControl.cancelScan();
  }

  // ===== Nhiều máy bot (VPS) - bot v1.1.9 =====

  @RequirePermission('fanpage_kpi.view')
  @Get('bot/agents')
  @ApiOperation({ summary: 'Các máy (VPS) chạy bot: tên, trạng thái, số Page phụ trách, Page gán tay.' })
  async botAgents() {
    const { pages } = await this.service.listPagesForBot();
    const overview = await this.botControl.agentsOverview(pages.map((p) => p.id));
    // Kèm tên Page để chọn máy cho từng Page (hộp "Chia Page cho các máy").
    return { ...overview, pages: pages.map((p) => ({ id: p.id, name: p.name })) };
  }

  @RequirePermission('fanpage_kpi.manage')
  @Patch('bot/agents/:agentId')
  @ApiOperation({ summary: 'Đổi tên máy bot (vd "A4"). Tool nhận tên mới ở lần liên lạc kế tiếp.' })
  renameBotAgent(@Param('agentId') agentId: string, @Body() dto: RenameBotAgentDto) {
    return this.botControl.renameAgent(agentId, dto.name ?? null);
  }

  @RequirePermission('fanpage_kpi.manage')
  @Delete('bot/agents/:agentId')
  @ApiOperation({ summary: 'Bỏ máy bot khỏi danh sách (VPS thôi dùng). Page gán cho máy đó về chia tự động.' })
  forgetBotAgent(@Param('agentId') agentId: string) {
    return this.botControl.forgetAgent(agentId);
  }

  @RequirePermission('fanpage_kpi.manage')
  @Post('bot/agents/assign')
  @HttpCode(200)
  @ApiOperation({ summary: 'Gán Page cho máy bot (agentId null = Page về chia tự động).' })
  assignBotPages(@Body() dto: AssignBotPagesDto) {
    return this.botControl.assignPages(dto.items.map((i) => ({ fanpageId: i.fanpageId, agentId: i.agentId ?? null })));
  }

  @RequirePermission('fanpage_kpi.manage')
  @Post('bot/agents/rebalance')
  @HttpCode(200)
  @ApiOperation({ summary: '"Chia đều lại" (even: gán tay đều cho các máy đang chạy) hoặc "Chia tự động" (auto: bỏ gán tay).' })
  rebalanceBotPages(@Body() dto: RebalanceBotPagesDto) {
    return this.botControl.rebalance(dto.mode === 'auto');
  }
}
