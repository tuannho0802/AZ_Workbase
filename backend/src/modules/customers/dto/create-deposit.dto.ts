import {
  IsNumber,
  IsDateString,
  IsString,
  IsOptional,
  Min,
  Max,
  MaxLength,
} from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';

export class CreateDepositDto {
  @ApiProperty({ example: 1000.50, description: 'Số tiền nạp (USD)' })
  // [B1] Đồng bộ với CreateWithdrawalDto: cột decimal(15,2) -> chặn số lẻ > 2 chữ số (trước đây bị làm tròn ngầm)
  // và số quá lớn (trước đây tràn cột -> lỗi 500 từ MySQL thay vì 400 rõ ràng).
  @IsNumber(
    { maxDecimalPlaces: 2 },
    { message: 'Số tiền phải là số (tối đa 2 chữ số thập phân)' },
  )
  @Min(0.01, { message: 'Số tiền phải lớn hơn 0' })
  @Max(999999999.99, { message: 'Số tiền vượt quá giới hạn cho phép' })
  amount: number;

  @ApiProperty({ example: '2026-03-31', description: 'Ngày nạp tiền' })
  @IsDateString({}, { message: 'Ngày không hợp lệ' })
  depositDate: string;

  @ApiProperty({ example: 'XM Global', required: false })
  @IsOptional()
  @IsString()
  // [B1] Cột `broker` là varchar(100): chuỗi dài hơn trước đây làm MySQL (strict mode) ném lỗi -> 500.
  @MaxLength(100, { message: 'Sàn tối đa 100 ký tự' })
  broker?: string;

  @ApiProperty({ example: 'Ghi chú về giao dịch', required: false })
  @IsOptional()
  @IsString()
  @MaxLength(1000, { message: 'Ghi chú nạp tối đa 1000 ký tự' })
  note?: string;
}
