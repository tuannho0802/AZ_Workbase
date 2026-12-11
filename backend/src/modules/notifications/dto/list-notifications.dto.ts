import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

export const NOTIFICATION_CATEGORY_VALUES = [
  'customer',
  'task',
  'manual',
] as const;

export class ListNotificationsDto {
  @ApiPropertyOptional({
    description: 'Cursor opaque từ `nextCursor` của trang trước',
  })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  cursor?: string;

  @ApiPropertyOptional({ default: 20, minimum: 1, maximum: 50 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(50)
  limit?: number;

  @ApiPropertyOptional({ description: 'Chỉ lấy thông báo chưa đọc' })
  @IsOptional()
  @Transform(({ value }) => value === true || value === 'true' || value === '1')
  @IsBoolean()
  unreadOnly?: boolean;

  @ApiPropertyOptional({
    description:
      'true = CHỈ lấy thông báo ĐÃ ẨN (dismissedAt khác NULL, chỉ thông báo thủ công mới có trạng thái này - xem `remove()`); mặc định (false/không truyền) = lấy thông báo đang hiện như cũ.',
  })
  @IsOptional()
  @Transform(({ value }) => value === true || value === 'true' || value === '1')
  @IsBoolean()
  dismissed?: boolean;

  @ApiPropertyOptional({ enum: NOTIFICATION_CATEGORY_VALUES })
  @IsOptional()
  @IsIn(NOTIFICATION_CATEGORY_VALUES as unknown as string[])
  category?: 'customer' | 'task' | 'manual';
}

export class ReadAllNotificationsDto {
  @ApiPropertyOptional({ enum: NOTIFICATION_CATEGORY_VALUES })
  @IsOptional()
  @IsIn(NOTIFICATION_CATEGORY_VALUES as unknown as string[])
  category?: 'customer' | 'task' | 'manual';
}

/** Thao tác hàng loạt trên hộp thư (v1.2.1). */
export const NOTIFICATION_BULK_ACTIONS = ['read', 'hide', 'restore', 'purge'] as const;
export type NotificationBulkAction = (typeof NOTIFICATION_BULK_ACTIONS)[number];

export class BulkNotificationsDto {
  @ApiProperty({
    enum: NOTIFICATION_BULK_ACTIONS,
    description:
      'read = đánh dấu đã đọc; hide = ẩn ("xoá" khỏi hộp thư, khôi phục được ở tab Đã ẩn); restore = khôi phục thông báo đã ẩn; purge = XOÁ VĨNH VIỄN (chỉ thông báo đã ẩn).',
  })
  @IsIn(NOTIFICATION_BULK_ACTIONS as unknown as string[])
  action: NotificationBulkAction;

  @ApiPropertyOptional({ type: [Number], description: 'Các thông báo được chọn (tối đa 500). Bỏ trống khi all = true.' })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(500)
  @IsInt({ each: true })
  @Min(1, { each: true })
  ids?: number[];

  @ApiPropertyOptional({
    description:
      'true = áp cho TẤT CẢ thông báo của tab đang xem (read / hide: thông báo đang hiện; restore / purge: thông báo đã ẩn), lọc theo category nếu có.',
  })
  @IsOptional()
  @IsBoolean()
  all?: boolean;

  @ApiPropertyOptional({ enum: NOTIFICATION_CATEGORY_VALUES })
  @IsOptional()
  @IsIn(NOTIFICATION_CATEGORY_VALUES as unknown as string[])
  category?: 'customer' | 'task' | 'manual';
}
