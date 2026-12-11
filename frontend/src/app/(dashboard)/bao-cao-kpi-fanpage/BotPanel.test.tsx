import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { App } from 'antd';
import BotPanel from './BotPanel';
import { botRunTypeLabel, dmy, reportStatusText, vnClock } from './kpi-format';

const status = {
    online: true,
    status: 'idle' as const,
    heartbeat: { at: '2026-12-01T02:35:00.000Z', status: 'idle' as const, host: 'Admin-PC', version: '1.0.0' },
    request: null,
    runs: [
        { id: 'r1', source: 'web' as const, mode: 'date' as const, date: '2026-11-30', startedAt: '2026-12-01T02:32:00.000Z', finishedAt: '2026-12-01T02:33:00.000Z', status: 'success' as const, dates: ['2026-11-30'], pagesOk: 1, pagesFailed: [], message: 'Đã gửi 2026-11-30: 1/1 Page OK' },
        { id: 'r2', source: 'schedule' as const, mode: 'catchup' as const, startedAt: '2026-12-01T02:32:00.000Z', finishedAt: '2026-12-01T02:33:00.000Z', status: 'success' as const, dates: ['2026-11-29', '2026-11-30'] },
    ],
    serverTime: '2026-12-01T02:36:00.000Z',
};
vi.mock('@/lib/api/fanpage-kpi.api', () => ({
    fanpageKpiApi: {
        getBotStatus: vi.fn(async () => status),
        // Lịch sử chạy: phân trang phía server (20 lượt/trang).
        getBotRuns: vi.fn(async ({ page = 1 }: { page?: number }) => ({
            items: page === 1 ? status.runs.map((r) => ({ ...r, hasDetails: true })) : [],
            total: 25,
            page,
            limit: 20,
            settings: { cleanupEnabled: false, keepDays: 30 },
        })),
        deleteBotRun: vi.fn(async () => ({ deleted: 1 })),
        getBotRunDetail: vi.fn(),
        requestBotScan: vi.fn(),
        cancelBotScan: vi.fn(),
        getBackups: vi.fn(async () => ({
            date: '2026-12-01',
            retentionDays: 7,
            backups: [
                {
                    id: 5,
                    fanpageId: 7,
                    pageName: 'Vàng Mỗi Ngày',
                    reason: 'replace',
                    runId: 'r1',
                    createdAt: '2026-12-07T04:46:00.000Z',
                    backup: { clipCount: 4, totalViews: 76900, totalLikes: 1010, totalComments: 45, totalShares: 10, followers: 8100 },
                    current: { clipCount: 0, totalViews: 0, totalLikes: 0, totalComments: 0, totalShares: 0, followers: 8100 },
                },
            ],
        })),
        getPagesMissing: vi.fn(async () => ({ reference: '2026-12-06', total: 27, missing: [] })),
        getPageLinks: vi.fn(async () => ({ pages: [{ id: 1, name: 'A', url: 'https://www.facebook.com/a-page' }] })),
        restoreBackup: vi.fn(async () => ({ restored: true, fanpageId: 7, date: '2026-12-01', clipCount: 4, totalViews: 76900 })),
    },
}));

const renderPanel = (props: Parameters<typeof BotPanel>[0]) =>
    render(
        <QueryClientProvider client={new QueryClient()}>
            <App>
                <BotPanel {...props} />
            </App>
        </QueryClientProvider>,
    );

describe('kpi-format', () => {
    it('nhãn lượt quét hiện NGÀY THẬT, không chỉ tên chế độ', () => {
        expect(botRunTypeLabel({ mode: 'catchup', dates: ['2026-11-29', '2026-11-30'] })).toBe('Quét bù ngày đã chốt: 29/11, 30/11');
        expect(botRunTypeLabel({ mode: 'catchup', dates: [] })).toBe('Quét bù ngày đã chốt (không còn ngày thiếu)');
        expect(botRunTypeLabel({ mode: 'date', date: '2026-11-30' })).toBe('Quét lại ngày 30/11');
        expect(botRunTypeLabel({ mode: 'today', dates: ['2026-12-01'] })).toBe('Tạm tính ngày 01/12 (tới lúc quét)');
        expect(botRunTypeLabel({ mode: 'backfill', date: '2026-12-01' })).toBe('Quét bù số liệu reel ngày 01/12');
        expect(botRunTypeLabel({ mode: 'range', date: '2026-12-01', dates: ['2026-12-01', '2026-12-02'] })).toBe('Quét lại 2 ngày: 01/12, 02/12');
        expect(botRunTypeLabel({ mode: 'newpages', dates: ['2026-12-05', '2026-12-06'] })).toBe('Kéo số liệu Page mới: 05/12, 06/12');
        expect(reportStatusText(null)).toBe('—');
        expect(reportStatusText({ isFinal: false, summary: { pages: 10, scannedPages: 0 } })).toBe('Chưa tính');
        expect(reportStatusText({ isFinal: false, summary: { pages: 10, scannedPages: 10 } })).toBe('Tạm tính');
        expect(reportStatusText({ isFinal: true, summary: { pages: 11, scannedPages: 10 } })).toBe('Đã chốt (10/11 Page)');
        expect(dmy('2026-12-01', true)).toBe('01/12/2026');
        expect(vnClock('2026-12-01T02:32:05.000Z', true)).toBe('09:32 01/12');
    });
});

describe('BotPanel', () => {
    it('đang xem ngày đã chốt -> nút "Quét lại ngày 30/11"; lịch sử có nút Chi tiết', async () => {
        renderPanel({ canManage: true, selectedDate: '2026-11-30', currentKpiDate: '2026-12-01' });
        expect(await screen.findByRole('button', { name: /Quét lại ngày 30\/11/ })).toBeInTheDocument();
        expect(screen.getByText(/09:00 30\/11 → 09:00 01\/12/)).toBeInTheDocument();
        expect(await screen.findByText('Quét bù ngày đã chốt: 29/11, 30/11')).toBeInTheDocument();
        expect(screen.getAllByRole('button').filter((b) => b.textContent?.trim() === 'Chi tiết')).toHaveLength(2);
    });
    it('đang xem ngày KPI hiện tại -> nút quét tạm tính', async () => {
        renderPanel({ canManage: true, selectedDate: '2026-12-01', currentKpiDate: '2026-12-01' });
        expect(await screen.findByRole('button', { name: /Quét tạm tính ngày 01\/12/ })).toBeInTheDocument();
    });
    it('bot tắt bằng nút nguồn -> "Bot: Đã tắt" + hướng dẫn bật lại', async () => {
        const { fanpageKpiApi } = await import('@/lib/api/fanpage-kpi.api');
        vi.mocked(fanpageKpiApi.getBotStatus).mockResolvedValueOnce({ ...status, online: false, status: 'stopped', heartbeat: { ...status.heartbeat, status: 'stopped' } } as never);
        renderPanel({ canManage: false, selectedDate: '2026-11-30', currentKpiDate: '2026-12-01' });
        expect(await screen.findByText('Bot: Đã tắt')).toBeInTheDocument();
        expect(screen.getByText(/TẮT bằng nút nguồn/)).toBeInTheDocument();
    });
    it('lịch sử chạy phân trang 20 lượt/trang, ghi rõ đang giữ bao nhiêu ngày + cron tắt; quyền manage có nút xoá + Cài đặt log', async () => {
        const { fanpageKpiApi } = await import('@/lib/api/fanpage-kpi.api');
        renderPanel({ canManage: true, selectedDate: '2026-11-30', currentKpiDate: '2026-12-01' });
        expect(await screen.findByText(/Lịch sử chạy \(25 lượt · giữ 30 ngày, cron dọn log đang tắt\)/)).toBeInTheDocument();
        expect(fanpageKpiApi.getBotRuns).toHaveBeenCalledWith({ page: 1, limit: 20 });
        expect(screen.getByText('1-20 / 25 lượt')).toBeInTheDocument();
        expect(screen.getAllByRole('button', { name: 'Xoá log' })).toHaveLength(2);
        // (header Collapse cũng là role button và chứa nút này -> lọc đúng nút theo chữ)
        expect(screen.getAllByRole('button').filter((b) => b.textContent?.trim() === 'Cài đặt log')).toHaveLength(1);
    });
    it('ngày đang xem thiếu số tương tác -> cảnh báo + nút "Quét bù số liệu" gửi mode backfill', async () => {
        renderPanel({ canManage: true, selectedDate: '2026-12-01', currentKpiDate: '2026-12-02', missing: { clips: 24, posts: 2, pages: 13 } });
        expect(await screen.findByText(/Ngày 01\/12: 26 mục ở 13 Page thiếu số cảm xúc/)).toBeInTheDocument();
        expect(screen.getByRole('button', { name: /Quét bù 26 mục/ })).toBeInTheDocument();
        expect(screen.getByRole('button', { name: /Quét bù số liệu ngày 01\/12 \(26 thiếu\)/ })).toBeInTheDocument();
    });
    it('chỉ có quyền xem -> không có nút quét', async () => {
        renderPanel({ canManage: false, selectedDate: '2026-11-30', currentKpiDate: '2026-12-01' });
        await screen.findAllByRole('button', { name: /Chi tiết/ });
        expect(screen.queryByRole('button', { name: /Quét/ })).toBeNull();
        expect(screen.queryByRole('button', { name: 'Xoá log' })).toBeNull();
        expect(screen.queryByRole('button', { name: /Cài đặt log/ })).toBeNull();
    });

    it('tài khoản Facebook của bot bị bắt xác minh -> badge + cảnh báo đỏ, hướng dẫn mở Trình duyệt Facebook của bot', async () => {
        const { fanpageKpiApi } = await import('@/lib/api/fanpage-kpi.api');
        vi.mocked(fanpageKpiApi.getBotStatus).mockResolvedValueOnce({
            ...status,
            heartbeat: { ...status.heartbeat, facebook: { status: 'checkpoint', checkedAt: '2026-12-07T04:50:00.000Z', detail: 'Facebook đang bắt xác minh tài khoản (checkpoint)', backups: 1, healthyBackups: 0 } },
        } as never);
        renderPanel({ canManage: true, selectedDate: '2026-11-30', currentKpiDate: '2026-12-01' });
        expect(await screen.findByText(/Facebook: bị Facebook bắt xác minh/)).toBeInTheDocument();
        expect(screen.getByText(/Tài khoản Facebook của bot bị Facebook bắt xác minh .* bot DỪNG QUÉT/)).toBeInTheDocument();
        expect(screen.getByText('Mở Chromium - phiên đang dùng')).toBeInTheDocument();
        expect(screen.getByText('Đăng nhập lại từ đầu')).toBeInTheDocument();
        expect(screen.getByText(/1 phiên dự phòng \(0 còn tốt\)/)).toBeInTheDocument();
    });

    it('Bản sao lưu: liệt kê bản trước khi bot ghi đè + nút Khôi phục', async () => {
        const { fireEvent } = await import('@testing-library/react');
        const { fanpageKpiApi } = await import('@/lib/api/fanpage-kpi.api');
        renderPanel({ canManage: true, selectedDate: '2026-12-01', currentKpiDate: '2026-12-07' });
        fireEvent.click(await screen.findByRole('button', { name: /Bản sao lưu/ }));
        expect(await screen.findByText('Vàng Mỗi Ngày')).toBeInTheDocument();
        expect(screen.getByText('Trước khi bot quét lại')).toBeInTheDocument();
        expect(fanpageKpiApi.getBackups).toHaveBeenCalledWith('2026-12-01');
        fireEvent.click(screen.getByRole('button', { name: 'Khôi phục' }));
        const ok = await screen.findAllByRole('button', { name: 'Khôi phục' });
        fireEvent.click(ok[ok.length - 1]);
        await vi.waitFor(() => expect(fanpageKpiApi.restoreBackup).toHaveBeenCalledWith(5));
    });

    it('đồng bộ Page: hiện "Page: bot X/Y" (bot v1.0.5 gửi số Page đang biết)', async () => {
        const { fanpageKpiApi } = await import('@/lib/api/fanpage-kpi.api');
        vi.mocked(fanpageKpiApi.getBotStatus).mockResolvedValueOnce({
            ...status,
            pagesTotal: 27,
            heartbeat: { ...status.heartbeat, pageCount: 26, schedule: { enabled: true, morning: '09:00', evening: '18:00' } },
        } as never);
        renderPanel({ canManage: true, selectedDate: '2026-11-30', currentKpiDate: '2026-12-01' });
        expect(await screen.findByText('Page: bot 26/27')).toBeInTheDocument();
        expect(screen.getByText('Lịch: sáng 09:00 · tối 18:00')).toBeInTheDocument();
    });

    it('giờ quét sáng < 9:00 (vd 06:00) không còn cảnh báo; đang quét -> hiện tiến độ X/Y Page (bot v1.0.7)', async () => {
        const { fanpageKpiApi } = await import('@/lib/api/fanpage-kpi.api');
        vi.mocked(fanpageKpiApi.getBotStatus).mockResolvedValueOnce({
            ...status,
            online: true,
            status: 'running',
            heartbeat: {
                ...status.heartbeat,
                status: 'running',
                message: 'Đang quét Page A',
                progress: { done: 12, total: 42 },
                schedule: { enabled: true, morning: '06:00', evening: '18:00' },
            },
        } as never);
        renderPanel({ canManage: true, selectedDate: '2026-11-30', currentKpiDate: '2026-12-01' });
        expect(await screen.findByText('Đang quét Page A (12/42 Page)')).toBeInTheDocument();
        // v1.1.9: giờ sáng trước 9:00 (vd 06:00) là lựa chọn hợp lệ -> không còn cảnh báo.
        expect(screen.queryByText(/sớm hơn 9:00/)).not.toBeInTheDocument();
    });

    it('đang quét có tiến độ -> thanh tiến độ X/Y Page + ước lượng thời gian còn lại', async () => {
        const { fanpageKpiApi } = await import('@/lib/api/fanpage-kpi.api');
        vi.mocked(fanpageKpiApi.getBotStatus).mockResolvedValueOnce({
            ...status,
            status: 'running',
            serverTime: '2026-12-01T02:40:00.000Z',
            heartbeat: { ...status.heartbeat, status: 'running', message: 'Đang quét "C" (11/41)', progress: { done: 11, total: 41 } },
            runs: [{ id: 'run', source: 'schedule', mode: 'today', startedAt: '2026-12-01T02:30:00.000Z', status: 'running' }, ...status.runs],
        } as never);
        renderPanel({ canManage: true, selectedDate: '2026-11-30', currentKpiDate: '2026-12-01' });
        expect(await screen.findByText('11/41 Page')).toBeInTheDocument();
        // 10 Page xong trong 10 phút -> còn 31 Page ~ 31 phút
        expect(screen.getByText(/còn khoảng 31 phút/)).toBeInTheDocument();
    });

    it('chỉ cảnh báo Page thiếu THẬT / kẹt; Page mới, reel đầu tiên mới hơn lịch sử, chưa có reel KHÔNG cảnh báo (xem trong modal)', async () => {
        const { fireEvent } = await import('@testing-library/react');
        const { fanpageKpiApi } = await import('@/lib/api/fanpage-kpi.api');
        vi.mocked(fanpageKpiApi.getPagesMissing).mockResolvedValueOnce({
            reference: '2026-12-07',
            anchor: '2026-11-30',
            total: 37,
            missing: [
                { id: 1, name: 'A', lastDate: null, haveDays: 3, missingDays: 2, category: 'gap', status: 'stuck', reason: 'Không thấy video nào', missingDates: ['2026-12-05', '2026-12-06'] },
                { id: 2, name: 'B', lastDate: null, haveDays: 6, missingDays: 1, category: 'gap', status: 'filling', missingDates: ['2026-12-03'] },
                { id: 3, name: 'Mới 3 ngày', lastDate: null, haveDays: 3, missingDays: 4, category: 'new_page', status: 'filling', estimatedStart: '2026-12-04', missingDates: ['2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03'] },
            ],
            noReels: [{ id: 9, name: 'Bảng Tin', since: '2026-12-05T02:00:00.000Z', checkedAt: '2026-12-08T11:00:00.000Z' }],
        } as never);
        renderPanel({ canManage: true, selectedDate: '2026-11-30', currentKpiDate: '2026-12-01' });
        expect(await screen.findByText(/1 Page thiếu ngày đã chốt, 1 Page kẹt/)).toBeInTheDocument();
        // Tên Page bấm mở đúng Page trên Facebook (tab mới).
        expect(await screen.findByRole('link', { name: 'A' })).toHaveAttribute('href', 'https://www.facebook.com/a-page');
        expect(screen.getByText('B (thiếu 1 ngày)')).toBeInTheDocument();
        expect(screen.queryByText(/Mới 3 ngày/)).toBeNull();
        expect(screen.queryByText(/Bảng Tin/)).toBeNull();
        fireEvent.click(screen.getByRole('button', { name: 'Xem chi tiết' }));
        expect(await screen.findByText('Kiểm tra Page thiếu số liệu')).toBeInTheDocument();
        expect(screen.getByText('Mới 3 ngày')).toBeInTheDocument();
        expect(screen.getByText(/Reel đầu tiên trong Workbase ngày 04\/12/)).toBeInTheDocument();
        expect(screen.getByText('Bảng Tin')).toBeInTheDocument();
        expect(screen.getByText('30/11 → 03/12 (4 ngày)')).toBeInTheDocument();
    });

    it('bot đang quét -> ẩn cảnh báo Page thiếu, chỉ còn link mở modal kiểm tra', async () => {
        const { fanpageKpiApi } = await import('@/lib/api/fanpage-kpi.api');
        vi.mocked(fanpageKpiApi.getBotStatus).mockResolvedValueOnce({ ...status, status: 'running', heartbeat: { ...status.heartbeat, status: 'running' } } as never);
        vi.mocked(fanpageKpiApi.getPagesMissing).mockResolvedValueOnce({
            reference: '2026-12-07',
            anchor: '2026-11-30',
            total: 37,
            missing: [{ id: 2, name: 'B', lastDate: null, haveDays: 6, missingDays: 1, category: 'gap', status: 'filling' }],
        } as never);
        renderPanel({ canManage: true, selectedDate: '2026-11-30', currentKpiDate: '2026-12-01' });
        expect(await screen.findByText(/ẩn cảnh báo trong lúc bot đang quét/)).toBeInTheDocument();
        expect(screen.queryByText(/thiếu 1 ngày/)).toBeNull();
    });

    it('backend cũ (chưa phân loại) -> coi như thiếu thật + nút "Kéo số liệu Page mới" (yêu cầu newpages)', async () => {
        const { fireEvent } = await import('@testing-library/react');
        const { fanpageKpiApi } = await import('@/lib/api/fanpage-kpi.api');
        vi.mocked(fanpageKpiApi.getPagesMissing).mockResolvedValueOnce({
            reference: '2026-12-06',
            anchor: '2026-11-20',
            days: 17,
            total: 27,
            missing: [{ id: 31, name: 'Royal Luxury', lastDate: null, haveDays: 15, missingDays: 2, firstMissing: '2026-12-05' }],
        });
        vi.mocked(fanpageKpiApi.requestBotScan).mockResolvedValue({ request: { id: 'x', mode: 'newpages', requestedAt: '', requestedBy: null } } as never);
        renderPanel({ canManage: true, selectedDate: '2026-12-06', currentKpiDate: '2026-12-07' });
        expect(await screen.findByText(/thiếu 2 ngày/)).toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: /Kéo số liệu Page mới/ }));
        const ok = await screen.findAllByRole('button', { name: 'Kéo số liệu' });
        fireEvent.click(ok[ok.length - 1]);
        await vi.waitFor(() => expect(fanpageKpiApi.requestBotScan).toHaveBeenCalledWith({ mode: 'newpages' }));
    });

    it('v1.1.9 nhiều VPS: hiện khung Máy quét, huy hiệu chia Page, yêu cầu gửi nhiều máy', async () => {
        const { fanpageKpiApi } = await import('@/lib/api/fanpage-kpi.api');
        const ag = (id: string, name: string, pageCount: number) => ({
            id, name, host: `WIN-${id}`, version: '1.1.9', online: true, status: 'idle' as const, active: true, lastSeenAt: '2026-12-01T02:35:00.000Z',
            message: null, progress: null, tabs: 1, ignoreRam: false, legacy: false, pageCount, manualCount: 0,
        });
        const assignments = Object.fromEntries(Array.from({ length: 37 }, (_, i) => [String(i + 1), i % 2 ? 'a12' : 'a4']));
        const req = { id: 'q1', mode: 'today' as const, requestedAt: '2026-12-01T02:35:00.000Z', requestedBy: null };
        vi.mocked(fanpageKpiApi.getBotStatus).mockResolvedValueOnce({
            ...status,
            pagesTotal: 37,
            request: req,
            requests: [{ ...req, agentId: 'a4' }, { ...req, id: 'q2', agentId: 'a12' }],
            fleet: { mode: 'auto', split: true, agents: [ag('a4', 'A4', 19), ag('a12', 'A12', 18)], assignments, manual: {} },
        } as never);
        renderPanel({ canManage: true, selectedDate: '2026-11-30', currentKpiDate: '2026-12-01' });
        expect(await screen.findByText('Máy quét (VPS) · 2 máy')).toBeInTheDocument();
        expect(screen.getByText('Page: chia 2 máy · 37/37')).toBeInTheDocument();
        expect(screen.getByText(/gửi 2 máy, mỗi máy quét phần Page của mình/)).toBeInTheDocument();
    });
});
