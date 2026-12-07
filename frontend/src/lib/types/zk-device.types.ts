export interface DeviceStatus {
  connected: boolean;
  ip: string;
  port: number;
  [key: string]: any; // node-zklib info trả thêm field tuỳ firmware (vd userCounts, logCounts...)
}

export interface DeviceUser {
  uid: number; // số thứ tự nội bộ trong máy - KHÔNG dùng để map
  userId: string; // mã user trên máy - dùng để map với nhân viên
  name: string;
  role: number;
  cardno: number;
  mappedUserId: number | null;
  mappedUserName: string | null;
}

/** Kết quả "Đồng bộ Local" (ingest log do Local Bridge đọc từ máy). */
export interface LocalSyncSummary {
  received: number;
  accepted: number;
  insertedNew: number;
  alreadyExisted: number;
  matchedToUser: number;
  invalidCount: number;
  unmatchedDeviceUserIds: string[];
}

export interface SyncSummary {
  startedAt: string;
  finishedAt: string;
  totalFetchedFromDevice: number;
  // Khoảng ngày đã lọc để ghi vào DB (null = không giới hạn). CHỈ ảnh hưởng
  // bước match/insert, KHÔNG giảm được thời gian tải từ máy (xem backend).
  fromDate: string | null;
  toDate: string | null;
  recordsInRange: number;
  // Số log THẬT SỰ máy báo có (qua getInfo().logCounts) - null nếu không lấy được.
  expectedLogCount: number | null;
  // true nếu sau khi đã thử lại vẫn có thể thiếu data - cần hiển thị cảnh báo rõ cho admin.
  partialFetch: boolean;
  fetchAttempts: number;
  fetchWarning: string | null;
  insertedNew: number;
  matchedToUser: number;
  unmatchedDeviceUserIds: string[];
  invalidTimeCount: number;
}

export interface AttendanceLog {
  id: number;
  deviceSerialNumber: string;
  deviceUserId: string;
  userSn: number | null;
  recordTime: string;
  statusCode: string | null;
  verifyMode: string | null;
  matchedUserId: number | null;
  matchedUser: {
    id: number;
    name: string;
    role?: string;
    department?: { name: string } | null;
    position?: { name: string } | null;
  } | null;
  deviceUserName: string | null; // tên trên máy (từ cache) - có cho MỌI log, kể cả đã khớp nhân viên
  source: 'device_pull' | 'device_push';
  syncedAt: string;
}

export interface AttendanceLogQuery {
  page?: number;
  limit?: number;
  userId?: number;
  // Lọc theo mã user TRÊN MÁY - dùng khi chọn 1 user CHƯA map trong dropdown
  // "Lọc theo nhân viên" (mirror `userId`, xem query-attendance-log.dto.ts BE).
  deviceUserId?: string;
  matched?: 'matched' | 'unmatched';
  from?: string;
  to?: string;
  /** Bật PHÂN TRANG THEO TUẦN (xem `week-window.util.ts` BE) - `page` trở
   * thành trang TUẦN, `limit` bị BE bỏ qua. Dùng cho `WeeklyCollapseSection`
   * ở tab "Logs chấm công" - KHÔNG dùng ở `AttendanceMonthlyTab`. */
  weeksPerPage?: number;
  /** PHA 2 (week-mode): chỉ lấy bản ghi của đúng 1 tuần ('YYYY-MM-DD' của Thứ 2). */
  weekStart?: string;
  weekPage?: number;
  weekLimit?: number;
}

export interface PaginatedAttendanceLogs {
  data: AttendanceLog[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  /** Chỉ có khi request kèm `weeksPerPage` (week-mode). */
  totalWeeks?: number;
  weeksPerPage?: number;
  /** PHA 1 (week-mode): tóm tắt các tuần của trang (không kèm bản ghi). */
  weeks?: { weekStart: string; count: number }[];
  /** PHA 2: tổng bản ghi của tuần đang fetch (`weekStart`). */
  weekTotal?: number;
  /** true nếu BE đã cắt bớt bản ghi của trang vì vượt `WEEK_MODE_MAX_ROWS`. */
  truncated?: boolean;
}

export type AttendanceStatus =
  | 'on_time'
  | 'late'
  | 'early_leave'
  | 'late_and_early'
  | 'missing_checkout'
  | 'in_progress';

export interface AttendanceSummaryRow {
  userId: number | null; // null nếu là user CHƯA map với nhân viên hệ thống
  userName: string; // tên nhân viên nếu đã map, hoặc tên/UID trên máy nếu chưa map
  isMapped: boolean;
  deviceUserId: string; // mã user trên máy - luôn có, kể cả khi đã map
  // Tên đăng ký TRÊN MÁY (từ cache) - có giá trị cho CẢ user đã map lẫn chưa
  // map (khác `userName`: với user đã map, `userName` là tên hệ thống, còn
  // field này luôn là tên trên máy - dùng làm phụ đề "(tên trên máy)" ở UI).
  // null nếu cache chưa có tên (vd user đã bị xoá khỏi máy từ trước).
  deviceUserName: string | null;
  date: string; // YYYY-MM-DD (giờ VN)
  checkIn: string;
  checkOut: string | null;
  workHours: number | null;
  isLate: boolean;
  isEarlyLeave: boolean;
  status: AttendanceStatus;
  logCount: number;
}

export interface AttendanceSummaryQuery {
  page?: number;
  limit?: number;
  userId?: number;
  from?: string;
  to?: string;
  /** Bật PHÂN TRANG THEO TUẦN (xem `week-window.util.ts` BE) - `page` trở
   * thành trang TUẦN, `limit` bị BE bỏ qua. Dùng cho `WeeklyCollapseSection`
   * ở tab "Bảng chấm công" - KHÔNG dùng ở `AttendanceMonthlyTab`. */
  weeksPerPage?: number;
}

export interface PaginatedAttendanceSummary {
  data: AttendanceSummaryRow[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  /** Chỉ có khi request kèm `weeksPerPage` (week-mode). */
  totalWeeks?: number;
  weeksPerPage?: number;
  /** true nếu BE đã cắt bớt bản ghi của trang vì vượt `WEEK_MODE_MAX_ROWS`. */
  truncated?: boolean;
}