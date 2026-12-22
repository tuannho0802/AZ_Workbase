import { Body, Controller, Get, Post, Query, Request, Res, UseGuards, BadRequestException } from '@nestjs/common';
import type { Response } from 'express';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { AttendanceExportService } from './attendance-export.service';
import { QueryAttendanceLogDto } from '../zk-device/dto/query-attendance-log.dto';
import { QueryAttendanceSummaryDto } from '../zk-device/dto/query-attendance-summary.dto';
import { ExportMonthlyAttendanceDto } from './dto/export-monthly-attendance.dto';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { PermissionGuard } from '../../common/guards/permission.guard';
import { RequirePermission } from '../../common/decorators/require-permission.decorator';
import { GetPermissionScope } from '../../common/decorators/get-permission-scope.decorator';

const XLSX_CONTENT_TYPE =
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/**
 * [AUDIT C-ATT-6] Khoảng ngày tối đa cho 1 lần xuất Excel logs/summary. Cả 2 nhánh tải TOÀN BỘ log của khoảng vào RAM
 * (summary còn gom trong RAM trước khi cắt trang) - trước đây chỉ bắt buộc có from/to, không giới hạn độ dài, nên 1
 * request "2015-01-01 -> 2030-12-31" kéo cả bảng attendance_logs vào 1 function serverless. Đối chiếu nhiều tháng vẫn
 * thoải mái trong 1 năm; cần hơn thì xuất nhiều lần.
 */
export const EXPORT_MAX_RANGE_DAYS = 366;

function assertExportRange(from: string, to: string): void {
  const start = Date.parse(`${from.slice(0, 10)}T00:00:00Z`);
  const end = Date.parse(`${to.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(start) || Number.isNaN(end)) {
    throw new BadRequestException('Khoảng thời gian xuất Excel không hợp lệ');
  }
  if (start > end) {
    throw new BadRequestException('Ngày bắt đầu phải trước hoặc bằng ngày kết thúc');
  }
  if ((end - start) / 86_400_000 + 1 > EXPORT_MAX_RANGE_DAYS) {
    throw new BadRequestException(`Chỉ xuất tối đa ${EXPORT_MAX_RANGE_DAYS} ngày mỗi lần - hãy chia nhỏ khoảng thời gian`);
  }
}

@ApiTags('Xuất Excel chấm công')
@ApiBearerAuth()
@Controller('attendance-export')
  @UseGuards(JwtAuthGuard, PermissionGuard)
// Khớp đúng phạm vi truy cập trang "/attendance-device" (PERMISSIONS.md mục
// 2.3) - ai xem được tab nào thì export được đúng tab đó; Manager tự động bị
// giới hạn đúng phòng ban mình quản lý NGAY TRONG zk-device.service.ts (2
// endpoint logs/summary export đều gọi lại đúng service đó, không lặp lại
// logic phân quyền ở đây). Dùng `attendance.view` (không phải `.manage`) vì
// đây thuần là xuất/đọc dữ liệu, không sửa/xoá gì.
@RequirePermission('attendance.view')
export class AttendanceExportController {
  constructor(private readonly exportService: AttendanceExportService) {}

  private sendXlsx(res: Response, buffer: Buffer, filename: string) {
    res.set({
      'Content-Type': XLSX_CONTENT_TYPE,
      // encodeURIComponent để tên file có dấu tiếng Việt/khoảng trắng vẫn
      // tải xuống đúng tên trên mọi trình duyệt (RFC 5987 - filename*).
      'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`,
    });
    res.send(buffer);
  }

  @Get('logs')
  @ApiOperation({ summary: 'Xuất Excel tab "Logs chấm công" - y chang bảng gốc, có định dạng' })
  async exportLogs(
    @Query() query: QueryAttendanceLogDto,
    @Request() req: any,
    @Res() res: Response,
    @GetPermissionScope() scope?: string | null,
  ) {
    // ⚠️ Bắt buộc chọn khoảng ngày khi export - KHÔNG cho export "toàn bộ
    // data" không giới hạn (đúng yêu cầu đã chốt: luôn phải xác nhận Period
    // qua Modal ở FE trước khi gọi API này; chặn LẶP LẠI ở đây để không phụ
    // thuộc hoàn toàn vào FE - ai gọi thẳng API cũng bị chặn y hệt).
    if (!query.from || !query.to) {
      throw new BadRequestException('Phải chọn khoảng thời gian (from, to) trước khi xuất Excel');
    }
    assertExportRange(query.from, query.to);
    // [AUDIT C-ATT-1] PHẢI chuyển `scope` (PermissionGuard đã gán) xuống service - thiếu tham số này thì
    // getAttendanceLogs() coi như KHÔNG giới hạn phạm vi -> Manager scope 'department' xuất được log của MỌI phòng ban.
    const { buffer, filename } = await this.exportService.exportAttendanceLogs(
      query,
      req.user.id,
      req.user.role,
      scope,
    );
    this.sendXlsx(res, buffer, filename);
  }

  @Get('summary')
  @ApiOperation({ summary: 'Xuất Excel tab "Bảng chấm công" - y chang bảng gốc, có định dạng' })
  async exportSummary(
    @Query() query: QueryAttendanceSummaryDto,
    @Request() req: any,
    @Res() res: Response,
    @GetPermissionScope() scope?: string | null,
  ) {
    if (!query.from || !query.to) {
      throw new BadRequestException('Phải chọn khoảng thời gian (from, to) trước khi xuất Excel');
    }
    assertExportRange(query.from, query.to);
    const { buffer, filename } = await this.exportService.exportAttendanceSummary(
      query,
      req.user.id,
      req.user.role,
      scope,
    );
    this.sendXlsx(res, buffer, filename);
  }

  @Post('monthly')
  @ApiOperation({
    summary:
      'Xuất Excel tab "Tổng hợp chấm công" - nhận thẳng dữ liệu ma trận đã tính sẵn từ FE (xem lý do kiến trúc trong attendance-export.service.ts), không tự tính lại ở BE',
  })
  async exportMonthly(@Body() dto: ExportMonthlyAttendanceDto, @Res() res: Response) {
    const { buffer, filename } = await this.exportService.exportMonthlyAttendance(dto);
    this.sendXlsx(res, buffer, filename);
  }
}