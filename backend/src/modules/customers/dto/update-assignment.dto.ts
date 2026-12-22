import { IsOptional, IsInt, IsString, MaxLength, Min } from 'class-validator';
import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';

export class UpdateAssignmentDto {
    @ApiPropertyOptional({
        example: 7,
        description: 'Đổi người nhận gán (Sales User ID mới) - để trống nếu chỉ đổi lý do',
    })
    @IsOptional()
    @IsInt()
    @Min(1)
    @Type(() => Number)
    assignedToId?: number;

    @ApiPropertyOptional({
        example: 'Đổi lý do gán',
        description: 'Sửa lý do gán - để trống nếu chỉ đổi người nhận',
    })
    @IsOptional()
    @IsString()
    // [B1] Cột reason là varchar(500) - dài hơn trước đây -> lỗi 500 từ MySQL.
    @MaxLength(500, { message: 'Lý do gán tối đa 500 ký tự' })
    reason?: string;
}