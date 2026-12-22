import { zkDeviceApi } from '@/lib/api/zk-device.api';
import type {
    AttendanceSummaryQuery,
    AttendanceSummaryRow,
    PaginatedAttendanceSummary,
} from '@/lib/types/zk-device.types';

/** Bằng đúng trần `@Max(5000)` của `limit` ở QueryAttendanceSummaryDto (backend). */
export const MONTHLY_SUMMARY_PAGE_SIZE = 5000;
/** Chặn vòng lặp vô hạn nếu BE trả `totalPages` bất thường (5 x 5000 = 25.000 dòng/tháng là quá dư). */
export const MONTHLY_SUMMARY_MAX_PAGES = 5;

type FetchPage = (q: AttendanceSummaryQuery) => Promise<PaginatedAttendanceSummary>;

const rowKey = (r: AttendanceSummaryRow) =>
    `${r.isMapped && r.userId != null ? `u${r.userId}` : `d${r.deviceUserId}`}_${r.date}`;

/**
 * [AUDIT C-ATT-FE-2] Bảng chấm công THÁNG cần TOÀN BỘ dòng tổng hợp (nhân viên x ngày) của tháng. Trước đây chỉ gọi 1
 * trang `limit: 3000` - BE sắp xếp ngày MỚI NHẤT trước rồi cắt trang, nên công ty đông người (≈ 3000 / 22 ngày công
 * ≈ 136 người, tính cả mã máy chưa map) bị MẤT các ngày ĐẦU tháng mà không báo gì -> ô trống bị suy luận thành "KL"
 * (vắng không phép) trên bảng VÀ trong file Excel xuất ra. Giờ tải lần lượt mọi trang (mỗi trang tối đa theo trần BE)
 * rồi gộp (bỏ trùng theo nhân viên + ngày phòng khi có log mới chen vào giữa 2 lần gọi); `truncated` báo khi vẫn
 * vượt trần an toàn.
 */
export async function fetchAllAttendanceSummary(
    query: Omit<AttendanceSummaryQuery, 'page' | 'limit' | 'weeksPerPage'>,
    fetchPage: FetchPage = zkDeviceApi.getAttendanceSummary,
): Promise<PaginatedAttendanceSummary & { truncated: boolean }> {
    const first = await fetchPage({
        ...query,
        page: 1,
        limit: MONTHLY_SUMMARY_PAGE_SIZE,
    });
    const seen = new Set<string>();
    const data: AttendanceSummaryRow[] = [];
    const add = (rows: AttendanceSummaryRow[]) => {
        for (const r of rows) {
            const k = rowKey(r);
            if (seen.has(k)) continue;
            seen.add(k);
            data.push(r);
        }
    };
    add(first.data ?? []);
    const totalPages = Math.max(1, Number(first.totalPages) || 1);
    const lastPage = Math.min(totalPages, MONTHLY_SUMMARY_MAX_PAGES);
    for (let page = 2; page <= lastPage; page++) {
        const next = await fetchPage({
            ...query,
            page,
            limit: MONTHLY_SUMMARY_PAGE_SIZE,
        });
        add(next.data ?? []);
    }
    return {
        ...first,
        data,
        page: 1,
        limit: data.length,
        totalPages: 1,
        truncated: totalPages > MONTHLY_SUMMARY_MAX_PAGES,
    };
}
