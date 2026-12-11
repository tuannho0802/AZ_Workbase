import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { App } from 'antd';
import RescanDayModal from './RescanDayModal';

const preview = vi.fn();
vi.mock('@/lib/api/fanpage-kpi.api', () => ({ fanpageKpiApi: { getBotScanPreview: (d: string) => preview(d) } }));

const renderModal = (onConfirm = vi.fn()) => {
    render(
        <QueryClientProvider client={new QueryClient()}>
            <App>
                <RescanDayModal date="2026-12-10" open onCancel={() => {}} onConfirm={onConfirm} />
            </App>
        </QueryClientProvider>,
    );
    return onConfirm;
};
const base = { date: '2026-12-10', isCurrent: false, total: 37, missingPages: [], notFinalPages: [], lastScannedAt: '2026-12-11T05:17:00.000Z' };

describe('RescanDayModal (v1.2.1)', () => {
    it('ngày đã có số liệu, còn Page thiếu -> mặc định "Chỉ quét Page còn thiếu", chọn được Bổ sung / Ghi đè', async () => {
        preview.mockResolvedValueOnce({ ...base, final: 33, provisional: 0, missing: 4, notFinal: 4, notFinalPages: ['Giá Vàng', 'Em Hằng'] });
        const onConfirm = renderModal();
        expect(await screen.findByText(/ĐÃ CÓ số liệu: 33\/37 Page đã chốt, 4 Page chưa có/)).toBeInTheDocument();
        expect(screen.getByText(/Page chưa chốt: Giá Vàng, Em Hằng/)).toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: 'Quét 4 Page còn thiếu' }));
        expect(onConfirm).toHaveBeenLastCalledWith('missing');
        fireEvent.click(screen.getByText('Ghi đè'));
        fireEvent.click(screen.getByRole('button', { name: 'Ghi đè' }));
        expect(onConfirm).toHaveBeenLastCalledWith('replace');
    });

    it('mọi Page đã chốt -> cảnh báo không cần quét, mặc định Bổ sung, khoá "Chỉ Page thiếu"', async () => {
        preview.mockResolvedValueOnce({ ...base, final: 37, provisional: 0, missing: 0, notFinal: 0 });
        const onConfirm = renderModal();
        expect(await screen.findByText(/thường KHÔNG cần quét lại/)).toBeInTheDocument();
        expect(screen.getByRole('radio', { name: /Chỉ quét Page còn thiếu/ })).toBeDisabled();
        fireEvent.click(screen.getByRole('button', { name: 'Bổ sung' }));
        await waitFor(() => expect(onConfirm).toHaveBeenLastCalledWith('merge'));
    });

    it('ngày chưa có số liệu -> chỉ hỏi Quét', async () => {
        preview.mockResolvedValueOnce({ ...base, final: 0, provisional: 0, missing: 37, notFinal: 37, lastScannedAt: null });
        const onConfirm = renderModal();
        expect(await screen.findByText(/chưa có số liệu nào/)).toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: 'Quét' }));
        expect(onConfirm).toHaveBeenLastCalledWith('replace');
    });
});
