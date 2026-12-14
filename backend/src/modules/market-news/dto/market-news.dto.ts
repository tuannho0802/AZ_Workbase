import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsIn, IsInt, IsISO8601, IsOptional, IsString, Matches, Max, MaxLength, Min } from 'class-validator';
import { NEWS_CATEGORY_CODES } from '../market-news.constants';

const toList = ({ value }: { value: unknown }) =>
  value == null || value === '' ? undefined : (Array.isArray(value) ? value : String(value).split(',')).map((v) => String(v).trim()).filter(Boolean);

export class MarketNewsQueryDto {
  @ApiPropertyOptional({ default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @ApiPropertyOptional({ default: 30, maximum: 100 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;

  @ApiPropertyOptional({ enum: NEWS_CATEGORY_CODES })
  @IsOptional()
  @IsIn(NEWS_CATEGORY_CODES)
  category?: string;

  @ApiPropertyOptional({ description: 'Tìm trong tiêu đề' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;
}

export class EconomicCalendarQueryDto {
  @ApiPropertyOptional({ description: 'ISO 8601 - mặc định: Thứ 2 tuần này (giờ VN)' })
  @IsOptional()
  @IsISO8601()
  from?: string;

  @ApiPropertyOptional({ description: 'ISO 8601 - mặc định: from + 7 ngày' })
  @IsOptional()
  @IsISO8601()
  to?: string;

  @ApiPropertyOptional({ description: 'high,medium,low,holiday,other (phân tách dấu phẩy)' })
  @IsOptional()
  @Transform(toList)
  @IsArray()
  @ArrayMaxSize(5)
  @IsIn(['high', 'medium', 'low', 'holiday', 'other'], { each: true })
  impacts?: string[];

  @ApiPropertyOptional({ description: 'USD,EUR,... (phân tách dấu phẩy)' })
  @IsOptional()
  @Transform(toList)
  @IsArray()
  @ArrayMaxSize(12)
  @Matches(/^[A-Za-z]{2,5}$/, { each: true })
  currencies?: string[];
}
