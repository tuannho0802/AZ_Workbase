import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { App } from 'antd';
import dayjs from 'dayjs';

const exportExcel = vi.hoisted(() => vi.fn());
vi.mock('@/lib/api/fanpage-export.api', () => ({ fanpageExportApi: { exportExcel } }));

import { FanpageExportModal } from './FanpageExportModal';
import { disabledStatsDate, presetRange, spanDays } from '@/lib/utils/fanpageStatsRange';

const renderModal = (over: Partial<React.ComponentProps<typeof FanpageExportModal>> = {}) =>
    render(
        <App>
            <FanpageExportModal
                open
                onClose={() => {}}
                canStats
                defaultMode="stats"
                defaultRange={{ from: '2026-11-09', to: '2026-12-08' }}
                filters={{ platformId: 2 }}
                filterLabels={['Nền tảng: Facebook']}
                {...over}
            />
        </App>,
    );

describe('Hộp xuất Excel Fanpage', () => {
    beforeEach(() => exportExcel.mockReset().mockResolvedValue('Fanpage-ThongKe_2026-11-09_2026-12-08.xlsx'));

    it('3 kiểu xuất; gửi kiểu + khoảng ngày + bộ lọc đang áp dụng', async () => {
        renderModal();
        expect(screen.getByText('Danh sách')).toBeInTheDocument();
        expect(screen.getByText('Thống kê')).toBeInTheDocument();
        expect(screen.getByText('Cả 2 (1 file)')).toBeInTheDocument();
        expect(screen.getByText('Nền tảng: Facebook')).toBeInTheDocument();
        fireEvent.click(screen.getByText('Cả 2 (1 file)'));
        fireEvent.click(screen.getByRole('button', { name: /Xuất Excel/ }));
        await waitFor(() => expect(exportExcel).toHaveBeenCalledWith({ platformId: 2, mode: 'both', from: '2026-11-09', to: '2026-12-08' }));
    });

    it('không có quyền Thống kê -> mặc định Danh sách, 2 lựa chọn thống kê bị khoá', () => {
        renderModal({ canStats: false });
        const radios = screen.getAllByRole('radio') as HTMLInputElement[];
        expect(radios.map((r) => r.disabled)).toEqual([false, true, true]);
        expect(radios[0].checked).toBe(true);
    });

    it('Thống kê quá 366 ngày -> báo lỗi, khoá nút xuất', () => {
        renderModal({ defaultRange: { from: '2025-01-01', to: '2026-12-08' } });
        expect(screen.getByText('Thống kê tối đa 366 ngày')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: /Xuất Excel/ })).toBeDisabled();
    });
});

describe('Kỳ thống kê', () => {
    it('mốc nhanh: N ngày gồm hôm nay, tháng này, tháng trước; chặn ngày tương lai', () => {
        const today = dayjs('2026-12-08');
        expect(presetRange('30', today)).toEqual({ from: '2026-11-09', to: '2026-12-08' });
        expect(presetRange('this_month', today)).toEqual({ from: '2026-12-01', to: '2026-12-08' });
        expect(presetRange('last_month', today)).toEqual({ from: '2026-11-01', to: '2026-11-30' });
        expect(spanDays('2026-11-09', '2026-12-08')).toBe(30);
        expect(disabledStatsDate(dayjs().add(1, 'day'))).toBe(true);
        expect(disabledStatsDate(dayjs().subtract(400, 'day'), dayjs())).toBe(true);
    });
});
