import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpException,
  HttpStatus,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import { ApiHeader, ApiOperation, ApiTags } from '@nestjs/swagger';
import { timingSafeEqual } from 'crypto';
import { FanpageKpiService } from './fanpage-kpi.service';
import { FanpageKpiBotControlService } from './fanpage-kpi-bot-control.service';
import { assertDateRange } from './fanpage-kpi-bot-guards';
import {
  BotBackfillTargetsQueryDto,
  BotFinishRunDto,
  BotFollowersDto,
  BotPageUrlDto,
  BotPostMetricsDto,
  BotHeartbeatDto,
  BotStartRunDto,
  BotWaitDto,
  IngestFanpageKpiDto,
} from './dto/fanpage-kpi.dto';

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
  constructor(
    private readonly service: FanpageKpiService,
    private readonly control: FanpageKpiBotControlService,
  ) {}

  private assertSecret(provided?: string): void {
    // trim(): giá trị dán vào Vercel hay dính dấu cách/xuống dòng ở cuối -> bot luôn bị 401 dù "nhìn giống hệt".
    const expected = process.env.FANPAGE_KPI_BOT_SECRET?.trim();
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

  @Get('coverage')
  @ApiOperation({
    summary:
      'Bot v1.0.6: Page còn THIẾU ngày đã chốt trong khung [from|ngày cũ nhất trong Workbase, to|ngày đã chốt mới nhất] (tối đa days ngày) - để bot kéo bù từng Page.',
  })
  coverage(
    @Headers('x-bot-secret') secret?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('days') days?: string,
    @Query('agentId') agentId?: string,
  ) {
    this.assertSecret(secret);
    const ok = (d?: string) => !d || /^\d{4}-\d{2}-\d{2}$/.test(d);
    if (!ok(from) || !ok(to)) throw new HttpException('Ngày không hợp lệ (YYYY-MM-DD)', HttpStatus.BAD_REQUEST);
    try {
      assertDateRange(from || undefined, to || undefined);
    } catch (e) {
      throw new HttpException((e as Error).message, HttpStatus.BAD_REQUEST);
    }
    return this.scoped(agentId, async (only) => {
      const cov = await this.service.coverage({ from: from || undefined, to: to || undefined, maxDays: days ? Number(days) || 60 : 60 });
      if (!only) return cov;
      // Nhiều máy (v1.1.9): chỉ Page máy này phụ trách (mốc ngày vẫn tính trên mọi Page để các máy kéo bù khớp nhau).
      return {
        ...cov,
        total: only.size,
        pages: cov.pages.filter((p) => only.has(p.id)),
        noReels: cov.noReels.filter((p) => only.has(p.id)),
        suspectHidden: cov.suspectHidden.filter((p) => only.has(p.id)),
      };
    });
  }

  /**
   * Bot v1.1.9 chạy nhiều máy: gửi `agentId` (query) -> chỉ trả phần Page của máy đó. Không gửi / 1 máy -> tất cả như cũ.
   * Backend bản cũ bỏ qua tham số lạ -> bot mới vẫn chạy được (quét hết).
   */
  private async scoped<T extends object>(agentId: string | undefined, fn: (only: Set<number> | null) => Promise<T>): Promise<T & { scope?: { agentId: string; count: number; total: number } }> {
    const ids = agentId ? await this.service.botPageIds() : null;
    const mine = ids ? await this.control.pageScope(agentId, ids) : null;
    const r = await fn(mine ? new Set(mine) : null);
    return mine && ids ? { ...r, scope: { agentId: agentId!, count: mine.length, total: ids.length } } : r;
  }

  @Get('final-status')
  @ApiOperation({
    summary:
      'Bot v1.2.1: Page nào đã có số liệu ĐÃ CHỐT / tạm tính cho từng ngày (`?dates=2026-12-10,2026-12-11`, tối đa 31 ngày) - bot bỏ Page đã đủ thay vì quét lại.',
  })
  finalStatus(@Headers('x-bot-secret') secret?: string, @Query('dates') dates?: string, @Query('agentId') agentId?: string) {
    this.assertSecret(secret);
    const list = String(dates ?? '').split(',').map((d) => d.trim()).filter(Boolean);
    if (!list.length || list.some((d) => !/^\d{4}-\d{2}-\d{2}$/.test(d)))
      throw new HttpException('dates phải là danh sách ngày YYYY-MM-DD, cách nhau dấu phẩy', HttpStatus.BAD_REQUEST);
    return this.scoped(agentId, async () => ({ dates: await this.service.finalStatus(list) }));
  }

  @Get('pages')
  @ApiOperation({
    summary:
      'Danh sách Page Facebook (chưa lưu trữ) trong module Fanpage để bot quét.',
  })
  pages(@Headers('x-bot-secret') secret?: string, @Query('agentId') agentId?: string) {
    this.assertSecret(secret);
    return this.scoped(agentId, async (only) => {
      const r = await this.service.listPagesForBot();
      return only ? { ...r, pages: r.pages.filter((p) => only.has(p.id)) } : r;
    });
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

  @Get('backfill-targets')
  @ApiOperation({
    summary:
      'Quét bù số liệu 1 ngày KPI: các reel (clip của ngày + bài đăng có link reel) để bot mở lại đọc lượt xem / cảm xúc / bình luận / chia sẻ.',
  })
  backfillTargets(
    @Headers('x-bot-secret') secret: string | undefined,
    @Query() query: BotBackfillTargetsQueryDto,
  ) {
    this.assertSecret(secret);
    return this.service.backfillTargets(query.date);
  }

  @Post('post-metrics')
  @HttpCode(200)
  @ApiOperation({
    summary:
      'Quét bù: ghi số liệu bot đọc được cho bài đăng nằm ngoài khung giờ ngày KPI. Bài nhập tay chỉ được điền lượt xem khi trống.',
  })
  postMetrics(
    @Headers('x-bot-secret') secret: string | undefined,
    @Body() dto: BotPostMetricsDto,
  ) {
    this.assertSecret(secret);
    return this.service.applyPostMetrics(dto);
  }

  @Get('follower-watch')
  @ApiOperation({ summary: 'Bot v1.0.9 (lúc rảnh): Page cần đọc lại follower + ngày tạo (đang treo cờ nghi ngờ / chưa biết tuổi Page).' })
  followerWatch(@Headers('x-bot-secret') secret?: string, @Query('agentId') agentId?: string) {
    this.assertSecret(secret);
    return this.scoped(agentId, (only) => this.service.followerWatchItems(only ? [...only] : null));
  }

  @Post('followers')
  @HttpCode(200)
  @ApiOperation({ summary: 'Bot v1.0.9: chỉ cập nhật follower của Page không có reel (không đụng số liệu clip).' })
  followers(
    @Headers('x-bot-secret') secret: string | undefined,
    @Body() dto: BotFollowersDto,
  ) {
    this.assertSecret(secret);
    return this.service.applyFollowers(dto);
  }

  @Post('page-url')
  @HttpCode(200)
  @ApiOperation({
    summary:
      'Bot v1.2.0: Page đang lưu LINK CHIA SẺ (facebook.com/share/...) -> sửa thành link Page thật bot vừa mở ra (chỉ khi link trên web chưa bị sửa khác, không trùng Page khác).',
  })
  pageUrl(
    @Headers('x-bot-secret') secret: string | undefined,
    @Body() dto: BotPageUrlDto,
  ) {
    this.assertSecret(secret);
    return this.service.fixPageUrl(dto);
  }

  @Get('ping')
  @ApiOperation({
    summary:
      'Bot kiểm tra kết nối + secret (không chạm DB). Dùng cho `npm run check` của bot.',
  })
  ping(@Headers('x-bot-secret') secret?: string) {
    this.assertSecret(secret);
    return { ok: true, serverTime: new Date().toISOString() };
  }

  @Post('heartbeat')
  @HttpCode(200)
  @ApiOperation({
    summary:
      'Bot báo còn sống (Online). Nếu bot rảnh và Admin đã bấm "Quét ngay" -> trả về `job` để bot chạy.',
  })
  heartbeat(
    @Headers('x-bot-secret') secret: string | undefined,
    @Body() dto: BotHeartbeatDto,
  ) {
    this.assertSecret(secret);
    return this.withPages(this.control.heartbeat(dto), dto.agentId);
  }

  /**
   * Kèm danh sách id Page cần quét vào kết quả heartbeat / wait -> bot đồng bộ số Page với web mỗi lần liên lạc, thấy Page
   * MỚI thì tự kéo số liệu những ngày gần nhất cho Page đó. Lỗi đọc danh sách KHÔNG làm hỏng heartbeat.
   */
  private async withPages<T extends object>(
    p: Promise<T>,
    agentId?: string,
  ): Promise<T & { pages?: { count: number; ids: number[]; lastDates: Record<string, string | null>; total?: number } }> {
    // Heartbeat trước (máy vừa liên lạc được tính vào việc chia), rồi mới lấy phần Page của máy.
    const r = await p;
    const pages = await this.service.botPagesSync().catch(() => null);
    if (!pages) return r;
    const mine = agentId ? await this.control.pageScope(agentId, pages.ids) : null;
    if (!mine) return { ...r, pages };
    const set = new Set(mine);
    return {
      ...r,
      // Nhiều máy (v1.1.9): bot chỉ "biết" Page của mình -> chỉ kéo bù / đếm Page của mình; `total` = tổng Page trên web.
      pages: {
        count: mine.length,
        ids: mine,
        lastDates: Object.fromEntries(Object.entries(pages.lastDates).filter(([id]) => set.has(Number(id)))),
        total: pages.ids.length,
      },
    };
  }

  @Post('wait')
  @HttpCode(200)
  @ApiOperation({
    summary:
      'Chờ tín hiệu (long-poll): như heartbeat nhưng giữ kết nối tối đa `waitSeconds` giây, Admin bấm "Quét" là trả `job` ngay.',
  })
  wait(
    @Headers('x-bot-secret') secret: string | undefined,
    @Body() dto: BotWaitDto,
  ) {
    this.assertSecret(secret);
    const { waitSeconds, ...hb } = dto;
    return this.withPages(this.control.waitForJob(hb, waitSeconds), hb.agentId);
  }

  @Post('runs')
  @HttpCode(200)
  @ApiOperation({
    summary:
      'Bot tự bắt đầu 1 lượt quét (lịch 9:00 / chạy tay) -> ghi lịch sử để web thấy. Trả `id` để báo kết thúc.',
  })
  startRun(
    @Headers('x-bot-secret') secret: string | undefined,
    @Body() dto: BotStartRunDto,
  ) {
    this.assertSecret(secret);
    return this.control.startRun(dto);
  }

  @Post('runs/:id/finish')
  @HttpCode(200)
  @ApiOperation({ summary: 'Bot báo kết thúc 1 lượt quét (thành công / lỗi).' })
  finishRun(
    @Headers('x-bot-secret') secret: string | undefined,
    @Param('id') id: string,
    @Body() dto: BotFinishRunDto,
  ) {
    this.assertSecret(secret);
    return this.control.finishRun(id, dto);
  }
}
