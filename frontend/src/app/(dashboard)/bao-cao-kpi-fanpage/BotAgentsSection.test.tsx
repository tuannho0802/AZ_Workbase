import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { App } from 'antd';
import BotAgentsSection, { agentLabel } from './BotAgentsSection';
import type { BotAgent, BotFleet } from '@/lib/api/fanpage-kpi.api';

const agent = (over: Partial<BotAgent>): BotAgent => ({
    id: 'a4',
    name: 'A4',
    host: 'WIN165377',
    version: '1.1.9',
    online: true,
    status: 'idle',
    active: true,
    lastSeenAt: '2026-12-11T01:00:00.000Z',
    message: null,
    progress: null,
    tabs: 1,
    ignoreRam: false,
    legacy: false,
    pageCount: 19,
    manualCount: 0,
    ...over,
});
const fleet: BotFleet = {
    mode: 'auto',
    split: true,
    agents: [
        agent({}),
        agent({ id: 'a12', name: 'A12', host: 'WIN200', status: 'running', progress: { done: 5, total: 18 }, pageCount: 18, tabs: 3, ignoreRam: true }),
        agent({ id: 'old1', name: null, host: 'WIN-OLD', online: false, status: 'offline', active: false, pageCount: 0 }),
    ],
    assignments: { '1': 'a4', '2': 'a12' },
    manual: {},
};

vi.mock('@/lib/api/fanpage-kpi.api', () => ({
    fanpageKpiApi: {
        renameBotAgent: vi.fn(async (id: string, name: string | null) => ({ id, name })),
        forgetBotAgent: vi.fn(async () => undefined),
        rebalanceBotPages: vi.fn(async () => fleet),
        assignBotPages: vi.fn(async () => fleet),
        getBotAgents: vi.fn(async () => ({ ...fleet, pages: [{ id: 1, name: 'Giá Vàng' }, { id: 2, name: 'Ông Chủ Tiệm Vàng' }] })),
    },
}));

const renderSection = (f: BotFleet = fleet, canManage = true) =>
    render(
        <QueryClientProvider client={new QueryClient()}>
            <App>
                <BotAgentsSection fleet={f} pagesTotal={37} canManage={canManage} />
            </App>
        </QueryClientProvider>,
    );

describe('BotAgentsSection (v1.1.9 nhiều VPS)', () => {
    it('liệt kê từng máy: tên, trạng thái, số Page phụ trách, số tab', () => {
        renderSection();
        expect(screen.getByText('Máy quét (VPS) · 3 máy')).toBeInTheDocument();
        expect(screen.getByText(/2 máy đang quét được - web TỰ CHIA đều Page/)).toBeInTheDocument();
        expect(screen.getByText('19/37')).toBeInTheDocument();
        expect(screen.getByText('18/37')).toBeInTheDocument();
        expect(screen.getByText(/Đang quét 5\/18 Page/)).toBeInTheDocument();
        expect(screen.getByText(/3 tab \(bỏ giới hạn RAM\)/)).toBeInTheDocument();
        expect(screen.getByText('WIN-OLD')).toBeInTheDocument();
        expect(agentLabel({ id: 'x', name: null, host: null, legacy: true })).toBe('Bot cũ');
    });

    it('chỉ máy mất liên lạc mới có nút bỏ khỏi danh sách; người chỉ xem không thấy nút', () => {
        renderSection();
        expect(screen.getAllByRole('button', { name: /Bỏ máy/ })).toHaveLength(1);
        expect(screen.getByRole('button', { name: 'Bỏ máy WIN-OLD' })).toBeInTheDocument();
    });

    it('người chỉ xem: không có nút chia / gán', () => {
        renderSection(fleet, false);
        expect(screen.queryByRole('button', { name: /Chia đều lại/ })).toBeNull();
        expect(screen.queryByRole('button', { name: /Gán Page cho máy/ })).toBeNull();
    });

    it('"Chia đều lại" -> xác nhận -> gọi API chia đều', async () => {
        const { fanpageKpiApi } = await import('@/lib/api/fanpage-kpi.api');
        renderSection();
        fireEvent.click(screen.getByRole('button', { name: /Chia đều lại/ }));
        fireEvent.click(await screen.findByRole('button', { name: 'Chia đều' }));
        await waitFor(() => expect(fanpageKpiApi.rebalanceBotPages).toHaveBeenCalledWith('even'));
    });

    it('1 máy: không chia, nút Chia đều lại bị khoá', () => {
        renderSection({ mode: 'auto', split: false, agents: [agent({ pageCount: 37 })], assignments: {}, manual: {} });
        expect(screen.getByText(/1 máy đang chạy - máy này quét tất cả 37 Page/)).toBeInTheDocument();
        expect(screen.getByRole('button', { name: /Chia đều lại/ })).toBeDisabled();
    });

    it('gán tay: hộp gán Page lưu đúng Page đã đổi', async () => {
        const { fanpageKpiApi } = await import('@/lib/api/fanpage-kpi.api');
        renderSection();
        fireEvent.click(screen.getByRole('button', { name: /Gán Page cho máy/ }));
        const dialog = await screen.findByRole('dialog');
        await within(dialog).findByText('Giá Vàng');
        const select = within(dialog).getByLabelText('Gán Giá Vàng cho máy');
        fireEvent.mouseDown(select);
        fireEvent.click(await screen.findByTitle('A12'));
        fireEvent.click(within(dialog).getByRole('button', { name: /Lưu \(1 thay đổi\)/ }));
        await waitFor(() => expect(fanpageKpiApi.assignBotPages).toHaveBeenCalledWith([{ fanpageId: 1, agentId: 'a12' }]));
    });

    it('v1.2.1: máy có phiên Facebook hỏng -> báo rõ Page đã dồn sang máy khác', () => {
        renderSection({ ...fleet, agents: [agent({}), agent({ id: 'a12', name: 'A12', fbStatus: 'checkpoint', active: false, pageCount: 0 })] });
        expect(screen.getByText('Phiên Facebook bị bắt xác minh - Page đã dồn sang máy khác')).toBeInTheDocument();
    });
});
