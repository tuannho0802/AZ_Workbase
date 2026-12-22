import { ExecutionContext } from '@nestjs/common';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { Test } from '@nestjs/testing';
import { ThrottlerException, ThrottlerModule } from '@nestjs/throttler';
import { ReportsController } from './reports.controller';
import {
  REPORT_AGGREGATE_LIMIT_PER_MIN,
  REPORT_DRILLDOWN_LIMIT_PER_MIN,
  ReportsThrottlerGuard,
} from './reports-throttler.guard';

/**
 * B3-11: các endpoint /reports/* mỗi request chạy hàng chục câu SQL tổng hợp (marketing ~25, group/utm ~15),
 * nhiều câu quét TOÀN BỘ khách trong phạm vi - trước đây KHÔNG có rate-limit nào (ThrottlerGuard chỉ gắn ở
 * /auth/register và vài route UTM). 1 tài khoản bị chiếm / script bấm liên tục có thể làm nghẽn DB cho cả công ty.
 */
describe('ReportsThrottlerGuard (B3-11)', () => {
  let guard: ReportsThrottlerGuard;

  beforeEach(async () => {
    const mod = await Test.createTestingModule({
      imports: [
        ThrottlerModule.forRoot([
          { name: 'default', ttl: 60_000, limit: 1000 },
        ]),
      ],
      providers: [ReportsThrottlerGuard],
    }).compile();
    guard = mod.get(ReportsThrottlerGuard);
    await guard.onModuleInit();
  });

  const ctxFor = (
    handler: keyof ReportsController,
    req: Record<string, any>,
  ): ExecutionContext => {
    const res = { header: jest.fn(), setHeader: jest.fn() };
    return {
      getHandler: () =>
        Object.getOwnPropertyDescriptor(ReportsController.prototype, handler)
          ?.value as unknown,
      getClass: () => ReportsController,
      getType: () => 'http',
      switchToHttp: () => ({ getRequest: () => req, getResponse: () => res }),
    } as unknown as ExecutionContext;
  };

  it('controller /reports gắn ReportsThrottlerGuard SAU JwtAuthGuard/PermissionGuard (đã có req.user)', () => {
    const guards = Reflect.getMetadata(
      GUARDS_METADATA,
      ReportsController,
    ) as unknown[];
    expect(guards[guards.length - 1]).toBe(ReportsThrottlerGuard);
  });

  it('báo cáo tổng hợp: vượt ngưỡng/phút theo TỪNG USER -> 429; user khác không bị ảnh hưởng', async () => {
    const req = { user: { id: 7 }, ip: '10.0.0.1', headers: {} };
    for (let i = 0; i < REPORT_AGGREGATE_LIMIT_PER_MIN; i++) {
      await expect(
        guard.canActivate(ctxFor('getMarketingReport', req)),
      ).resolves.toBe(true);
    }
    await expect(
      guard.canActivate(ctxFor('getMarketingReport', req)),
    ).rejects.toBeInstanceOf(ThrottlerException);

    // Cùng IP (văn phòng NAT chung) nhưng user khác -> vẫn được phục vụ.
    const other = { user: { id: 8 }, ip: '10.0.0.1', headers: {} };
    await expect(
      guard.canActivate(ctxFor('getMarketingReport', other)),
    ).resolves.toBe(true);
  });

  it('drill-down (danh sách khách) có ngưỡng riêng, rộng hơn (phân trang/tìm kiếm gọi nhiều)', async () => {
    expect(REPORT_DRILLDOWN_LIMIT_PER_MIN).toBeGreaterThan(
      REPORT_AGGREGATE_LIMIT_PER_MIN,
    );
    const req = { user: { id: 9 }, ip: '10.0.0.2', headers: {} };
    for (let i = 0; i < REPORT_DRILLDOWN_LIMIT_PER_MIN; i++) {
      await expect(
        guard.canActivate(ctxFor('getCustomerList', req)),
      ).resolves.toBe(true);
    }
    await expect(
      guard.canActivate(ctxFor('getCustomerList', req)),
    ).rejects.toBeInstanceOf(ThrottlerException);
  });
});
