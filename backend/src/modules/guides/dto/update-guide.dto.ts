import { ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import { IsISO8601, IsOptional } from 'class-validator';
import { CreateGuideDto } from './create-guide.dto';

/** Mọi trường tuỳ chọn. `roleIds: []` = bỏ giới hạn role (mọi role xem được); không gửi `roleIds` = giữ nguyên. */
export class UpdateGuideDto extends PartialType(CreateGuideDto) {
  /**
   * Khoá lạc quan: `updatedAt` của bản mà trình soạn đã mở. Bài đã bị người khác lưu sau đó -> 409 thay vì ghi đè im lặng.
   * Không gửi = không kiểm tra (script `guides:sync`, client cũ).
   */
  @ApiPropertyOptional({
    description: 'updatedAt của bản đang sửa (ISO 8601) - lệch với DB -> 409',
  })
  @IsOptional()
  @IsISO8601()
  expectedUpdatedAt?: string;
}
