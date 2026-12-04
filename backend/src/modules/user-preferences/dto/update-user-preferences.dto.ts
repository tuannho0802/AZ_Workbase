import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsObject, IsOptional, IsString, Matches, MaxLength, ValidateIf } from 'class-validator';
import { DENSITIES, FONT_SIZES, HEX_COLOR_PATTERN, SIDEBAR_THEMES, THEME_MODES } from '../user-preferences.constants';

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

  @ApiPropertyOptional({ nullable: true, enum: FONT_SIZES, description: 'Cỡ chữ cơ sở (px); null = mặc định 14' })
  @IsOptional()
  @ValidateIf((_o, v) => v !== null)
  @IsIn(FONT_SIZES as unknown as number[], { message: 'Cỡ chữ chỉ nhận 13, 14, 15, 16 hoặc 18' })
  fontSize?: number | null;

  @ApiPropertyOptional({ enum: DENSITIES })
  @IsOptional()
  @IsIn(DENSITIES as unknown as string[])
  density?: 'comfortable' | 'compact';

  @ApiPropertyOptional({ enum: SIDEBAR_THEMES })
  @IsOptional()
  @IsIn(SIDEBAR_THEMES as unknown as string[])
  sidebarTheme?: 'dark' | 'light' | 'primary';

  @ApiPropertyOptional({ nullable: true, description: '{ order: string[], groupsEnabled: boolean, groups: {id,name,keys}[] | null }' })
  @IsOptional()
  @ValidateIf((_o, v) => v !== null)
  @IsObject()
  sidebarConfig?: Record<string, unknown> | null;
}
