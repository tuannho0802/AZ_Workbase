import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsInt, IsOptional, IsString, Length, Matches, ValidateNested } from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

/** 1 lượt quẹt thô do "Local Bridge" (chạy trong mạng LAN công ty) đọc từ máy chấm công. */
export class LocalLogItemDto {
  @ApiProperty({ example: '44', description: 'Mã user trên máy (PIN)' })
  @IsString()
  @Length(1, 50)
  deviceUserId: string;

  @ApiPropertyOptional({ example: 1234, description: 'Số thứ tự log trên máy (khoá chống trùng của nguồn kéo chủ động)' })
  @IsOptional()
  @IsInt()
  userSn?: number;

  @ApiProperty({ example: '2026-12-04T18:00:56', description: 'Giờ VN nguyên văn của máy, KHÔNG có hậu tố Z/offset' })
  @Matches(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/, { message: 'recordTime phải dạng YYYY-MM-DDTHH:mm:ss' })
  recordTime: string;
}

export class LocalUserItemDto {
  @ApiProperty()
  @IsString()
  @Length(1, 50)
  userId: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @Length(0, 100)
  name?: string;
}

export class IngestLocalLogsDto {
  // Giới hạn 1000/lần: body JSON mặc định của Express là 100kb (~80 byte/dòng). FE chia lô 500.
  @ApiProperty({ type: [LocalLogItemDto] })
  @IsArray()
  @ArrayMaxSize(1000)
  @ValidateNested({ each: true })
  @Type(() => LocalLogItemDto)
  logs: LocalLogItemDto[];

  @ApiPropertyOptional({ type: [LocalUserItemDto] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(1000)
  @ValidateNested({ each: true })
  @Type(() => LocalUserItemDto)
  users?: LocalUserItemDto[];
}
