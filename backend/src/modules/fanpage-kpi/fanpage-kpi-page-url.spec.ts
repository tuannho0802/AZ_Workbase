import { BadRequestException } from '@nestjs/common';
import { FanpageKpiService } from './fanpage-kpi.service';

/** Bot v1.2.0: Page lưu LINK CHIA SẺ (facebook.com/share/...) -> bot mở ra link thật, web sửa lại link trong module Fanpage. */
describe('FanpageKpiService.fixPageUrl (sửa link chia sẻ)', () => {
  const SHARE = 'https://www.facebook.com/share/14vxauHXcuS/?mibextid=wwXIfr';
  const REAL = 'https://www.facebook.com/profile.php?id=61550000000000';

  function setup(pages: Array<{ id: number; name: string; url: string }>) {
    const updates: unknown[] = [];
    const logs: Array<Record<string, unknown>> = [];
    const fanpageRepo = {
      findOne: jest.fn(async ({ where }: { where: { id: number } }) => pages.find((p) => p.id === where.id) ?? null),
      find: jest.fn(async () => pages),
    };
    const em = {
      update: jest.fn(async (_e: unknown, where: unknown, patch: unknown) => updates.push({ where, patch })),
      getRepository: jest.fn(() => ({ save: jest.fn(async (x: Record<string, unknown>) => logs.push(x)) })),
    };
    const dataSource = { transaction: jest.fn(async (fn: (em: unknown) => Promise<unknown>) => fn(em)) };
    const svc = new FanpageKpiService(fanpageRepo as never, {} as never, {} as never, {} as never, dataSource as never);
    return { svc, updates, logs };
  }

  it('link vẫn là link chia sẻ bot đã đọc -> sửa thành link Page thật + ghi Nhật ký (nguồn bot)', async () => {
    const { svc, updates, logs } = setup([{ id: 7, name: 'Giá vàng', url: SHARE }]);
    await expect(svc.fixPageUrl({ fanpageId: 7, from: SHARE, url: REAL })).resolves.toEqual({ updated: true, url: REAL });
    expect(updates).toEqual([{ where: { id: 7 }, patch: { url: REAL } }]);
    expect(logs[0]).toMatchObject({ fanpageId: 7, source: 'bot', action: 'BOT_FIX_URL', userId: null, data: { from: SHARE, to: REAL } });
  });

  it('người dùng đã sửa link khác / link không phải link chia sẻ -> không đụng', async () => {
    const a = setup([{ id: 7, name: 'A', url: 'https://www.facebook.com/a' }]);
    await expect(a.svc.fixPageUrl({ fanpageId: 7, from: SHARE, url: REAL })).resolves.toMatchObject({ updated: false, reason: 'changed' });
    await expect(a.svc.fixPageUrl({ fanpageId: 7, from: 'https://www.facebook.com/a', url: REAL })).resolves.toMatchObject({ updated: false, reason: 'not_share' });
    expect(a.updates).toEqual([]);
  });

  it('link thật trùng Page khác (khác www / dấu / cuối) -> không sửa, báo Page trùng', async () => {
    const { svc, updates } = setup([
      { id: 7, name: 'A', url: SHARE },
      { id: 3, name: 'Page cũ', url: 'https://facebook.com/profile.php?id=61550000000000' },
    ]);
    await expect(svc.fixPageUrl({ fanpageId: 7, from: SHARE, url: REAL })).resolves.toEqual({ updated: false, reason: 'duplicate', duplicateOf: { id: 3, name: 'Page cũ' } });
    expect(updates).toEqual([]);
  });

  it('link mới không phải link Page (reel, vẫn là link chia sẻ...) -> 400', async () => {
    const { svc } = setup([{ id: 7, name: 'A', url: SHARE }]);
    await expect(svc.fixPageUrl({ fanpageId: 7, from: SHARE, url: 'https://www.facebook.com/reel/123' })).rejects.toBeInstanceOf(BadRequestException);
    await expect(svc.fixPageUrl({ fanpageId: 7, from: SHARE, url: SHARE })).rejects.toBeInstanceOf(BadRequestException);
    await expect(svc.fixPageUrl({ fanpageId: 99, from: SHARE, url: REAL })).rejects.toBeInstanceOf(BadRequestException);
  });
});
