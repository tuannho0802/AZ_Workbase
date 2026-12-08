import { FanpageActivityLog } from '../../database/entities/fanpage-activity-log.entity';
import { decideFollowers, isSuspiciousFollowers } from './fanpage-kpi-followers';
import { FanpageKpiService } from './fanpage-kpi.service';

const now = new Date('2026-12-08T11:00:00Z');
const ago = (h: number) => new Date(now.getTime() - h * 3600_000);

describe('Follower bất thường', () => {
  it('số quay về mức trước cú nhảy đã ghi (0 -> 1.600 -> 0) -> ghi ngay', () => {
    expect(decideFollowers(1600, 0, null, now, 0)).toMatchObject({ accept: true, reverted: true });
    expect(decideFollowers(1600, 5000, null, now, 0).accept).toBe(false);
    // đã sửa về 0 mà lại đọc nhầm 1.600 -> vẫn phải chặn
    expect(decideFollowers(0, 1600, null, now, 1600, 0).accept).toBe(false);
  });

  it.each([
    [0, 1600, true],
    [1600, 0, true],
    [0, 300, false],
    [5000, 6000, false],
    [1000, 2100, true],
  ])('%i -> %i = %s', (a, b, want) => expect(isSuspiciousFollowers(a, b)).toBe(want));

  it('chưa có mốc / thay đổi bình thường -> ghi', () => {
    expect(decideFollowers(null, 9000, null, now).accept).toBe(true);
    expect(decideFollowers(100, 120, null, now).accept).toBe(true);
  });

  it('nhảy vọt -> giữ lại; lần sau >= 6 giờ đọc giống -> ghi; khác số / quá sớm / quá cũ -> chưa ghi', () => {
    expect(decideFollowers(0, 1600, null, now)).toMatchObject({ accept: false, alreadyHeld: false });
    expect(decideFollowers(0, 1650, { followers: 1600, at: ago(9) }, now).accept).toBe(true);
    expect(decideFollowers(0, 1600, { followers: 1600, at: ago(1) }, now)).toMatchObject({ accept: false, alreadyHeld: true });
    expect(decideFollowers(0, 9000, { followers: 1600, at: ago(9) }, now)).toMatchObject({ accept: false, alreadyHeld: false });
    expect(decideFollowers(0, 1600, { followers: 1600, at: ago(24 * 8) }, now).accept).toBe(false);
  });

  it('số sai cũ 1.600 tự sửa về 0 sau 2 lần đọc', () => {
    expect(decideFollowers(1600, 0, null, now).accept).toBe(false);
    expect(decideFollowers(1600, 0, { followers: 0, at: ago(15) }, now).accept).toBe(true);
  });

  it('applyFollowers: lần 1 giữ lại + ghi nhật ký, lần 2 (sau 6 giờ) mới ghi số liệu', async () => {
    const logs: any[] = [];
    const inserted: any[] = [];
    const em = {
      getRepository: (E: unknown) =>
        E === FanpageActivityLog
          ? { findOne: async () => logs[logs.length - 1] ?? null, save: async (v: any) => logs.push(v) }
          : { findOne: async () => null, find: async () => [{ followers: 1600 }], save: async () => undefined, insert: async (v: any) => inserted.push(v) },
    };
    const service = new FanpageKpiService({ findOne: async () => ({ id: 7 }) } as any, {} as any, {} as any, {} as any, { transaction: (fn: any) => fn(em) } as any);
    expect(await service.applyFollowers({ fanpageId: 7, followers: 0 })).toMatchObject({ followers: 'held', flagged: true });
    expect(await service.applyFollowers({ fanpageId: 7, followers: 0 })).toMatchObject({ followers: 'held', flagged: true });
    expect(logs).toHaveLength(1);
    expect(inserted).toHaveLength(0);
    logs[0].data.at = new Date(Date.now() - 9 * 3600_000).toISOString();
    expect(await service.applyFollowers({ fanpageId: 7, followers: 0 })).toMatchObject({ followers: 'saved' });
    expect(inserted[0]).toMatchObject({ fanpageId: 7, followers: 0, source: 'bot' });
  });
});
