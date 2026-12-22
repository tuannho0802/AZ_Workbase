import {
  IsBoolean,
  IsInt,
  Min,
  Max,
  IsDateString,
  IsArray,
  ArrayMinSize,
  ArrayMaxSize,
  IsOptional,
  Matches,
  ValidateNested,
} from 'class-validator';
import { RETENTION_TARGET_CONFIG } from '../../retention/retention.constants';
import { Type } from 'class-transformer';
import { ApiProperty } from '@nestjs/swagger';

/** Khớp `RetentionService.parseDays()` (sàn `minDays`, trần 3650): ngoài khoảng này job dọn sẽ âm thầm dùng mặc định. */
export const AUDIT_RETENTION_DAYS_MIN =
  RETENTION_TARGET_CONFIG.audit_logs.minDays;
export const AUDIT_RETENTION_DAYS_MAX = 3650;
/** Số ID tối đa mỗi lần xoá hàng loạt (chặn câu `IN (...)` khổng lồ). */
export const AUDIT_BULK_DELETE_MAX_IDS = 1000;

export class UpdateAuditSettingsDto {
  @ApiProperty()
  @IsBoolean()
  enabled: boolean;

  // [AUDIT A3] Trước đây `@IsNumber() @Min(0)`: nhận 0, 3, 1.5, 999999 và LƯU vào `audit_retention_days`, trang
  // cấu hình hiện lại đúng số đó, nhưng RetentionService.parseDays() coi giá trị < 7 / > 3650 / không nguyên là
  // "không hợp lệ" và âm thầm dùng mặc định 90 ngày -> người dùng tưởng log chỉ giữ 3 ngày mà thực tế giữ 90.
  @ApiProperty({
    minimum: AUDIT_RETENTION_DAYS_MIN,
    maximum: AUDIT_RETENTION_DAYS_MAX,
  })
  @IsInt()
  @Min(AUDIT_RETENTION_DAYS_MIN)
  @Max(AUDIT_RETENTION_DAYS_MAX)
  retentionDays: number;
}

export class CleanupAuditLogsDto {
  @ApiProperty()
  @IsDateString()
  from: string;

  @ApiProperty()
  @IsDateString()
  to: string;
}

export class BulkDeleteAuditLogsDto {
  // [AUDIT A3] Trước đây chỉ `@IsArray() @IsNumber({each})`: nhận mảng rỗng, số thực/âm và mảng không giới hạn độ dài
  // (hàng trăm nghìn ID -> 1 câu DELETE ... IN (...) khổng lồ + ghi nguyên mảng vào audit log).
  @ApiProperty({ type: [Number], maxItems: AUDIT_BULK_DELETE_MAX_IDS })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(AUDIT_BULK_DELETE_MAX_IDS)
  @IsInt({ each: true })
  @Min(1, { each: true })
  ids: number[];
}

/** PLAN_RETENTION Phase 2 (A2): 1 khoảng ngày VN, định dạng chặt `YYYY-MM-DD` (FE gửi dayjs.format, không toISOString). */
export class DateRangeDto {
  @ApiProperty({ example: '2026-01-01' })
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'from phải có dạng YYYY-MM-DD' })
  from: string;

  @ApiProperty({ example: '2026-01-31' })
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'to phải có dạng YYYY-MM-DD' })
  to: string;
}

/** Dùng chung cho `POST /audit-logs/cleanup-ranges` và `POST /periodic-tasks/audit-logs/cleanup-ranges`. */
export class CleanupRangesDto {
  @ApiProperty({ type: [DateRangeDto], description: 'Tối đa 20 khoảng' })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => DateRangeDto)
  ranges: DateRangeDto[];

  @ApiProperty({ required: false, description: 'Chỉ có nghĩa với audit_logs: true = xoá cả sự kiện bảo mật (mặc định giữ lại)' })
  @IsOptional()
  @IsBoolean()
  includeSecurityEvents?: boolean;
}
