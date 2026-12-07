import { PeriodType } from '../../../common/enums/period-type.enum';
import { computeReminderDate, diffDaysInclusive, shiftOffWeekend, weekdayOf } from './deadline-reminder.helper';

describe('diffDaysInclusive', () => {
  it('cùng 1 ngày -> 1', () => {
    expect(diffDaysInclusive('2026-09-24', '2026-09-24')).toBe(1);
  });

  it('3 ngày liên tiếp -> 3', () => {
    expect(diffDaysInclusive('2026-09-01', '2026-09-03')).toBe(3);
  });
});

describe('computeReminderDate', () => {
  it('Weekly -> nhắc trước 1 ngày; tuần T2-CN (nhắc rơi vào T7) -> dời về T6 vì cron nghỉ cuối tuần', () => {
    // 2026-09-21 (T2) -> 2026-09-27 (CN): trước 1 ngày = 26/09 (T7) -> 25/09 (T6)
    expect(
      computeReminderDate({
        periodType: PeriodType.WEEKLY,
        periodStartDate: '2026-09-21',
        periodEndDate: '2026-09-27',
      }),
    ).toBe('2026-09-25');
    // tuần kết thúc T6 (02/10) -> nhắc T5 01/10, không dời
    expect(computeReminderDate({ periodType: PeriodType.WEEKLY, periodStartDate: '2026-09-28', periodEndDate: '2026-10-02' })).toBe('2026-10-01');
  });

  it('Daily vào cuối tuần -> nhắc T6 trước đó', () => {
    expect(computeReminderDate({ periodType: PeriodType.DAILY, periodStartDate: '2026-09-26', periodEndDate: '2026-09-26' })).toBe('2026-09-25'); // T7
    expect(computeReminderDate({ periodType: PeriodType.DAILY, periodStartDate: '2026-09-27', periodEndDate: '2026-09-27' })).toBe('2026-09-25'); // CN
  });

  it('Daily 1 ngày -> nhắc đúng ngày đó', () => {
    expect(
      computeReminderDate({
        periodType: PeriodType.DAILY,
        periodStartDate: '2026-09-24',
        periodEndDate: '2026-09-24',
      }),
    ).toBe('2026-09-24');
  });

  it('Daily 3 ngày (1,2,3) -> nhắc vào ngày GIỮA (ngày 2), đúng ví dụ chủ dự án đưa ra', () => {
    expect(
      computeReminderDate({
        periodType: PeriodType.DAILY,
        periodStartDate: '2026-09-01',
        periodEndDate: '2026-09-03',
      }),
    ).toBe('2026-09-02');
  });

  it('Daily 4 ngày -> ceil(4/2)=2 -> ngày thứ 2 trong khoảng', () => {
    expect(
      computeReminderDate({
        periodType: PeriodType.DAILY,
        periodStartDate: '2026-09-01',
        periodEndDate: '2026-09-04',
      }),
    ).toBe('2026-09-02');
  });

  it('Daily 5 ngày -> ceil(5/2)=3 -> ngày thứ 3 (đúng giữa)', () => {
    expect(
      computeReminderDate({
        periodType: PeriodType.DAILY,
        periodStartDate: '2026-09-01',
        periodEndDate: '2026-09-05',
      }),
    ).toBe('2026-09-03');
  });

  it('Monthly -> trước hạn 3 ngày; Yearly -> trước hạn 7 ngày (chốt 2026-12-07), vẫn dời cuối tuần về T6', () => {
    // 30/10/2026 (T6) - 3 = 27/10 (T3)
    expect(computeReminderDate({ periodType: PeriodType.MONTHLY, periodStartDate: '2026-10-01', periodEndDate: '2026-10-30' })).toBe('2026-10-27');
    // 30/09/2026 (T4) - 3 = 27/09 (CN) -> 25/09 (T6)
    expect(computeReminderDate({ periodType: PeriodType.MONTHLY, periodStartDate: '2026-09-01', periodEndDate: '2026-09-30' })).toBe('2026-09-25');
    // 31/12/2026 (T5) - 7 = 24/12 (T5)
    expect(computeReminderDate({ periodType: PeriodType.YEARLY, periodStartDate: '2026-01-01', periodEndDate: '2026-12-31' })).toBe('2026-12-24');
  });

  it('kỳ Tháng ngắn hơn 3 ngày -> nhắc ngay ngày bắt đầu kỳ', () => {
    // 29/10 (T5) -> 30/10: 30 - 3 = 27 < bắt đầu 29 -> 29/10
    expect(computeReminderDate({ periodType: PeriodType.MONTHLY, periodStartDate: '2026-10-29', periodEndDate: '2026-10-30' })).toBe('2026-10-29');
  });

  it('weekdayOf / shiftOffWeekend', () => {
    expect(weekdayOf('2026-12-07')).toBe(1); // T2
    expect(shiftOffWeekend('2026-12-12')).toBe('2026-12-11'); // T7 -> T6
    expect(shiftOffWeekend('2026-12-13')).toBe('2026-12-11'); // CN -> T6
    expect(shiftOffWeekend('2026-12-09')).toBe('2026-12-09');
  });
});
