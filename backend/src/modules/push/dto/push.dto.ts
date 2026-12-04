import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { HHMM } from '../push-quiet';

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

/** Cài đặt đẩy (PUT /me/push/settings) - chỉ gửi trường cần đổi. */
export class UpdatePushSettingsDto {
  @ApiPropertyOptional({ description: 'Công tắc tổng' })
  @IsOptional()
  @IsBoolean()
  enabled?: boolean;

  @ApiPropertyOptional({
    description:
      'Khoá đẩy ĐANG TẮT (khoá sự kiện hoặc `module:<key>`) - khoá lạ bị bỏ qua',
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(200)
  @IsString({ each: true })
  @MaxLength(60, { each: true })
  disabledKeys?: string[];

  @ApiPropertyOptional({ enum: ['detailed', 'compact'] })
  @IsOptional()
  @IsIn(['detailed', 'compact'])
  contentMode?: 'detailed' | 'compact';

  @ApiPropertyOptional({ description: 'Bật giờ yên lặng' })
  @IsOptional()
  @IsBoolean()
  quietEnabled?: boolean;

  @ApiPropertyOptional({ example: '22:00' })
  @IsOptional()
  @Matches(HHMM, { message: 'Giờ bắt đầu phải dạng HH:mm' })
  quietStart?: string;

  @ApiPropertyOptional({ example: '07:00' })
  @IsOptional()
  @Matches(HHMM, { message: 'Giờ kết thúc phải dạng HH:mm' })
  quietEnd?: string;

  @ApiPropertyOptional({
    description: 'Các thứ áp dụng (0 = CN … 6 = T7); rỗng = mọi ngày',
    type: [Number],
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(7)
  @IsInt({ each: true })
  @Min(0, { each: true })
  @Max(6, { each: true })
  quietDays?: number[];

  @ApiPropertyOptional({
    description: 'Vẫn đẩy thông báo từ quản lý trong giờ yên lặng',
  })
  @IsOptional()
  @IsBoolean()
  quietAllowManual?: boolean;

  @ApiPropertyOptional({ example: 'Asia/Ho_Chi_Minh' })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  timezone?: string;

  @ApiPropertyOptional({ enum: ['summary', 'each', 'off'] })
  @IsOptional()
  @IsIn(['summary', 'each', 'off'])
  catchupMode?: 'summary' | 'each' | 'off';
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
