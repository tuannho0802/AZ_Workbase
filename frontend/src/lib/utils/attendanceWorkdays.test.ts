import { describe, it, expect } from 'vitest';
import dayjs from 'dayjs';
import { isAttendanceWorkday, countAttendanceWorkdays } from './attendanceWorkdays';

describe('attendanceWorkdays (công ty chỉ làm T2 - T6)', () => {
  it('T2-T6 là ngày làm việc; T7 và CN thì không', () => {
    expect([0, 1, 2, 3, 4, 5, 6].map(isAttendanceWorkday)).toEqual([false, true, true, true, true, true, false]);
  });
  it('tháng 12/2026 (ngày 1 là Thứ 3, 31 ngày) có 23 ngày làm việc T2-T6', () => {
    const first = dayjs('2026-12-01');
    expect(first.day()).toBe(2);
    expect(countAttendanceWorkdays(first.day(), 31)).toBe(23);
  });
  it('tháng 2/2026 (28 ngày, bắt đầu Chủ nhật) có 20 ngày làm việc', () => {
    expect(countAttendanceWorkdays(dayjs('2026-02-01').day(), 28)).toBe(20);
  });
});
