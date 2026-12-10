jest.mock('./fanpage-kpi-sync', () => ({
  ...jest.requireActual('./fanpage-kpi-sync'),
  applyKpiSync: jest.fn(async () => ({ postsCreated: 0, postsUpdated: 0, postsSkipped: 0, followers: 'none' })),
}));

import { FanpageKpiBackup } from '../../database/entities/fanpage-kpi-backup.entity';
import { FanpageKpiClip } from '../../database/entities/fanpage-kpi-clip.entity';
import { FanpageKpiDaily } from '../../database/entities/fanpage-kpi-daily.entity';
import { backupRetentionDays, dailyToBackup, kpiDataChanged } from './fanpage-kpi-backups';
import { fbStatusChange } from './fanpage-kpi-bot-state';
import { FanpageKpiService } from './fanpage-kpi.service';

/** Bộ nhớ giả cho transaction ingest / khôi phục: 1 dòng daily + clip + bảng sao lưu. */
function memDb() {
  const db = {
    daily: [] as any[],
    clips: [] as any[],
    backups: [] as any[],
  };
  const em: any = {
    findOne: jest.fn(async (E: unknown, opt: any) => {
      const w = opt.where;
      if (E === FanpageKpiDaily) return db.daily.find((d) => d.fanpageId === w.fanpageId && d.reportDate === w.reportDate) ?? null;
      if (E === FanpageKpiBackup) return db.backups.find((b) => b.id === w.id) ?? null;
      return null;
    }),
    find: jest.fn(async (E: unknown, opt: any) => (E === FanpageKpiClip ? db.clips.filter((c) => c.dailyId === opt.where.dailyId).map((c) => ({ ...c })) : [])),
    create: jest.fn((_E: unknown, v: any) => ({ ...v })),
    save: jest.fn(async (_E: unknown, v: any) => {
      if (!v.id) {
        v.id = db.daily.length + 1;
        db.daily.push(v);
      }
      return v;
    }),
    delete: jest.fn(async (E: unknown, w: any) => {
      if (E === FanpageKpiClip) db.clips = db.clips.filter((c) => c.dailyId !== w.dailyId);
    }),
    insert: jest.fn(async (E: unknown, v: any) => {
      if (E === FanpageKpiClip) db.clips.push(...v);
      if (E === FanpageKpiBackup) db.backups.push({ id: db.backups.length + 1, createdAt: new Date(), ...v });
    }),
  };
  const dataSource: any = { transaction: async (fn: (em: unknown) => unknown) => fn(em) };
  const fanpageRepo: any = { find: jest.fn(async () => [{ id: 7, name: 'Vàng Mỗi Ngày', url: 'https://www.facebook.com/vangmoingay', platform: { id: 1, name: 'Facebook' } }]) };
  const service = new FanpageKpiService(fanpageRepo, {} as any, {} as any, {} as any, dataSource);
  return { db, em, service };
}

const DATE = '2026-12-01';
const at = (h: number) => new Date(Date.UTC(2026, 11, 1, 2 + h)).toISOString(); // 9:00 VN + h giờ
const clip = (id: string, views: number) => ({ externalId: id, url: null, title: null, publishedAt: at(1), views, viewsText: null, likes: 1, comments: 0, shares: 0 });

describe('KPI Fanpage: chặn ghi 0 + sao lưu trước khi ghi đè (sự cố 07/12/2026)', () => {
  it('bot gửi 0 clip (replace) đè lên ngày đang có clip -> GIỮ NGUYÊN, không ghi, không sao lưu', async () => {
    const { db, service } = memDb();
    await service.ingest({ date: DATE, pages: [{ fanpageId: 7, clips: [clip('a', 100), clip('b', 50)] }] } as any);
    expect(db.daily[0].clipCount).toBe(2);
    const r = await service.ingest({ date: DATE, pages: [{ fanpageId: 7, clips: [] }] } as any);
    expect(r.pages[0]).toMatchObject({ keptExisting: true, clips: 2 });
    expect(db.daily[0].clipCount).toBe(2);
    expect(db.daily[0].totalViews).toBe(150);
    expect(db.clips).toHaveLength(2);
    expect(db.backups).toHaveLength(0);
  });

  it('allowEmpty: true -> cho ghi 0 (và vẫn sao lưu bản cũ)', async () => {
    const { db, service } = memDb();
    await service.ingest({ date: DATE, pages: [{ fanpageId: 7, clips: [clip('a', 100)] }] } as any);
    await service.ingest({ date: DATE, allowEmpty: true, pages: [{ fanpageId: 7, clips: [] }] } as any);
    expect(db.daily[0].clipCount).toBe(0);
    expect(db.backups).toHaveLength(1);
  });

  it('ghi đè có thay đổi -> sao lưu bản cũ; gửi lại y hệt -> không sao lưu thêm; khôi phục được (và sao lưu số hiện tại trước)', async () => {
    const { db, service } = memDb();
    await service.ingest({ date: DATE, pages: [{ fanpageId: 7, clips: [clip('a', 100), clip('b', 50)] }] } as any);
    const r = await service.ingest({ date: DATE, runId: 'run12345', pages: [{ fanpageId: 7, clips: [clip('a', 120)] }] } as any);
    expect(r.backedUp).toBe(1);
    expect(db.backups[0]).toMatchObject({ fanpageId: 7, reportDate: DATE, reason: 'replace', runId: 'run12345' });
    expect(JSON.parse(db.backups[0].daily)).toMatchObject({ clipCount: 2, totalViews: 150 });
    await service.ingest({ date: DATE, pages: [{ fanpageId: 7, clips: [clip('a', 120)] }] } as any);
    expect(db.backups).toHaveLength(1);

    const res = await service.restoreBackup(1, 99);
    expect(res).toMatchObject({ restored: true, clipCount: 2, totalViews: 150 });
    expect(db.daily[0]).toMatchObject({ clipCount: 2, totalViews: 150 });
    expect(db.clips.map((c) => c.externalId).sort()).toEqual(['a', 'b']);
    expect(db.clips[0].publishedAt).toBeInstanceOf(Date);
    expect(db.backups[1]).toMatchObject({ reason: 'restore' });
    expect(JSON.parse(db.backups[1].daily)).toMatchObject({ clipCount: 1, totalViews: 120 });
  });

  it('khôi phục bản không tồn tại -> lỗi rõ ràng', async () => {
    const { service } = memDb();
    await expect(service.restoreBackup(404)).rejects.toThrow(/Không tìm thấy bản sao lưu/);
  });

  it('số ngày giữ bản sao lưu: mặc định 7, tối thiểu 1 (24 giờ), tối đa 90', () => {
    expect(backupRetentionDays({})).toBe(7);
    expect(backupRetentionDays({ FANPAGE_KPI_BACKUP_DAYS: '0' })).toBe(1);
    expect(backupRetentionDays({ FANPAGE_KPI_BACKUP_DAYS: '14' })).toBe(14);
    expect(backupRetentionDays({ FANPAGE_KPI_BACKUP_DAYS: '999' })).toBe(90);
    expect(backupRetentionDays({ FANPAGE_KPI_BACKUP_DAYS: 'abc' })).toBe(7);
  });

  it('kpiDataChanged: chỉ follower / scannedAt đổi theo giờ quét thì vẫn so tổng + clip', () => {
    const d = dailyToBackup({ clipCount: 1, totalViews: 5, totalLikes: 0, totalComments: 0, totalShares: 0, followers: 10, newFollowers: null, isFinal: true, scannedAt: new Date() } as any);
    const c = [clip('a', 5)] as any;
    expect(kpiDataChanged({ daily: d, clips: c }, { daily: { ...d, scannedAt: 'x' }, clips: c })).toBe(false);
    expect(kpiDataChanged({ daily: d, clips: c }, { daily: { ...d, followers: 11 }, clips: c })).toBe(true);
    expect(kpiDataChanged({ daily: d, clips: c }, { daily: d, clips: [clip('a', 6)] as any })).toBe(true);
  });
});

describe('Trạng thái tài khoản Facebook của bot: khi nào báo người quản lý', () => {
  it.each([
    [null, 'ok', null],
    [null, 'checkpoint', 'checkpoint'],
    ['ok', 'logged_out', 'logged_out'],
    ['unknown', 'checkpoint', 'checkpoint'],
    ['logged_out', 'checkpoint', null],
    ['checkpoint', 'checkpoint', null],
    ['checkpoint', 'ok', 'ok'],
    ['ok', 'error', null],
    ['ok', null, null],
  ])('%s -> %s = %s', (prev, next, want) => {
    expect(fbStatusChange(prev, next)).toBe(want);
  });
});
