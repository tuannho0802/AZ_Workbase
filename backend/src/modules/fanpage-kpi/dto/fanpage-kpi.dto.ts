import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsDateString,
  IsIn,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const RUN_ID_RE = /^[A-Za-z0-9_-]{1,32}$/;

export class FanpageKpiReportQueryDto {
  @ApiPropertyOptional({
    example: '2026-11-26',
    description:
      'Ngày KPI (YYYY-MM-DD). Bỏ trống = ngày KPI mới nhất có dữ liệu.',
  })
  @IsOptional()
  @Matches(DATE_RE, { message: 'Ngày không hợp lệ (YYYY-MM-DD)' })
  date?: string;
}

export class FanpageKpiTrendQueryDto {
  @ApiPropertyOptional({ example: '2026-11-18', description: 'Ngày KPI bắt đầu (mặc định 13 ngày trước `to`)' })
  @IsOptional()
  @Matches(DATE_RE, { message: 'Ngày không hợp lệ (YYYY-MM-DD)' })
  from?: string;

  @ApiPropertyOptional({ example: '2026-12-01', description: 'Ngày KPI kết thúc (mặc định ngày KPI hiện tại)' })
  @IsOptional()
  @Matches(DATE_RE, { message: 'Ngày không hợp lệ (YYYY-MM-DD)' })
  to?: string;

  @ApiPropertyOptional({ example: 12, description: 'Chỉ 1 Page' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  fanpageId?: number;
}

export class FanpageKpiExportQueryDto {
  @ApiProperty({ example: '2026-12-01', description: 'Ngày KPI bắt đầu' })
  @Matches(DATE_RE, { message: 'Ngày không hợp lệ (YYYY-MM-DD)' })
  from: string;

  @ApiProperty({ example: '2026-12-07', description: 'Ngày KPI kết thúc (tối đa 31 ngày)' })
  @Matches(DATE_RE, { message: 'Ngày không hợp lệ (YYYY-MM-DD)' })
  to: string;
}

export class UpdateAlertRecipientsDto {
  @ApiProperty({ type: [Number], example: [1, 5], description: 'Id người nhận thông báo bot (trống = chỉ Admin gốc)' })
  @IsArray()
  @ArrayMaxSize(50)
  @IsInt({ each: true })
  @Min(1, { each: true })
  userIds: number[];
}

export class KpiThresholdDto {
  @ApiProperty({ example: 3 })
  @IsInt()
  @Min(0)
  minClips: number;

  @ApiProperty({ example: 1000 })
  @IsInt()
  @Min(0)
  minViews: number;
}

export class KpiPageThresholdDto {
  @ApiProperty({ example: 12, description: 'id của Page (module Fanpage)' })
  @IsInt()
  @Min(1)
  fanpageId: number;

  @ApiPropertyOptional({ example: 2, description: 'Bỏ trống = dùng mức chung' })
  @IsOptional()
  @IsInt()
  @Min(0)
  minClips?: number;

  @ApiPropertyOptional({
    example: 800,
    description: 'Bỏ trống = dùng mức chung',
  })
  @IsOptional()
  @IsInt()
  @Min(0)
  minViews?: number;
}

export class UpdateFanpageKpiSettingsDto {
  @ApiProperty({
    enum: ['all', 'page'],
    description: 'all = KPI chung cho tất cả Page; page = KPI riêng từng Page',
  })
  @IsIn(['all', 'page'])
  mode: 'all' | 'page';

  @ApiProperty({ type: KpiThresholdDto })
  @IsObject()
  @ValidateNested()
  @Type(() => KpiThresholdDto)
  all: KpiThresholdDto;

  @ApiProperty({ type: [KpiPageThresholdDto] })
  @IsArray()
  @ArrayMaxSize(1000)
  @ValidateNested({ each: true })
  @Type(() => KpiPageThresholdDto)
  perPage: KpiPageThresholdDto[];

  @ApiPropertyOptional({ type: [Number], example: [1, 2, 3, 4, 5], description: 'Ngày áp KPI (0 = CN ... 6 = T7). Bỏ trống = giữ như cũ.' })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(7)
  @IsInt({ each: true })
  @Min(0, { each: true })
  @Max(6, { each: true })
  workDays?: number[];
}

export class IngestClipDto {
  @ApiPropertyOptional({
    enum: ['clip', 'post'],
    description: 'clip (mặc định, reel/video) | post (bài viết ảnh/chữ/link, bot v1.1.1+). Bỏ trống: server suy từ link (/posts/, permalink.php = post)',
  })
  @IsOptional()
  @IsIn(['clip', 'post'])
  kind?: 'clip' | 'post';

  @ApiProperty({
    example: '1712374920486450',
    description: 'ID clip trên nền tảng (reel id)',
  })
  @IsString()
  @MaxLength(64)
  externalId: string;

  @ApiPropertyOptional({
    example: 'https://www.facebook.com/reel/1712374920486450/',
  })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  url?: string;

  @ApiPropertyOptional({ example: 'CẬP NHẬT GIÁ VÀNG HÔM NAY!' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  title?: string;

  @ApiProperty({
    example: '2026-11-26T04:57:12.000Z',
    description: 'Thời điểm đăng (ISO 8601)',
  })
  @IsDateString()
  publishedAt: string;

  @ApiProperty({ example: 1800 })
  @IsInt()
  @Min(0)
  views: number;

  @ApiPropertyOptional({
    example: '1,8K',
    description: 'Số view đúng như Facebook hiển thị',
  })
  @IsOptional()
  @IsString()
  @MaxLength(20)
  viewsText?: string;

  @ApiProperty({ example: 12 })
  @IsInt()
  @Min(0)
  likes: number;

  @ApiProperty({ example: 3 })
  @IsInt()
  @Min(0)
  comments: number;

  @ApiPropertyOptional({
    example: 2,
    description: 'Lượt chia sẻ. Bỏ trống = bot không đọc được (giữ số cũ nếu có, web báo thiếu số liệu)',
  })
  @IsOptional()
  @IsInt()
  @Min(0)
  shares?: number;
}

export class IngestPageDto {
  @ApiProperty({
    example: 12,
    description:
      'id của Page trong module Fanpage (lấy từ GET /fanpage-kpi-bot/pages)',
  })
  @IsInt()
  @Min(1)
  fanpageId: number;

  @ApiPropertyOptional({ example: 847, description: 'Tổng follower lúc quét' })
  @IsOptional()
  @IsInt()
  @Min(0)
  followers?: number;

  @ApiProperty({ type: [IngestClipDto] })
  @IsArray()
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => IngestClipDto)
  clips: IngestClipDto[];
}

export class IngestFanpageKpiDto {
  @ApiProperty({
    example: '2026-11-26',
    description: 'Ngày KPI: khung 9:00 ngày này -> 9:00 ngày hôm sau (giờ VN)',
  })
  @Matches(DATE_RE, { message: 'Ngày không hợp lệ (YYYY-MM-DD)' })
  date: string;

  @ApiPropertyOptional({
    example: true,
    description: 'Bỏ trống = server tự tính (đã qua 9:00 hôm sau = chốt)',
  })
  @IsOptional()
  @IsBoolean()
  isFinal?: boolean;

  @ApiProperty({ type: [IngestPageDto] })
  @IsArray()
  @ArrayMaxSize(500)
  @ValidateNested({ each: true })
  @Type(() => IngestPageDto)
  pages: IngestPageDto[];

  @ApiPropertyOptional({
    enum: ['replace', 'merge'],
    description:
      'replace (mặc định) = danh sách clip gửi lên là TOÀN BỘ clip của (Page, ngày) - clip không có bị xoá. merge = quét bù: chỉ cập nhật / thêm các clip gửi lên, giữ clip khác',
  })
  @IsOptional()
  @IsIn(['replace', 'merge'])
  mode?: 'replace' | 'merge';

  @ApiPropertyOptional({
    example: 'a1b2c3d4',
    description:
      'Id lượt quét (từ heartbeat job / POST runs) - có thì số liệu trước/sau được ghi vào "Chi tiết" của lượt đó',
  })
  @IsOptional()
  @Matches(RUN_ID_RE, { message: 'runId không hợp lệ' })
  runId?: string;

  @ApiPropertyOptional({
    description:
      'Chế độ replace: true = cho phép ghi 0 clip đè lên ngày đang có clip (mặc định KHÔNG - giữ số cũ, tránh ghi 0 khi bot đọc hỏng Facebook)',
  })
  @IsOptional()
  @IsBoolean()
  allowEmpty?: boolean;
}

// ===== Cầu nối web <-> bot (heartbeat, Quét ngay, lịch sử chạy) =====

const SCAN_MODES = ['catchup', 'today', 'date', 'backfill', 'newpages', 'page', 'weekly'] as const;
/** Lượt chạy bot tự tạo có thêm `range` (quét lại khoảng ngày, bấm ở giao diện bot). */
const RUN_MODES = [...SCAN_MODES, 'range'] as const;

export class RequestBotScanDto {
  @ApiProperty({
    enum: [...SCAN_MODES],
    description:
      'catchup = quét các ngày đã chốt còn thiếu (như lịch 9:00); today = số tạm tính từ 9:00 hôm nay tới giờ; date = quét lại đúng 1 ngày KPI; backfill = quét bù số liệu reel (lượt xem, cảm xúc, bình luận, chia sẻ) của 1 ngày KPI; newpages = kéo số liệu các ngày gần nhất cho Page mới thêm / còn thiếu ngày (bot v1.0.5+); weekly = TỔNG KẾT TUẦN: quét lại T2-T7 của tuần chứa `date` (bỏ trống = tuần hiện tại), chế độ cập nhật không ghi đè (bot v1.2.0+)',
  })
  @IsIn([...SCAN_MODES])
  mode: 'catchup' | 'today' | 'date' | 'backfill' | 'newpages' | 'page' | 'weekly';

  @ApiPropertyOptional({ example: 12, description: 'Bắt buộc khi mode = page: quét riêng Page này (bot v1.0.9+)' })
  @IsOptional()
  @IsInt()
  @Min(1)
  fanpageId?: number;

  @ApiPropertyOptional({
    example: '2026-11-29',
    description: 'Bắt buộc khi mode = date / backfill; mode = weekly: 1 ngày bất kỳ trong tuần cần tổng kết',
  })
  @IsOptional()
  @Matches(DATE_RE, { message: 'Ngày không hợp lệ (YYYY-MM-DD)' })
  date?: string;

  @ApiPropertyOptional({
    description:
      'Chỉ dùng với mode = page (bot v1.1.0+): quét lại Page + XÁC MINH follower rồi ghi đè số liệu đúng, gỡ cờ Nghi ngờ.',
  })
  @IsOptional()
  @IsBoolean()
  verify?: boolean;

  @ApiPropertyOptional({
    enum: ['replace', 'merge', 'missing'],
    description:
      'Chỉ dùng với mode = date (bot v1.2.1+): replace = GHI ĐÈ số liệu ngày đó (mặc định, như cũ); merge = BỔ SUNG (giữ reel / bài cũ, chỉ thêm / cập nhật mục đọc được); missing = chỉ quét Page CHƯA có số liệu chốt ngày đó.',
  })
  @IsOptional()
  @IsIn(['replace', 'merge', 'missing'])
  write?: 'replace' | 'merge' | 'missing';
}

/** Xem trước trước khi "Quét lại ngày" (v1.2.1): ngày đó đã có bao nhiêu Page có số liệu. */
export class BotScanPreviewQueryDto {
  @ApiProperty({ example: '2026-12-10' })
  @Matches(DATE_RE, { message: 'Ngày không hợp lệ (YYYY-MM-DD)' })
  date: string;
}

export class BotFacebookStatusDto {
  @ApiProperty({ enum: ['ok', 'logged_out', 'checkpoint', 'error', 'missing', 'unknown'] })
  @IsIn(['ok', 'logged_out', 'checkpoint', 'error', 'missing', 'unknown'])
  status: 'ok' | 'logged_out' | 'checkpoint' | 'error' | 'missing' | 'unknown';

  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString()
  checkedAt?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(300)
  detail?: string;

  @ApiPropertyOptional({ example: '…1234' })
  @IsOptional()
  @IsString()
  @MaxLength(20)
  account?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(60)
  label?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(50)
  backups?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(50)
  healthyBackups?: number;
}

export class BotScheduleDto {
  @ApiProperty()
  @IsBoolean()
  enabled: boolean;

  @ApiPropertyOptional({ example: '09:00', description: 'Quét sáng: chốt ngày KPI hôm qua' })
  @IsOptional()
  @Matches(/^([01]\d|2[0-3]):[0-5]\d$/, { message: 'Giờ HH:MM' })
  morning?: string;

  @ApiPropertyOptional({ example: '18:00', description: 'Quét tối: tạm tính ngày KPI hiện tại' })
  @IsOptional()
  @Matches(/^([01]\d|2[0-3]):[0-5]\d$/, { message: 'Giờ HH:MM' })
  evening?: string;

  @ApiPropertyOptional({ example: '23:59', description: 'Bot v1.2.0 - Tổng kết tuần: giờ chạy (bỏ trống = tắt)' })
  @IsOptional()
  @Matches(/^([01]\d|2[0-3]):[0-5]\d$/, { message: 'Giờ HH:MM' })
  weekly?: string;

  @ApiPropertyOptional({ example: 0, description: 'Bot v1.2.0 - Tổng kết tuần: thứ chạy (0 = CN ... 6 = T7)' })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(6)
  weeklyDay?: number;
}

export class BotProgressDto {
  @ApiProperty({ example: 12 })
  @IsInt()
  @Min(0)
  @Max(100000)
  done: number;

  @ApiProperty({ example: 42 })
  @IsInt()
  @Min(0)
  @Max(100000)
  total: number;
}

export class BotHeartbeatDto {
  @ApiProperty({
    enum: ['idle', 'running', 'stopped'],
    description: 'stopped = bot vừa TẮT bằng nút nguồn (không tự chạy lại)',
  })
  @IsIn(['idle', 'running', 'stopped'])
  status: 'idle' | 'running' | 'stopped';

  @ApiPropertyOptional({ example: 'DESKTOP-OFFICE' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  host?: string;

  @ApiPropertyOptional({ example: '1.1.0' })
  @IsOptional()
  @IsString()
  @MaxLength(20)
  version?: string;

  @ApiPropertyOptional({ example: 'Đang quét GIÁ VÀNG (3/12)' })
  @IsOptional()
  @IsString()
  @MaxLength(300)
  message?: string;

  @ApiPropertyOptional({ example: 60, description: 'Chu kỳ heartbeat hiện tại (giây)' })
  @IsOptional()
  @IsInt()
  @Min(5)
  pollSeconds?: number;

  @ApiPropertyOptional({ example: '2026-12-01T02:00:00.000Z' })
  @IsOptional()
  @IsDateString()
  nextScheduledAt?: string;

  @ApiPropertyOptional({
    example: true,
    description:
      'false = chỉ báo Online, KHÔNG nhận yêu cầu "Quét ngay" (dùng cho npm run check). Mặc định true.',
  })
  @IsOptional()
  @IsBoolean()
  claim?: boolean;
  @ApiPropertyOptional({ type: BotScheduleDto, description: 'Lịch quét sáng / tối của bot (v1.0.6+)' })
  @IsOptional()
  @ValidateNested()
  @Type(() => BotScheduleDto)
  schedule?: BotScheduleDto;

  @ApiPropertyOptional({ example: 27, description: 'Số Page bot đang biết (bot v1.0.5+)' })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(10000)
  pageCount?: number;

  @ApiPropertyOptional({ type: BotFacebookStatusDto, description: 'Trạng thái tài khoản Facebook của bot (v1.0.3+)' })
  @IsOptional()
  @ValidateNested()
  @Type(() => BotFacebookStatusDto)
  facebook?: BotFacebookStatusDto;

  @ApiPropertyOptional({ example: true, description: 'Bot gửi kèm mã lượt đang chạy (v1.0.7+) -> web phát hiện lượt treo ngay' })
  @IsOptional()
  @IsBoolean()
  runTracking?: boolean;

  @ApiPropertyOptional({ example: 'a1b2c3d4', nullable: true, description: 'Mã lượt bot đang chạy, null = rảnh (v1.0.7+)' })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  activeRunId?: string | null;

  @ApiPropertyOptional({ example: false, description: 'Có lượt quét chạy ở tiến trình khác trên máy bot (v1.0.7+)' })
  @IsOptional()
  @IsBoolean()
  lockedElsewhere?: boolean;

  @ApiPropertyOptional({ type: BotProgressDto, description: 'Tiến độ lượt đang chạy (v1.0.7+)' })
  @IsOptional()
  @ValidateNested()
  @Type(() => BotProgressDto)
  progress?: BotProgressDto;

  @ApiPropertyOptional({ example: 'k3f9a2b7c1d0', description: 'Bot v1.1.9: mã máy (Tool tự sinh) - chạy nhiều VPS thì mỗi máy 1 mã.' })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  agentId?: string;

  @ApiPropertyOptional({ example: 'A4', description: 'Bot v1.1.9: tên máy đặt ở Tool (rỗng = chưa đặt).' })
  @IsOptional()
  @IsString()
  @MaxLength(60)
  agentName?: string | null;

  @ApiPropertyOptional({ description: 'Bot v1.1.9: lúc đặt tên máy ở Tool (bên đổi sau - web / Tool - thắng).' })
  @IsOptional()
  @IsDateString()
  agentNameAt?: string;

  @ApiPropertyOptional({ example: 3, description: 'Bot v1.1.9: số tab quét song song đang dùng.' })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(10)
  tabs?: number;

  @ApiPropertyOptional({ description: 'Bot v1.1.9: bỏ giới hạn số tab theo RAM.' })
  @IsOptional()
  @IsBoolean()
  ignoreRam?: boolean;
}

export class BotStartRunDto {
  @ApiProperty({ enum: ['schedule', 'manual'] })
  @IsIn(['schedule', 'manual'])
  source: 'schedule' | 'manual';

  @ApiProperty({ enum: [...RUN_MODES] })
  @IsIn([...RUN_MODES])
  mode: 'catchup' | 'today' | 'date' | 'backfill' | 'range' | 'newpages' | 'page' | 'weekly';

  @ApiPropertyOptional({ example: '2026-11-29' })
  @IsOptional()
  @Matches(DATE_RE, { message: 'Ngày không hợp lệ (YYYY-MM-DD)' })
  date?: string;

  @ApiPropertyOptional({ example: 'k3f9a2b7c1d0', description: 'Bot v1.1.9: mã máy (Tool tự sinh) - chạy nhiều VPS thì mỗi máy 1 mã.' })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  agentId?: string;

  @ApiPropertyOptional({
    example: '0f8e2c1a-5b7d-4c3e-9a1f-2d6b8e4c7a90',
    description:
      'Bot tự sinh cho mỗi lần bắt đầu lượt: gửi lại cùng mã (timeout -> thử lại) -> trả lại lượt cũ, không tạo lượt trùng.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  requestKey?: string;
}

export class BotFinishRunDto {
  @ApiProperty({ enum: ['success', 'failed'] })
  @IsIn(['success', 'failed'])
  status: 'success' | 'failed';

  @ApiPropertyOptional({ example: 'Đã gửi ngày 2026-11-29 (12 Page)' })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  message?: string;

  @ApiPropertyOptional({ type: [String], example: ['2026-11-29'] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(31)
  @Matches(DATE_RE, { each: true, message: 'Ngày không hợp lệ (YYYY-MM-DD)' })
  dates?: string[];

  @ApiPropertyOptional({ example: 12 })
  @IsOptional()
  @IsInt()
  @Min(0)
  pagesOk?: number;

  @ApiPropertyOptional({ type: [String], example: ['GIÁ VÀNG'] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(500)
  @IsString({ each: true })
  @MaxLength(200, { each: true })
  pagesFailed?: string[];

  @ApiPropertyOptional({
    type: () => [BotRunPageDto],
    description: 'Chi tiết từng Page trong lượt (bot bản mới 1.0.0)',
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(500)
  @ValidateNested({ each: true })
  @Type(() => BotRunPageDto)
  pages?: BotRunPageDto[];

  @ApiPropertyOptional({
    type: () => [BotRunLogDto],
    description: 'Nhật ký từng bước của bot trong lượt (tối đa 400 dòng)',
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(400)
  @ValidateNested({ each: true })
  @Type(() => BotRunLogDto)
  logs?: BotRunLogDto[];
}

export class BotRunPageDateDto {
  @Matches(DATE_RE, { message: 'Ngày không hợp lệ (YYYY-MM-DD)' })
  date: string;

  @IsInt()
  @Min(0)
  clips: number;

  @IsInt()
  @Min(0)
  views: number;
}

export class BotUrlFixedDto {
  @IsString()
  @MaxLength(500)
  from: string;

  @IsString()
  @MaxLength(500)
  to: string;

  @IsBoolean()
  saved: boolean;
}

export class BotRunPageDto {
  @IsInt()
  @Min(1)
  fanpageId: number;

  @IsString()
  @MaxLength(200)
  name: string;

  @IsBoolean()
  ok: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  error?: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  clipsFound?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  followers?: number | null;

  @IsOptional()
  @IsInt()
  @Min(0)
  durationMs?: number;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(31)
  @ValidateNested({ each: true })
  @Type(() => BotRunPageDateDto)
  perDate?: BotRunPageDateDto[];

  @ApiPropertyOptional({
    example: 'thấy: Reels 12, Video 3 · đã mở 6 · 2 trong khung giờ · 4 cũ hơn',
    description: 'Chẩn đoán của bot (giải thích số clip, nhất là khi ra 0 clip)',
  })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  diag?: string;

  @ApiPropertyOptional({ example: true, description: 'Page mới chưa có reel / video nào (bot v1.0.7+)' })
  @IsOptional()
  @IsBoolean()
  noReels?: boolean;

  @ApiPropertyOptional({ example: '2026-12-05', description: 'Ngày KPI của reel đầu tiên Page đăng (bot v1.0.7+)' })
  @IsOptional()
  @Matches(DATE_RE, { message: 'Ngày không hợp lệ (YYYY-MM-DD)' })
  firstReelDate?: string;

  @ApiPropertyOptional({ type: () => BotUrlFixedDto, description: 'Bot v1.2.0: link Page là link CHIA SẺ -> bot đã mở ra link Page thật' })
  @IsOptional()
  @ValidateNested()
  @Type(() => BotUrlFixedDto)
  urlFixed?: BotUrlFixedDto;

  @ApiPropertyOptional({
    description: 'Bot v1.2.0 (Tổng kết tuần): reel / bài viết của Page được gửi là mới, cập nhật số liệu hay không đổi',
    example: { clips: { added: 1, updated: 4, unchanged: 2 }, posts: { added: 0, updated: 1, unchanged: 3 } },
  })
  @IsOptional()
  @IsObject()
  updates?: { clips: { added: number; updated: number; unchanged: number }; posts: { added: number; updated: number; unchanged: number } };
}

/** Bot v1.2.0: Page đang lưu link CHIA SẺ (facebook.com/share/...) -> sửa thành link Page thật bot vừa mở ra. */
export class BotPageUrlDto {
  @ApiProperty({ example: 12 })
  @IsInt()
  @Min(1)
  fanpageId: number;

  @ApiProperty({ example: 'https://www.facebook.com/share/14vxauHXcuS/?mibextid=wwXIfr', description: 'Link đang lưu (bot đọc từ /pages)' })
  @IsString()
  @MaxLength(500)
  from: string;

  @ApiProperty({ example: 'https://www.facebook.com/profile.php?id=61550000000000', description: 'Link Page thật' })
  @IsString()
  @MaxLength(500)
  url: string;
}

export class BotRunLogDto {
  @IsDateString()
  at: string;

  @IsString()
  @MaxLength(500)
  msg: string;
}

export class BotWaitDto extends BotHeartbeatDto {
  @ApiPropertyOptional({
    example: 25,
    description:
      'Chờ tín hiệu (long-poll): giữ kết nối tối đa N giây, có yêu cầu "Quét" là trả `job` ngay. 5-55, mặc định 25.',
  })
  @IsOptional()
  @IsInt()
  @Min(5)
  @Max(55)
  waitSeconds?: number;
}

// ===== Lịch sử lượt quét: phân trang, xoá, dọn log =====
export class BotRunsQueryDto {
  @ApiPropertyOptional({ example: 1, description: 'Trang (bắt đầu từ 1)' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @ApiPropertyOptional({ example: 20, description: 'Số lượt mỗi trang (mặc định 20, tối đa 100)' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;
}

export class DeleteBotRunsQueryDto {
  @ApiPropertyOptional({ example: 30, description: 'Xoá các lượt bắt đầu cũ hơn N ngày (1-3650)' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(3650)
  olderThanDays?: number;

  @ApiPropertyOptional({ example: 'true', description: "'true' = xoá TẤT CẢ log lịch sử (trừ lượt đang chạy)" })
  @IsOptional()
  @IsIn(['true', 'false'])
  all?: 'true' | 'false';
}

export class UpdateRunLogSettingsDto {
  @ApiPropertyOptional({ example: false, description: 'Bật cron tự xoá log cũ (mặc định TẮT)' })
  @IsOptional()
  @IsBoolean()
  cleanupEnabled?: boolean;

  @ApiPropertyOptional({ example: 30, description: 'Giữ lịch sử bao nhiêu ngày gần nhất (1-365, mặc định 30)' })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(365)
  keepDays?: number;
}


// ===== Quét bù số liệu reel 1 ngày (bot) =====
export class BotBackfillTargetsQueryDto {
  @ApiProperty({ example: '2026-12-01', description: 'Ngày KPI cần quét bù' })
  @Matches(DATE_RE, { message: 'Ngày không hợp lệ (YYYY-MM-DD)' })
  date: string;
}

export class BotPostMetricItemDto {
  @ApiProperty({ example: 77, description: 'id bài đăng (module Fanpage) - lấy từ backfill-targets' })
  @IsInt()
  @Min(1)
  postId: number;

  @ApiPropertyOptional({ example: 1800, description: 'Bỏ trống = bot không đọc được lượt xem' })
  @IsOptional()
  @IsInt()
  @Min(0)
  views?: number;

  @ApiProperty({ example: 12 })
  @IsInt()
  @Min(0)
  likes: number;

  @ApiProperty({ example: 3 })
  @IsInt()
  @Min(0)
  comments: number;

  @ApiPropertyOptional({ example: 1 })
  @IsOptional()
  @IsInt()
  @Min(0)
  shares?: number;
}

export class BotFollowersDto {
  @ApiProperty({ example: 12 })
  @IsInt()
  @Min(1)
  fanpageId: number;

  @ApiPropertyOptional({ example: 847, description: 'Tổng follower lúc quét (thiếu = bot không đọc được)' })
  @IsOptional()
  @IsInt()
  @Min(0)
  followers?: number;

  @ApiPropertyOptional({ example: '2026-12-04', description: 'Ngày tạo Page (Minh bạch Trang)' })
  @IsOptional()
  @Matches(DATE_RE, { message: 'Ngày không hợp lệ (YYYY-MM-DD)' })
  pageCreatedDate?: string;

  @ApiPropertyOptional({ description: 'true = lượt kiểm tra lại lúc rảnh' })
  @IsOptional()
  @IsBoolean()
  recheck?: boolean;

  @ApiPropertyOptional({
    description:
      'Bot v1.1.0: true = số follower đã XÁC MINH (đọc 2 lần, theo yêu cầu "Xác minh & quét đè") -> ghi đè số đang hiển thị, gỡ cờ Nghi ngờ.',
  })
  @IsOptional()
  @IsBoolean()
  verify?: boolean;
}

export class BotPostMetricsDto {
  @ApiProperty({ example: 12 })
  @IsInt()
  @Min(1)
  fanpageId: number;

  @ApiProperty({ type: [BotPostMetricItemDto] })
  @IsArray()
  @ArrayMaxSize(500)
  @ValidateNested({ each: true })
  @Type(() => BotPostMetricItemDto)
  items: BotPostMetricItemDto[];
}

export class FanpageKpiWeeklyQueryDto {
  @ApiPropertyOptional({ example: '2026-12-07', description: '1 ngày bất kỳ trong tuần (bỏ trống = tuần của ngày KPI hiện tại)' })
  @IsOptional()
  @Matches(DATE_RE, { message: 'Ngày không hợp lệ (YYYY-MM-DD)' })
  date?: string;
}

/** Đổi tên máy bot (VPS) từ web - v1.1.9. Rỗng = bỏ tên (hiện theo tên máy Windows). */
export class RenameBotAgentDto {
  @ApiPropertyOptional({ example: 'A12' })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  name?: string | null;
}

export class BotPageAssignmentDto {
  @ApiProperty({ example: 12 })
  @IsInt()
  @Min(1)
  fanpageId: number;

  @ApiPropertyOptional({ example: 'k3f9a2b7c1d0', description: 'null = Page về chia tự động' })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  agentId?: string | null;
}

/** Gán Page cho máy bot - v1.1.9. */
export class AssignBotPagesDto {
  @ApiProperty({ type: [BotPageAssignmentDto] })
  @IsArray()
  @ArrayMaxSize(1000)
  @ValidateNested({ each: true })
  @Type(() => BotPageAssignmentDto)
  items: BotPageAssignmentDto[];
}

/** "Chia đều lại" (mode even) / "Chia tự động" (mode auto) - v1.1.9. */
export class RebalanceBotPagesDto {
  @ApiProperty({ enum: ['even', 'auto'] })
  @IsIn(['even', 'auto'])
  mode: 'even' | 'auto';
}
