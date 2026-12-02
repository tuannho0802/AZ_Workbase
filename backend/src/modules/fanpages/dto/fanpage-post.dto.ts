import { IsString, IsNotEmpty, IsInt, Length, IsOptional, Matches, Max, MaxLength, Min, IsEmail, ValidateIf, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

// Bài đăng: CHỈ XEM (bot quét Facebook tạo / cập nhật) - không còn DTO thêm / sửa / dán nhiều link.
// Ngoại lệ duy nhất: GHI CHÚ của bài (không phải số liệu) được sửa nhanh ngay trên bảng.
export class UpdateFanpagePostNoteDto {
    @ApiProperty({ example: 'Bài ghim đầu trang 3 ngày', nullable: true, description: 'Ghi chú của bài. Chuỗi rỗng / null = xoá ghi chú.' })
    @ValidateIf((_o, v) => v !== null)
    @IsString()
    @MaxLength(5000, { message: 'Ghi chú tối đa 5000 ký tự' })
    note: string | null;
}

export class FanpageLeadDto {
    @ApiProperty({ example: 'Nguyễn Văn A' })
    @IsString()
    @IsNotEmpty({ message: 'Họ tên là bắt buộc' })
    @Length(1, 100, { message: 'Họ tên tối đa 100 ký tự' })
    name: string;

    @ApiProperty({ example: '0901234567' })
    @IsString()
    @Matches(/^(09|08|07|03|05)[0-9]{8}$/, { message: 'Số điện thoại không hợp lệ (Ví dụ: 0912345678)' })
    phone: string;

    @ApiPropertyOptional()
    @IsOptional()
    @IsEmail({}, { message: 'Email không hợp lệ' })
    @Length(0, 255)
    email?: string;

    @ApiPropertyOptional({ description: 'Bỏ trống = nền tảng của Page nếu khớp 1 nguồn đang mở' })
    @IsOptional()
    @IsString()
    @Length(0, 100)
    source?: string;

    @ApiPropertyOptional()
    @IsOptional()
    @IsString()
    @Length(0, 5000)
    note?: string;
}

export class FanpageLeadsQueryDto {
    @ApiPropertyOptional({ default: 1 })
    @IsOptional()
    @Type(() => Number)
    @IsInt()
    @Min(1)
    page?: number;

    @ApiPropertyOptional({ default: 10 })
    @IsOptional()
    @Type(() => Number)
    @IsInt()
    @Min(1)
    @Max(50)
    limit?: number;

    @ApiPropertyOptional()
    @IsOptional()
    @IsString()
    @Length(0, 100)
    search?: string;
}

export class FanpageNoteDto {
    @ApiProperty({ description: 'Nội dung ghi chú tiến trình' })
    @IsString()
    @IsNotEmpty({ message: 'Nội dung ghi chú là bắt buộc' })
    @Length(1, 5000, { message: 'Ghi chú tối đa 5000 ký tự' })
    note: string;

    @ApiPropertyOptional({ type: () => FanpageLeadDto, description: 'Tạo kèm khách (cần thêm quyền customers.create - BE kiểm)' })
    @IsOptional()
    @ValidateNested()
    @Type(() => FanpageLeadDto)
    lead?: FanpageLeadDto;
}
