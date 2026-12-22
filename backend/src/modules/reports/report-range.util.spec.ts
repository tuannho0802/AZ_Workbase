import { BadRequestException } from '@nestjs/common';
import {
  MAX_REPORT_RANGE_DAYS,
  resolvePreviousReportRange,
  resolveReportRange,
  spanDaysOf,
} from './report-range.util';

/**
 * Kiểm tra ĐẦU VÀO kỳ báo cáo (anchor/customFrom/customTo). Mọi endpoint báo cáo đều đi qua
 * `resolveReportRange()` nên đây là chốt chặn duy nhất: dữ liệu sai phải ra 400 rõ ràng, KHÔNG được
 * rơi xuống SQL dưới dạng 'NaN-NaN-NaN NaN:NaN:NaN' (âm thầm trả báo cáo rỗng) hay ném Error thường (500).
 */
describe('report-range.util - validate kỳ báo cáo', () => {
  it('B3-01: period=custom thiếu customFrom/customTo -> 400 (không phải Error thường -> 500)', () => {
    expect(() => resolveReportRange({ period: 'custom' })).toThrow(
      BadRequestException,
    );
    expect(() =>
      resolveReportRange({ period: 'custom', customFrom: '2026-08-01' }),
    ).toThrow(BadRequestException);
  });

  it('B3-02: anchor dạng ISO có giờ (IsDateString vẫn cho qua) -> 400, không sinh chuỗi NaN xuống SQL', () => {
    expect(() =>
      resolveReportRange({ period: 'month', anchor: '2026-08-15T10:00:00Z' }),
    ).toThrow(BadRequestException);
    expect(() =>
      resolveReportRange({ period: 'month', anchor: '20260815' }),
    ).toThrow(BadRequestException);
  });

  it('B3-02: ngày không tồn tại (30/02) -> 400, KHÔNG tự lăn sang 02/03', () => {
    expect(() =>
      resolveReportRange({
        period: 'custom',
        customFrom: '2026-02-30',
        customTo: '2026-03-10',
      }),
    ).toThrow(BadRequestException);
    expect(() =>
      resolveReportRange({ period: 'month', anchor: '2026-02-30' }),
    ).toThrow(BadRequestException);
  });

  it('B3-03: customFrom > customTo -> 400 (trước đây trả báo cáo rỗng + kỳ trước sai)', () => {
    expect(() =>
      resolveReportRange({
        period: 'custom',
        customFrom: '2026-08-31',
        customTo: '2026-08-01',
      }),
    ).toThrow(BadRequestException);
    expect(() =>
      resolvePreviousReportRange({
        period: 'custom',
        customFrom: '2026-08-31',
        customTo: '2026-08-01',
      }),
    ).toThrow(BadRequestException);
  });

  it('B3-04: khoảng custom quá dài (0001 -> 9999) -> 400, chặn full-scan + sinh hàng chục nghìn bucket xu hướng', () => {
    expect(() =>
      resolveReportRange({
        period: 'custom',
        customFrom: '0001-01-01',
        customTo: '9999-12-31',
      }),
    ).toThrow(BadRequestException);
    expect(() =>
      resolveReportRange({ period: 'year', anchor: '0001-06-01' }),
    ).toThrow(BadRequestException);
  });

  it('khoảng custom đúng bằng giới hạn vẫn hợp lệ', () => {
    const from = new Date(Date.UTC(2024, 0, 1));
    const to = new Date(
      from.getTime() + (MAX_REPORT_RANGE_DAYS - 1) * 86_400_000,
    );
    const r = resolveReportRange({
      period: 'custom',
      customFrom: from.toISOString().slice(0, 10),
      customTo: to.toISOString().slice(0, 10),
    });
    expect(spanDaysOf(r)).toBe(MAX_REPORT_RANGE_DAYS);
  });

  it('đầu vào hợp lệ giữ nguyên kết quả cũ (biên ngày giờ VN + lùi 7h cho cột UTC)', () => {
    expect(
      resolveReportRange({ period: 'month', anchor: '2026-02-15' }),
    ).toEqual({
      from: '2026-02-01 00:00:00',
      to: '2026-02-28 23:59:59',
      fromUtc: '2026-01-31 17:00:00',
      toUtc: '2026-02-28 16:59:59',
    });
    expect(
      resolveReportRange({
        period: 'custom',
        customFrom: '2026-08-05',
        customTo: '2026-08-05',
      }),
    ).toMatchObject({
      from: '2026-08-05 00:00:00',
      to: '2026-08-05 23:59:59',
    });
    expect(
      resolvePreviousReportRange({
        period: 'custom',
        customFrom: '2026-08-11',
        customTo: '2026-08-20',
      }),
    ).toMatchObject({
      from: '2026-08-01 00:00:00',
      to: '2026-08-10 23:59:59',
    });
  });
});
