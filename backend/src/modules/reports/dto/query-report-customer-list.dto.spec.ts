import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import {
  QueryReportCustomerListDto,
  REPORT_CUSTOMER_LIST_MAX_PAGE,
} from './query-report-customer-list.dto';

const parse = async (plain: Record<string, unknown>) => {
  const obj = plainToInstance(QueryReportCustomerListDto, plain);
  return {
    obj,
    errors: await validate(obj, {
      whitelist: true,
      forbidNonWhitelisted: true,
    }),
  };
};

const base = { period: 'month', anchor: '2026-09-15', metric: 'total' };

describe('QueryReportCustomerListDto', () => {
  it('hợp lệ: page/limit/ngày nhập dạng YYYY-MM-DD', async () => {
    const { obj, errors } = await parse({
      ...base,
      page: '3',
      limit: '50',
      dateFrom: '2026-09-01',
      dateTo: '2026-09-30',
    });
    expect(errors).toHaveLength(0);
    expect(obj.page).toBe(3);
  });

  it('B3-10: page khổng lồ (1e20) -> 400 (trước đây lọt qua @IsInt -> OFFSET 1e+21 -> lỗi cú pháp SQL 500 / quét sâu)', async () => {
    expect(
      (await parse({ ...base, page: '100000000000000000000' })).errors,
    ).not.toHaveLength(0);
    expect(
      (
        await parse({
          ...base,
          page: String(REPORT_CUSTOMER_LIST_MAX_PAGE + 1),
        })
      ).errors,
    ).not.toHaveLength(0);
    expect(
      (await parse({ ...base, page: String(REPORT_CUSTOMER_LIST_MAX_PAGE) }))
        .errors,
    ).toHaveLength(0);
  });

  it('limit > 50 vẫn bị chặn (giữ hành vi cũ)', async () => {
    expect((await parse({ ...base, limit: '51' })).errors).not.toHaveLength(0);
  });

  it('B3-10: dateFrom/dateTo chỉ nhận YYYY-MM-DD (IsDateString cho qua "2026" / "2026-09" -> so sánh chuỗi sai trong SQL)', async () => {
    expect(
      (await parse({ ...base, dateFrom: '2026' })).errors,
    ).not.toHaveLength(0);
    expect(
      (await parse({ ...base, dateTo: '2026-09' })).errors,
    ).not.toHaveLength(0);
    expect(
      (await parse({ ...base, dateFrom: '2026-09-01T00:00:00Z' })).errors,
    ).not.toHaveLength(0);
  });
});
