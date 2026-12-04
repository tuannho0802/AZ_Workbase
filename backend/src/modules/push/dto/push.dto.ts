import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsInt,
  IsOptional,
  IsString,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';

export class PushKeysDto {
  @IsString()
  @MaxLength(255)
  p256dh: string;

  @IsString()
  @MaxLength(255)
  auth: string;
}

/** Đăng ký / cập nhật thiết bị - đúng dạng `PushSubscription.toJSON()` của trình duyệt. */
export class RegisterPushSubscriptionDto {
  @ApiProperty({ description: 'URL máy chủ push do trình duyệt cấp' })
  @IsString()
  @MaxLength(2000)
  endpoint: string;

  @ApiProperty({ type: PushKeysDto })
  @ValidateNested()
  @Type(() => PushKeysDto)
  keys: PushKeysDto;

  @ApiPropertyOptional({
    description: 'Tên thiết bị (mặc định tự đoán từ trình duyệt)',
  })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  deviceLabel?: string;
}

export class UpdatePushSubscriptionDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(100)
  deviceLabel?: string;

  @ApiPropertyOptional({ description: 'Tắt riêng thiết bị này' })
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class UnsubscribeByEndpointDto {
  @IsString()
  @MaxLength(2000)
  endpoint: string;
}

/** GĐ 1-2: công tắc tổng. Các cài đặt khác (loại, giờ yên lặng, nội dung) thêm ở GĐ 3-5. */
export class UpdatePushSettingsDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  enabled?: boolean;
}

export class SendTestPushDto {
  @ApiPropertyOptional({
    description: 'Chỉ gửi tới 1 thiết bị (bỏ trống = mọi thiết bị đang bật)',
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  subscriptionId?: number;
}
