import type { PeriodType } from '@/lib/api/periodic-tasks.api';

/**
 * Nhớ cách xem trang "Công việc định kỳ" của từng người (localStorage, theo user + theo trình duyệt): bộ lọc, khoảng thời
 * gian nhanh, kiểu xem và các công tắc hiển thị - lần sau vào trang không phải chọn lại.
 *
 * - Khoảng thời gian chỉ nhớ dạng "nút nhanh" (Tuần này, Tháng sau...) để luôn tính theo NGÀY HIỆN TẠI; khoảng tự chọn
 *   (ngày cố định) không nhớ -> về "Tuần này" (tránh mở ra thấy dữ liệu của tuần cũ).
 * - "Của tôi" nhớ dạng bật/tắt (không nhớ id) - đổi tài khoản trên cùng máy không mang theo.
 * - Không nhớ ô tìm kiếm, trang hiện tại, Thùng rác (tạm thời) - và không ghi khi đang mở Task từ thông báo / Lịch sử
 *   (`?focus=` tự xoá bộ lọc, không được ghi đè cài đặt của người dùng).
 * Dữ liệu hỏng / giá trị lạ -> bỏ qua trường đó (dùng mặc định).
 */
export const TASK_PAGE_QUICK_RANGES = ['nextWeek', 'nextMonth', 'today', 'thisWeek', 'lastWeek', 'thisMonth', 'lastMonth'] as const;
export type TaskPageQuickRange = (typeof TASK_PAGE_QUICK_RANGES)[number];
export const TASK_PAGE_VIEWS = ['table', 'agenda', 'kanban', 'calendar'] as const;
export type TaskPageView = (typeof TASK_PAGE_VIEWS)[number];
const PERIOD_TYPES: readonly PeriodType[] = ['daily', 'weekly', 'monthly', 'yearly'];
const PAGE_SIZES = [10, 20, 50, 100] as const;

export interface TaskPagePrefs {
  /** "Của tôi (chính + phụ)". */
  mine: boolean;
  periodType?: PeriodType;
  statusId?: number;
  primaryAssigneeId?: number;
  secondaryAssigneeId?: number;
  departmentId?: number;
  overdueOnly: boolean;
  /** null = khoảng tự chọn (không nhớ) -> Tuần này. */
  quickRange: TaskPageQuickRange | null;
  view: TaskPageView;
  iconActions: boolean;
  agendaDayColumn: boolean;
  limit: number;
}

/** Mặc định như trước đây: Tuần này, Của tôi, Xem theo Ngày, nút gọn bật. */
export const DEFAULT_TASK_PAGE_PREFS: TaskPagePrefs = {
  mine: true,
  overdueOnly: false,
  quickRange: 'thisWeek',
  view: 'agenda',
  iconActions: true,
  agendaDayColumn: false,
  limit: 20,
};

export const taskPagePrefsKey = (userId: number) => `pt-page-prefs:${userId}`;

const posInt = (v: unknown): number | undefined => (typeof v === 'number' && Number.isInteger(v) && v > 0 ? v : undefined);
const oneOf = <T>(list: readonly T[], v: unknown): T | undefined => (list.includes(v as T) ? (v as T) : undefined);

/** Đọc + kiểm từng trường; thiếu/sai -> mặc định. */
export function parseTaskPagePrefs(raw: unknown): TaskPagePrefs {
  const d = DEFAULT_TASK_PAGE_PREFS;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ...d };
  const r = raw as Record<string, unknown>;
  return {
    mine: typeof r.mine === 'boolean' ? r.mine : d.mine,
    periodType: oneOf(PERIOD_TYPES, r.periodType),
    statusId: posInt(r.statusId),
    primaryAssigneeId: posInt(r.primaryAssigneeId),
    secondaryAssigneeId: posInt(r.secondaryAssigneeId),
    departmentId: posInt(r.departmentId),
    overdueOnly: r.overdueOnly === true,
    quickRange: r.quickRange === null ? null : (oneOf(TASK_PAGE_QUICK_RANGES, r.quickRange) ?? d.quickRange),
    view: oneOf(TASK_PAGE_VIEWS, r.view) ?? d.view,
    iconActions: typeof r.iconActions === 'boolean' ? r.iconActions : d.iconActions,
    agendaDayColumn: r.agendaDayColumn === true,
    limit: oneOf(PAGE_SIZES, r.limit) ?? d.limit,
  };
}

export function readTaskPagePrefs(userId: number | null | undefined): TaskPagePrefs {
  if (!userId || typeof window === 'undefined') return { ...DEFAULT_TASK_PAGE_PREFS };
  try {
    const raw = window.localStorage.getItem(taskPagePrefsKey(userId));
    return parseTaskPagePrefs(raw ? JSON.parse(raw) : null);
  } catch {
    return { ...DEFAULT_TASK_PAGE_PREFS };
  }
}

export function writeTaskPagePrefs(userId: number | null | undefined, prefs: TaskPagePrefs) {
  if (!userId || typeof window === 'undefined') return;
  try {
    // Bỏ trường undefined cho gọn.
    window.localStorage.setItem(taskPagePrefsKey(userId), JSON.stringify(prefs));
  } catch {
    // Trình duyệt chặn storage / hết chỗ - chỉ giữ trong phiên.
  }
}
