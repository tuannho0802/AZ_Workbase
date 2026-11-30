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
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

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

export class KpiPersonThresholdDto {
  @ApiProperty({ example: 5 })
  @IsInt()
  @Min(1)
  userId: number;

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
    enum: ['all', 'person'],
    description:
      'all = KPI chung cho tất cả; person = KPI riêng từng người phụ trách',
  })
  @IsIn(['all', 'person'])
  mode: 'all' | 'person';

  @ApiProperty({ type: KpiThresholdDto })
  @IsObject()
  @ValidateNested()
  @Type(() => KpiThresholdDto)
  all: KpiThresholdDto;

  @ApiProperty({ type: [KpiPersonThresholdDto] })
  @IsArray()
  @ArrayMaxSize(500)
  @ValidateNested({ each: true })
  @Type(() => KpiPersonThresholdDto)
  perUser: KpiPersonThresholdDto[];
}

export class IngestClipDto {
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
}
