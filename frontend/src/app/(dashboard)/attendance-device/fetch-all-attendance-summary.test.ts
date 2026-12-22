import { describe, it, expect, vi } from 'vitest';

vi.mock('@/lib/api/zk-device.api', () => ({
    zkDeviceApi: { getAttendanceSummary: vi.fn() },
}));
import {
    fetchAllAttendanceSummary,
    MONTHLY_SUMMARY_MAX_PAGES,
    MONTHLY_SUMMARY_PAGE_SIZE,
} from './fetch-all-attendance-summary';

type FetchPage = NonNullable<Parameters<typeof fetchAllAttendanceSummary>[1]>;
type PageResult = Awaited<ReturnType<FetchPage>>;

const row = (userId: number, date: string) => ({
    userId,
    userName: `NV ${userId}`,
    isMapped: true,
    deviceUserId: String(userId),
    deviceUserName: null,
    date,
    checkIn: `${date}T08:00:00`,
    checkOut: `${date}T17:30:00`,
    workHours: 9.5,
    isLate: false,
    isEarlyLeave: false,
    status: 'on_time',
    logCount: 2,
});

/** Giả lập BE: sắp ngày MỚI NHẤT trước rồi cắt theo page/limit (đúng như getAttendanceSummary). */
function fakeBackend(all: ReturnType<typeof row>[]) {
    const sorted = [...all].sort((a, b) => b.date.localeCompare(a.date) || a.userName.localeCompare(b.userName));
    return vi.fn(async (q: { page?: number; limit?: number }) => {
        const page = q.page ?? 1;
        const limit = q.limit ?? 31;
        return {
            data: sorted.slice((page - 1) * limit, page * limit),
            total: sorted.length,
            page,
            limit,
            totalPages: Math.ceil(sorted.length / limit),
        } as unknown as PageResult;
    });
}

describe('[C-ATT-FE-2] fetchAllAttendanceSummary - Bảng chấm công tháng không được mất các ngày đầu tháng', () => {
    it('nhiều hơn 1 trang -> tải đủ mọi trang, có cả ngày 01 của tháng', async () => {
        // 6 trang nhỏ giả lập công ty đông người: limit thật là 5000, ở đây ép trang = PAGE_SIZE dòng
        const all = Array.from({ length: MONTHLY_SUMMARY_PAGE_SIZE + 10 }, (_, i) =>
            row(i % 400, `2026-11-${String((Math.floor(i / 400) % 30) + 1).padStart(2, '0')}`),
        );
        const uniq = new Map(all.map((r) => [`${r.userId}_${r.date}`, r]));
        const fetchPage = fakeBackend([...uniq.values()]);

        const res = await fetchAllAttendanceSummary({ from: '2026-11-01', to: '2026-11-30' }, fetchPage);

        expect(fetchPage).toHaveBeenCalledTimes(Math.ceil(uniq.size / MONTHLY_SUMMARY_PAGE_SIZE));
        expect(fetchPage.mock.calls.every(([q]) => q.limit === MONTHLY_SUMMARY_PAGE_SIZE)).toBe(true);
        expect(res.data).toHaveLength(uniq.size);
        expect(res.data.some((r) => r.date === '2026-11-01')).toBe(true);
        expect(res.truncated).toBe(false);
    });

    it('1 trang là đủ -> chỉ 1 request', async () => {
        const fetchPage = fakeBackend([row(1, '2026-11-02'), row(2, '2026-11-03')]);
        const res = await fetchAllAttendanceSummary({ from: '2026-11-01', to: '2026-11-30', userId: 1 }, fetchPage);
        expect(fetchPage).toHaveBeenCalledTimes(1);
        expect(fetchPage.mock.calls[0][0]).toEqual({
            from: '2026-11-01',
            to: '2026-11-30',
            userId: 1,
            page: 1,
            limit: MONTHLY_SUMMARY_PAGE_SIZE,
        });
        expect(res.data).toHaveLength(2);
    });

    it('dòng trùng giữa 2 trang (log mới chen vào giữa 2 lần gọi) -> chỉ giữ 1', async () => {
        const r = row(1, '2026-11-02');
        const fetchPage = vi
            .fn()
            .mockResolvedValueOnce({
                data: [r],
                total: 2,
                page: 1,
                limit: 1,
                totalPages: 2,
            })
            .mockResolvedValueOnce({
                data: [r],
                total: 2,
                page: 2,
                limit: 1,
                totalPages: 2,
            });
        const res = await fetchAllAttendanceSummary({}, fetchPage);
        expect(res.data).toHaveLength(1);
    });

    it('vượt trần an toàn số trang -> dừng và báo truncated', async () => {
        const fetchPage = vi.fn(async (q: { page?: number }) => ({
            data: [row(q.page ?? 1, '2026-11-02')],
            total: 999,
            page: q.page ?? 1,
            limit: 1,
            totalPages: MONTHLY_SUMMARY_MAX_PAGES + 3,
        }));
        const res = await fetchAllAttendanceSummary({}, fetchPage as unknown as FetchPage);
        expect(fetchPage).toHaveBeenCalledTimes(MONTHLY_SUMMARY_MAX_PAGES);
        expect(res.truncated).toBe(true);
    });
});
