import { describe, it, expect } from 'vitest';
import dayjs from 'dayjs';
import { createSubmitLock, getLeaveDurationError, isStaleLeaveError, MAX_LEAVE_SPAN_DAYS } from './leaveRequestForm';

describe('leaveRequestForm - audit 22/12/2026', () => {
    describe('getLeaveDurationError (C-LEAVE-4)', () => {
        it('khoảng 3 ngày + Nửa ngày (Sáng) -> báo lỗi (BE sẽ trừ 3 ngày, chấm công lại đánh X/2)', () => {
            expect(getLeaveDurationError([dayjs('2026-12-22'), dayjs('2026-12-24')], 'half_day_am')).toMatch(
                /Nghỉ nửa ngày chỉ áp dụng/,
            );
            expect(getLeaveDurationError([dayjs('2026-12-22'), dayjs('2026-12-23')], 'half_day_pm')).not.toBeNull();
        });

        it('1 ngày + Nửa ngày, hoặc nhiều ngày + Cả ngày -> hợp lệ', () => {
            expect(getLeaveDurationError([dayjs('2026-12-22'), dayjs('2026-12-22')], 'half_day_am')).toBeNull();
            expect(getLeaveDurationError([dayjs('2026-12-22'), dayjs('2026-12-31')], 'full_day')).toBeNull();
        });

        it('giờ trong ngày khác nhau không làm lệch số ngày (cùng ngày lịch = 1 ngày)', () => {
            expect(
                getLeaveDurationError([dayjs('2026-12-22T23:30:00'), dayjs('2026-12-22T00:10:00')], 'half_day_pm'),
            ).toBeNull();
        });

        it(`quá ${MAX_LEAVE_SPAN_DAYS} ngày -> báo lỗi`, () => {
            expect(getLeaveDurationError([dayjs('2026-01-01'), dayjs('2027-06-01')], 'full_day')).toMatch(/tối đa/);
        });

        it('chưa chọn đủ ngày -> không báo (để rule required lo)', () => {
            expect(getLeaveDurationError(null, 'half_day_am')).toBeNull();
            expect(getLeaveDurationError([dayjs('2026-12-22'), null], 'half_day_am')).toBeNull();
        });
    });

    describe('createSubmitLock (bấm đúp "Tạo đơn" / "Lưu thay đổi")', () => {
        it('2 lần gọi trong cùng tick -> chỉ chạy 1 lần (trước đây tạo 2 đơn giống hệt)', async () => {
            const lock = createSubmitLock();
            let calls = 0;
            let release!: () => void;
            const job = () =>
                new Promise<string>((resolve) => {
                    calls += 1;
                    release = () => resolve('ok');
                });

            const first = lock.run(job);
            const second = lock.run(job);
            expect(lock.busy).toBe(true);
            release();

            await expect(first).resolves.toBe('ok');
            await expect(second).resolves.toBeUndefined();
            expect(calls).toBe(1);
            expect(lock.busy).toBe(false);
        });

        it('lần trước lỗi -> mở khoá, lần sau vẫn gửi được', async () => {
            const lock = createSubmitLock();
            await expect(lock.run(() => Promise.reject(new Error('network')))).rejects.toThrow('network');
            await expect(lock.run(() => Promise.resolve(1))).resolves.toBe(1);
        });
    });

    describe('isStaleLeaveError', () => {
        it('409 (vừa bị xử lý bởi thao tác khác) / 404 -> cần tải lại danh sách', () => {
            expect(isStaleLeaveError({ response: { status: 409 } })).toBe(true);
            expect(isStaleLeaveError({ response: { status: 404 } })).toBe(true);
        });

        it('lỗi khác / không có response -> false', () => {
            expect(isStaleLeaveError({ response: { status: 400 } })).toBe(false);
            expect(isStaleLeaveError(new Error('x'))).toBe(false);
            expect(isStaleLeaveError(null)).toBe(false);
        });
    });
});
