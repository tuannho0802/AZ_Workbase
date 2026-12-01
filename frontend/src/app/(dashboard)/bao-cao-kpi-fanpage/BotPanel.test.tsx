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
    fanpageKpiApi: { getBotStatus: vi.fn(async () => status), getBotRunDetail: vi.fn(), requestBotScan: vi.fn(), cancelBotScan: vi.fn() },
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
    it('chỉ có quyền xem -> không có nút quét', async () => {
        renderPanel({ canManage: false, selectedDate: '2026-11-30', currentKpiDate: '2026-12-01' });
        await screen.findAllByRole('button', { name: /Chi tiết/ });
        expect(screen.queryByRole('button', { name: /Quét/ })).toBeNull();
    });
});
