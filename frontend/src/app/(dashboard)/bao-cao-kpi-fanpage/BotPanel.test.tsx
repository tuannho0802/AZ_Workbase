import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { App } from 'antd';
import BotPanel from './BotPanel';
import { botRunTypeLabel, dmy, vnClock } from './kpi-format';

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
        expect(await screen.findByText(/Ngày 01\/12 còn thiếu số liệu tương tác: 24 clip \+ 2 bài đăng ở 13 Page/)).toBeInTheDocument();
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
});
