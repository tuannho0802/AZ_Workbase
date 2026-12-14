/**
 * Audit 14/12/2026 - lọc/dọn dẹp theo NGÀY VN trên cột UTC.
 * Case id: TZ-FILTER-01/02, TZ-LEAVE-01 (AZ-Workbase Skills/SYSTEM_AUDIT_CASES.md).
 */
import { BadRequestException } from '@nestjs/common';
import { vnCalendarDay, vnFilterBoundUtc } from './date-ranges.util';
import { LeaveRequestsService } from '../../modules/leave-requests/leave-requests.service';

describe('vnFilterBoundUtc (TZ-FILTER-01)', () => {
  it('YYYY-MM-DD = ngày VN: from = 17:00 UTC hôm trước, toExclusive = 17:00 UTC của chính ngày đó', () => {
    expect(vnFilterBoundUtc('2026-12-14', 'from')).toBe('2026-12-13 17:00:00.000');
    expect(vnFilterBoundUtc('2026-12-14', 'toExclusive')).toBe('2026-12-14 17:00:00.000');
  });

  it('log tạo 06:30 sáng 14/12 VN (lưu 2026-12-13 23:30 UTC) nằm trong lọc ngày 14/12, không nằm trong 13/12', () => {
    const stored = '2026-12-13 23:30:00.000';
    const inDay = (d: string) =>
      stored >= vnFilterBoundUtc(d, 'from') && stored < vnFilterBoundUtc(d, 'toExclusive');
    expect(inDay('2026-12-14')).toBe(true);
    expect(inDay('2026-12-13')).toBe(false);
  });

  it('ISO từ dayjs startOf/endOf(day) giờ VN: không cộng thừa 1 ngày như trước', () => {
    expect(vnFilterBoundUtc('2026-12-13T17:00:00.000Z', 'from')).toBe('2026-12-13 17:00:00.000');
    expect(vnFilterBoundUtc('2026-12-14T16:59:59.999Z', 'toExclusive')).toBe('2026-12-14 17:00:00.000');
  });

  it('giá trị rác -> 400 thay vì lỗi SQL 500', () => {
    expect(() => vnFilterBoundUtc('xyz', 'from')).toThrow(BadRequestException);
    expect(() => vnFilterBoundUtc('2026-02-31', 'toExclusive')).toThrow(BadRequestException);
  });
});

describe('vnCalendarDay (TZ-FILTER-02 - dọn dẹp log theo khoảng ngày)', () => {
  it('giữ nguyên YYYY-MM-DD, quy ISO về ngày VN bất kể giờ bấm nút', () => {
    expect(vnCalendarDay('2026-12-14')).toBe('2026-12-14');
    expect(vnCalendarDay('2026-12-13T17:30:00.000Z')).toBe('2026-12-14'); // 00:30 VN
    expect(vnCalendarDay('2026-12-14T08:15:00.000Z')).toBe('2026-12-14'); // 15:15 VN
  });
});

describe('computeIsSupplementary (TZ-LEAVE-01)', () => {
  const svc = Object.create(LeaveRequestsService.prototype) as LeaveRequestsService;
  // 06:00 sáng 14/12 giờ VN = 23:00 UTC ngày 13/12 (đúng khung giờ trước đây bị sai trên Vercel).
  const earlyMorningVn = new Date('2026-12-13T23:00:00.000Z');

  it('06:00 VN tạo đơn cho hôm qua (13/12) -> là đơn bổ sung', () => {
    expect(svc.computeIsSupplementary(new Date('2026-12-13'), earlyMorningVn)).toBe(true);
  });

  it('06:00 VN tạo đơn cho hôm nay (14/12) -> không phải bổ sung', () => {
    expect(svc.computeIsSupplementary(new Date('2026-12-14'), earlyMorningVn)).toBe(false);
  });

  it('23:30 VN tạo đơn cho ngày mai -> không phải bổ sung', () => {
    expect(svc.computeIsSupplementary('2026-12-15', new Date('2026-12-14T16:30:00.000Z'))).toBe(false);
  });
});
