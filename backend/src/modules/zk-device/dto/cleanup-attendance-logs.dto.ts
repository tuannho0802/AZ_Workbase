import { Matches } from 'class-validator';

/**
 * BẮT BUỘC phải truyền `olderThan` tường minh (không có giá trị mặc định) -
 * cố tình KHÔNG cho phép gọi API này mà không chỉ rõ mốc ngày, để tránh 1 lần
 * gọi nhầm (quên query param) xoá sạch toàn bộ bảng `attendance_logs`.
 */
export class CleanupAttendanceLogsDto {
  // [AUDIT C-ATT-4] OLD: @IsDateString() - nhận cả "2026-12-22T10:00:00Z" rồi service ghép thêm " 00:00:00" -> mốc xoá
  // sai. Chỉ nhận đúng ngày lịch YYYY-MM-DD (service kiểm thêm ngày có thật & không ở tương lai).
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'olderThan phải đúng định dạng YYYY-MM-DD' })
  olderThan: string; // 'YYYY-MM-DD' - xoá mọi log có record_time < olderThan 00:00:00
}