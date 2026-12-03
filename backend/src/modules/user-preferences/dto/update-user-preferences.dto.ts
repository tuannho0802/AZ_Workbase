import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsObject, IsOptional, IsString, Matches, MaxLength, ValidateIf } from 'class-validator';
import { HEX_COLOR_PATTERN, THEME_MODES } from '../user-preferences.constants';

/**
 * Cập nhật 1 phần cài đặt (field nào không gửi thì giữ nguyên). `primaryColor: null` = về màu mặc định,
 * `sidebarConfig: null` = về sidebar mặc định. `sidebarConfig` được làm sạch chi tiết ở service.
 */
export class UpdateUserPreferencesDto {
  @ApiPropertyOptional({ enum: THEME_MODES })
  @IsOptional()
  @IsIn(THEME_MODES as unknown as string[])
  themeMode?: 'light' | 'dark' | 'system';

  @ApiPropertyOptional({ nullable: true, example: '#1677ff' })
  @IsOptional()
  @ValidateIf((_o, v) => v !== null)
  @IsString()
  @Matches(HEX_COLOR_PATTERN, { message: 'Màu phải ở dạng mã HEX, vd #1677ff' })
  primaryColor?: string | null;

  @ApiPropertyOptional({ example: 'be-vietnam-pro' })
  @IsOptional()
  @IsString()
  @MaxLength(60)
  fontFamily?: string;

  @ApiPropertyOptional({ nullable: true, description: '{ order: string[], groupsEnabled: boolean, groups: {id,name,keys}[] | null }' })
  @IsOptional()
  @ValidateIf((_o, v) => v !== null)
  @IsObject()
  sidebarConfig?: Record<string, unknown> | null;
}
