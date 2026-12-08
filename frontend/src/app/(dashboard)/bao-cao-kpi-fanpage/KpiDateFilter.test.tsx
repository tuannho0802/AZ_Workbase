import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import KpiDateFilter from './KpiDateFilter';
import { kpiDateBounds, stepKpiDate } from './kpi-format';

const info = {
    currentKpiDate: '2026-12-02',
    firstDate: '2026-11-29',
    dates: [
        { date: '2026-12-01', isFinal: true },
        { date: '2026-11-29', isFinal: true },
    ],
};

describe('kpi-format: khoảng ngày của bộ lọc', () => {
    it('từ ngày có dữ liệu đầu tiên tới ngày KPI hiện tại; backend cũ thiếu firstDate -> ngày cũ nhất; chưa có dữ liệu -> chỉ hôm nay', () => {
        expect(kpiDateBounds(info)).toEqual({ min: '2026-11-29', max: '2026-12-02' });
        expect(kpiDateBounds({ ...info, firstDate: undefined })).toEqual({ min: '2026-11-29', max: '2026-12-02' });
        expect(kpiDateBounds({ currentKpiDate: '2026-12-02', dates: [] })).toEqual({ min: '2026-12-02', max: '2026-12-02' });
    });
    it('lùi / tiến 1 ngày, qua tháng đúng; ra ngoài khoảng -> null', () => {
        const b = kpiDateBounds(info);
        expect(stepKpiDate('2026-12-01', -1, b)).toBe('2026-11-30');
        expect(stepKpiDate('2026-11-30', 1, b)).toBe('2026-12-01');
        expect(stepKpiDate('2026-11-29', -1, b)).toBeNull();
        expect(stepKpiDate('2026-12-02', 1, b)).toBeNull();
    });
});

describe('KpiDateFilter', () => {
    it('nút ‹ › đổi ngày, khoá ở ngày đầu tiên có dữ liệu; nhãn trạng thái ngày', () => {
        const onChange = vi.fn();
        const { rerender } = render(<KpiDateFilter info={info} value="2026-12-01" onChange={onChange} />);
        expect(screen.getByText('Đã chốt')).toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: 'Ngày trước' }));
        expect(onChange).toHaveBeenLastCalledWith('2026-11-30');
        fireEvent.click(screen.getByRole('button', { name: 'Ngày sau' }));
        expect(onChange).toHaveBeenLastCalledWith('2026-12-02');

        rerender(<KpiDateFilter info={info} value="2026-11-30" onChange={onChange} />);
        expect(screen.getByText('Chưa tính')).toBeInTheDocument();

        rerender(<KpiDateFilter info={info} value="2026-11-29" onChange={onChange} />);
        expect(screen.getByRole('button', { name: 'Ngày trước' })).toBeDisabled();

        rerender(<KpiDateFilter info={info} value="2026-12-02" onChange={onChange} />);
        expect(screen.getByText('Đang diễn ra · chưa tính')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Ngày sau' })).toBeDisabled();
        fireEvent.click(screen.getByRole('button', { name: 'Hôm qua' }));
        expect(onChange).toHaveBeenLastCalledWith('2026-12-01');
    });
});
