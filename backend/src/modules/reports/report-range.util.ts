import { BadRequestException } from '@nestjs/common';
import {
  getReportPeriodRange,
  getNowVn,
  ReportPeriodType,
} from '../../common/utils/date-vn.util';

export interface ResolvedReportRange {
  /** 'YYYY-MM-DD HH:mm:ss' naive giờ VN - dùng cho cột `date` do người dùng chọn (deposit_date, closed_date). */
  from: string;
  to: string;
  /** Lùi 7 tiếng - dùng cho cột timestamp DB tự sinh (created_at, joined_at) vốn đang lưu UTC. */
  fromUtc: string;
  toUtc: string;
}

export interface RangeQuery {
  period: ReportPeriodType;
  anchor?: string;
  customFrom?: string;
  customTo?: string;
}

const VN_OFFSET_MS = 7 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Độ dài TỐI ĐA của 1 kỳ báo cáo (≈ 5 năm). Mọi báo cáo đều quét bảng customers/deposits theo kỳ + sinh
 * bucket xu hướng phủ kín kỳ - không giới hạn thì 1 request `customFrom=0001-01-01&customTo=9999-12-31`
 * vừa nặng DB vừa trả về hàng chục nghìn điểm xu hướng (dễ bị lợi dụng làm tê liệt server).
 */
export const MAX_REPORT_RANGE_DAYS = 1830;
/** Năm hợp lệ của mốc báo cáo - ngoài khoảng này chắc chắn là dữ liệu rác (fmt() cũng không pad năm < 1000). */
const MIN_YEAR = 1970;
const MAX_YEAR = 2099;

/**
 * Parse CHẶT 'YYYY-MM-DD' -> Date 00:00 giờ "naive" (local). `@IsDateString()` ở DTO cho qua cả
 * '2026-08-15T10:00:00Z', '20260815', '2026-02-30'... - trước đây các giá trị đó hoặc thành Invalid Date
 * (SQL nhận chuỗi 'NaN-NaN-NaN ...' -> báo cáo rỗng âm thầm) hoặc tự lăn sang ngày khác (30/02 -> 02/03).
 */
function parseDateOnly(value: string, field: string): Date {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!m) throw new BadRequestException(`${field} phải có dạng YYYY-MM-DD`);
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const date = new Date(y, mo - 1, d, 0, 0, 0, 0);
  if (
    date.getFullYear() !== y ||
    date.getMonth() !== mo - 1 ||
    date.getDate() !== d
  ) {
    throw new BadRequestException(`${field} không phải ngày hợp lệ`);
  }
  if (y < MIN_YEAR || y > MAX_YEAR) {
    throw new BadRequestException(
      `${field} phải nằm trong khoảng năm ${MIN_YEAR}-${MAX_YEAR}`,
    );
  }
  return date;
}

/** Kiểm tra đầu vào kỳ báo cáo -> 400 rõ ràng thay vì Error thường (500) hoặc âm thầm sai số. */
function validateRangeQuery(query: RangeQuery): Date | undefined {
  if (query.period === 'custom') {
    if (!query.customFrom || !query.customTo) {
      throw new BadRequestException(
        'period=custom bắt buộc phải có customFrom và customTo',
      );
    }
    const from = parseDateOnly(query.customFrom, 'customFrom');
    const to = parseDateOnly(query.customTo, 'customTo');
    if (from.getTime() > to.getTime()) {
      throw new BadRequestException(
        'customFrom phải nhỏ hơn hoặc bằng customTo',
      );
    }
    const span =
      Math.round(
        (Date.UTC(to.getFullYear(), to.getMonth(), to.getDate()) -
          Date.UTC(from.getFullYear(), from.getMonth(), from.getDate())) /
          DAY_MS,
      ) + 1;
    if (span > MAX_REPORT_RANGE_DAYS) {
      throw new BadRequestException(
        `Khoảng thời gian tối đa ${MAX_REPORT_RANGE_DAYS} ngày`,
      );
    }
    return undefined;
  }
  return query.anchor ? parseDateOnly(query.anchor, 'anchor') : undefined;
}

const fmt = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}:${String(d.getSeconds()).padStart(2, '0')}`;

const fmtDate = (d: Date) => fmt(d).slice(0, 10);

function toResolved(start: Date, end: Date): ResolvedReportRange {
  return {
    from: fmt(start),
    to: fmt(end),
    fromUtc: fmt(new Date(start.getTime() - VN_OFFSET_MS)),
    toUtc: fmt(new Date(end.getTime() - VN_OFFSET_MS)),
  };
}

/**
 * Suy ra khoảng ngày của báo cáo - LOGIC GỐC của `ReportsService.resolveRange()`
 * (tách ra đây để `ReportsMarketingService` dùng chung, KHÔNG viết lại: đây là
 * chỗ đã từng có bug lệch múi giờ UTC/naive, xem giải thích đầy đủ ở reports.service.ts).
 */
export function resolveReportRange(query: RangeQuery): ResolvedReportRange {
  const anchor = validateRangeQuery(query) ?? getNowVn();
  const { start, end } = getReportPeriodRange(
    query.period,
    anchor,
    query.customFrom,
    query.customTo,
  );
  return toResolved(start, end);
}

/**
 * Kỳ LIỀN TRƯỚC để so sánh: tuần/tháng/quý/năm = kỳ lịch trọn vẹn liền trước;
 * custom = cùng số ngày, kết thúc ngay trước ngày bắt đầu kỳ hiện tại.
 */
export function resolvePreviousReportRange(
  query: RangeQuery,
): ResolvedReportRange {
  const anchor = validateRangeQuery(query) ?? getNowVn();
  const { start, end } = getReportPeriodRange(
    query.period,
    anchor,
    query.customFrom,
    query.customTo,
  );

  if (query.period === 'custom') {
    const spanDays =
      Math.round(
        (new Date(fmtDate(end)).getTime() -
          new Date(fmtDate(start)).getTime()) /
          DAY_MS,
      ) + 1;
    const prevEndDay = new Date(start.getTime() - DAY_MS);
    const prevStartDay = new Date(
      prevEndDay.getTime() - (spanDays - 1) * DAY_MS,
    );
    const r = getReportPeriodRange(
      'custom',
      undefined,
      fmtDate(prevStartDay),
      fmtDate(prevEndDay),
    );
    return toResolved(r.start, r.end);
  }

  const dayBefore = new Date(start.getTime() - DAY_MS);
  const prev = getReportPeriodRange(query.period, dayBefore);
  return toResolved(prev.start, prev.end);
}

/** Số ngày (bao gồm cả 2 đầu) của 1 khoảng đã resolve. */
export function spanDaysOf(
  range: Pick<ResolvedReportRange, 'from' | 'to'>,
): number {
  return (
    Math.round(
      (new Date(range.to.slice(0, 10)).getTime() -
        new Date(range.from.slice(0, 10)).getTime()) /
        DAY_MS,
    ) + 1
  );
}
