import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Length,
  Matches,
  Min,
} from 'class-validator';

export class CreateFanpageTeamDto {
  @ApiProperty({ example: 'Team D' })
  @IsString()
  @IsNotEmpty({ message: 'Tên team là bắt buộc' })
  @Length(1, 50, { message: 'Tên team tối đa 50 ký tự' })
  name: string;

  @ApiPropertyOptional({ example: '#1677ff' })
  @IsOptional()
  @Matches(/^#[0-9a-fA-F]{6}$/, { message: 'Màu phải có dạng #RRGGBB' })
  color?: string;

  @ApiPropertyOptional({ example: 4 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  sortOrder?: number;

  @ApiProperty({
    type: [Number],
    example: [12, 15],
    description:
      'Nhân sự của team (ít nhất 1). Người đang ở team khác sẽ được CHUYỂN sang team này.',
  })
  @IsArray()
  @ArrayMinSize(1, { message: 'Mỗi team cần ít nhất 1 nhân sự' })
  @ArrayMaxSize(500)
  @ArrayUnique({ message: 'Nhân sự bị trùng' })
  @Type(() => Number)
  @IsInt({ each: true })
  @Min(1, { each: true })
  memberIds: number[];
}

export class UpdateFanpageTeamDto {
  @ApiPropertyOptional({ example: 'Team A' })
  @IsOptional()
  @IsString()
  @IsNotEmpty({ message: 'Tên team là bắt buộc' })
  @Length(1, 50, { message: 'Tên team tối đa 50 ký tự' })
  name?: string;

  @ApiPropertyOptional({ example: '#1677ff' })
  @IsOptional()
  @Matches(/^#[0-9a-fA-F]{6}$/, { message: 'Màu phải có dạng #RRGGBB' })
  color?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  sortOrder?: number;

  @ApiPropertyOptional({
    type: [Number],
    description: 'Thay TOÀN BỘ nhân sự của team (ít nhất 1)',
  })
  @IsOptional()
  @IsArray()
  @ArrayMinSize(1, { message: 'Mỗi team cần ít nhất 1 nhân sự' })
  @ArrayMaxSize(500)
  @ArrayUnique({ message: 'Nhân sự bị trùng' })
  @Type(() => Number)
  @IsInt({ each: true })
  @Min(1, { each: true })
  memberIds?: number[];
}

export class TeamStatsQueryDto {
  @ApiPropertyOptional({ example: '2026-11-03' })
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'Ngày phải có dạng YYYY-MM-DD' })
  from?: string;

  @ApiPropertyOptional({ example: '2026-12-02' })
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'Ngày phải có dạng YYYY-MM-DD' })
  to?: string;

  @ApiPropertyOptional({ enum: ['week', 'month'] })
  @IsOptional()
  @IsIn(['week', 'month'])
  groupBy?: 'week' | 'month';
}
