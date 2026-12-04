import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsIn, IsInt, IsOptional, IsString, MaxLength, Min } from 'class-validator';

export const SUPERVISOR_SCOPES = ['all', 'departments', 'users'] as const;
export const SUPERVISOR_MAX_IDS = 200;

/** Tạo / sửa cấu hình giám sát của 1 người (PUT /periodic-task-supervisors/:userId). */
export class UpsertSupervisorDto {
  @ApiProperty({ enum: SUPERVISOR_SCOPES, description: 'all = toàn bộ Task; departments = theo phòng ban; users = theo người' })
  @IsIn(SUPERVISOR_SCOPES as unknown as string[])
  scope: (typeof SUPERVISOR_SCOPES)[number];

  @ApiPropertyOptional({ type: [Number], description: 'Bắt buộc khi scope = departments' })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(SUPERVISOR_MAX_IDS)
  @Type(() => Number)
  @IsInt({ each: true })
  @Min(1, { each: true })
  departmentIds?: number[];

  @ApiPropertyOptional({ type: [Number], description: 'Bắt buộc khi scope = users (Task họ là phụ trách chính HOẶC phụ)' })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(SUPERVISOR_MAX_IDS)
  @Type(() => Number)
  @IsInt({ each: true })
  @Min(1, { each: true })
  userIds?: number[];

  @ApiPropertyOptional({ default: true, description: 'false = tạm dừng nhận thông báo (giữ cấu hình)' })
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  note?: string | null;
}
