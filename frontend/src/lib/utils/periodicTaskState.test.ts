import { describe, expect, it } from 'vitest';
import dayjs from 'dayjs';
import { resolveTaskState } from './periodicTaskState';

const past = dayjs().subtract(10, 'day').format('YYYY-MM-DD');
const future = dayjs().add(5, 'day').format('YYYY-MM-DD');
const base = { completedAt: null, updatedAt: null, overdueMarkedAt: null } as const;
const st = (o: Record<string, unknown>) => ({ id: 1, code: 'x', name: 'X', color: '#1890ff', isDoneState: false, ...o });

describe('resolveTaskState - cột Tình trạng theo cấu hình trạng thái', () => {
    it('trạng thái có stateLabel -> hiện đúng nhãn + màu cấu hình, KỂ CẢ khi đã quá deadline', () => {
        const r = resolveTaskState({ ...base, periodEndDate: past, status: st({ code: 'in_review', stateLabel: 'Đang xem xét', stateColor: '#722ed1' }) } as never);
        expect(r).toMatchObject({ label: 'Đang xem xét', color: '#722ed1', configured: true });
    });
    it('stateColor trống -> dùng màu trạng thái', () => {
        const r = resolveTaskState({ ...base, periodEndDate: future, status: st({ stateLabel: 'Chờ khách', color: '#fa8c16' }) } as never);
        expect(r.color).toBe('#fa8c16');
    });
    it('trạng thái hoàn thành có nhãn riêng -> vẫn kèm giờ hoàn thành', () => {
        const r = resolveTaskState({ ...base, completedAt: '2026-11-30T04:58:00.000Z', periodEndDate: past, status: st({ isDoneState: true, stateLabel: 'Đã xong', stateColor: '#52c41a' }) } as never);
        expect(r.label).toBe('Đã xong');
        expect(r.doneAt?.isValid()).toBe(true);
    });
    it('không cấu hình (tự động) -> theo deadline: Quá hạn N ngày / Trong hạn', () => {
        expect(resolveTaskState({ ...base, periodEndDate: past, status: st({ stateLabel: null }) } as never).label).toMatch(/^Quá hạn \d+ ngày$/);
        expect(resolveTaskState({ ...base, periodEndDate: future, status: st({}) } as never)).toMatchObject({ label: 'Trong hạn', configured: false });
        expect(resolveTaskState({ ...base, periodEndDate: past, status: st({ isDoneState: true }) } as never).label).toBe('Đã xong');
    });
});
