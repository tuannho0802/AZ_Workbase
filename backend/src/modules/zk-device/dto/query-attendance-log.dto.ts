import { Type } from 'class-transformer';
import { IsInt, IsOptional, IsIn, IsDateString, Min, Max, IsString } from 'class-validator';

export class QueryAttendanceLogDto {
    @IsOptional()
    @Type(() => Number)
    @IsInt()
    @Min(1)
    page?: number = 1;

    @IsOptional()
    @Type(() => Number)
    @IsInt()
    @Min(1)
    // Audit 14/12/2026 (PAGE-LIMIT-01): chặn trần - FE chỉ dùng trang nhỏ.
    @Max(1000)
    limit?: number = 20;

    // Bật PHÂN TRANG THEO TUẦN: khi truyền, `page` = trang tuần (mỗi trang gồm
    // ĐỦ log của N tuần Thứ 2-CN có dữ liệu, mới nhất trước) và `limit` bị bỏ
    // qua. Không truyền = phân trang theo bản ghi như cũ.
    @IsOptional()
    @Type(() => Number)
    @IsInt()
    @Min(1)
    @Max(12)
    weeksPerPage?: number;

    // CHỈ dùng kèm weeksPerPage: truyền khi thực sự MỞ 1 panel tuần cụ thể
    // (lazy-load), dạng "YYYY-MM-DD" của Thứ 2 đầu tuần.
    @IsOptional()
    weekStart?: string;

    // Trang BÊN TRONG weekStart.
    @IsOptional()
    @Type(() => Number)
    @IsInt()
    @Min(1)
    weekPage?: number;

    // Số bản ghi/trang BÊN TRONG weekStart.
    @IsOptional()
    @Type(() => Number)
    @IsInt()
    @Min(1)
    @Max(100)
    weekLimit?: number;

    // Lọc theo nhân viên đã map trong hệ thống (users.id) - KHÔNG phải deviceUserId.
    @IsOptional()
    @Type(() => Number)
    @IsInt()
    userId?: number;

    // Lọc theo mã user TRÊN MÁY (deviceUserId) - dùng khi admin chọn 1 user
    // CHƯA map trong dropdown "Lọc theo nhân viên" (mirror đúng cách `userId`
    // lọc user đã map). Không dùng chung field `userId` vì deviceUserId là
    // string tự do do máy chấm công cấp, không phải id trong bảng `users`.
    @IsOptional()
    deviceUserId?: string;

    // 'matched': chỉ log đã khớp được nhân viên hệ thống.
    // 'unmatched': chỉ log CHƯA khớp (deviceUserId lạ, chưa ai map) - dùng để
    // admin rà soát rồi vào màn Mapping gán tiếp.
    @IsOptional()
    @IsIn(['matched', 'unmatched'])
    matched?: 'matched' | 'unmatched';

    @IsOptional()
    @IsDateString()
    from?: string; // ISO date, lọc recordTime >= from (00:00:00)

    @IsOptional()
    @IsDateString()
    to?: string; // ISO date, lọc recordTime <= to (23:59:59)

  /** Khoá phiên bản cache do FE gắn (xem frontend/src/lib/api/ref-cache-version.ts) - BE không dùng giá trị, chỉ để qua ValidationPipe whitelist. */
  @IsOptional()
  @IsString()
  v?: string;
}
