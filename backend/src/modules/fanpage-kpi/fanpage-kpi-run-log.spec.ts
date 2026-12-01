import { LessThan } from 'typeorm';
import { FanpageKpiBotControlService } from './fanpage-kpi-bot-control.service';
import {
  cutoffOf,
  DEFAULT_RUN_LOG_SETTINGS,
  normalizePaging,
  parseRunLogSettings,
  RUN_LOG_SETTINGS_KEY,
  rowToRun,
  runToRow,
} from './fanpage-kpi-run-log';
import type { BotRun } from './fanpage-kpi-bot-state';
import type { FanpageKpiBotRun } from '../../database/entities/fanpage-kpi-bot-run.entity';

describe('fanpage-kpi-run-log (thuần)', () => {
  it('mặc định: cron TẮT, giữ 30 ngày; giá trị hỏng / ngoài khoảng -> mặc định', () => {
    expect(DEFAULT_RUN_LOG_SETTINGS).toEqual({
      cleanupEnabled: false,
      keepDays: 30,
    });
    expect(parseRunLogSettings(null)).toEqual({
      cleanupEnabled: false,
      keepDays: 30,
    });
    expect(parseRunLogSettings('{bad')).toEqual({
      cleanupEnabled: false,
      keepDays: 30,
    });
    expect(parseRunLogSettings('{"cleanupEnabled":true,"keepDays":0}')).toEqual(
      { cleanupEnabled: true, keepDays: 30 },
    );
    expect(
      parseRunLogSettings('{"cleanupEnabled":"yes","keepDays":14}'),
    ).toEqual({ cleanupEnabled: false, keepDays: 14 });
  });

  it('phân trang: mặc định 20/trang, chặn giá trị lạ, tối đa 100', () => {
    expect(normalizePaging()).toEqual({ page: 1, limit: 20, skip: 0 });
    expect(normalizePaging(3, 20)).toEqual({ page: 3, limit: 20, skip: 40 });
    expect(normalizePaging(0, 999)).toEqual({ page: 1, limit: 100, skip: 0 });
  });

  it('lượt chạy <-> dòng bảng giữ nguyên dữ liệu; lượt "running" treo quá 3 giờ hiện là lỗi', () => {
    const run: BotRun = {
      id: 'a1',
      source: 'web',
      mode: 'date',
      date: '2026-11-30',
      requestedBy: { id: 3, name: 'Tuấn' },
      startedAt: '2026-12-01T04:49:00.000Z',
      finishedAt: '2026-12-01T04:51:00.000Z',
      status: 'success',
      dates: ['2026-11-30'],
      pagesOk: 2,
      pagesFailed: [],
      message: 'ok',
    };
    expect(rowToRun(runToRow(run) as FanpageKpiBotRun)).toEqual(run);
    const stuck = rowToRun(
      runToRow({
        ...run,
        status: 'running',
        finishedAt: undefined,
        message: undefined,
      }) as FanpageKpiBotRun,
      new Date('2026-12-01T09:00:00.000Z'),
    );
    expect(stuck.status).toBe('failed');
    expect(
      cutoffOf(30, new Date('2026-12-31T00:00:00.000Z')).toISOString(),
    ).toBe('2026-12-01T00:00:00.000Z');
  });
});

describe('FanpageKpiBotControlService: lịch sử + dọn log', () => {
  const make = (logSettings: object | null, state: object = { runs: [] }) => {
    const settingStore: Record<string, string> = {
      'fanpage_kpi.bot_state': JSON.stringify(state),
    };
    if (logSettings)
      settingStore[RUN_LOG_SETTINGS_KEY] = JSON.stringify(logSettings);
    const settingRepo = {
      findOne: jest.fn(async ({ where }: { where: { key: string } }) =>
        settingStore[where.key]
          ? { key: where.key, value: settingStore[where.key] }
          : null,
      ),
      save: jest.fn(async (row: { key: string; value: string }) => {
        settingStore[row.key] = row.value;
        return row;
      }),
      update: jest.fn(async (w: { key: string }, v: { value: string }) => {
        settingStore[w.key] = v.value;
      }),
    };
    const em = { query: jest.fn(), getRepository: () => settingRepo };
    const dataSource = {
      transaction: jest.fn(async (cb: (e: unknown) => unknown) => cb(em)),
    };
    const now = Date.now();
    const runRows = [
      {
        id: 'old',
        status: 'success',
        startedAt: new Date(now - 40 * 86_400_000),
      },
      { id: 'live', status: 'running', startedAt: new Date(now - 60_000) },
    ];
    const runRepo = {
      find: jest.fn(async () => runRows),
      findAndCount: jest.fn(async () => [[], 0]),
      delete: jest.fn(),
      save: jest.fn(),
      create: (x: unknown) => x,
    };
    const runDetailRepo = {
      delete: jest.fn(),
      find: jest.fn(async () => []),
      findOne: jest.fn(),
    };
    const svc = new FanpageKpiBotControlService(
      settingRepo as never,
      runDetailRepo as never,
      dataSource as never,
      runRepo as never,
    );
    return { svc, runRepo, runDetailRepo, settingStore };
  };

  it('cron mặc định TẮT -> không xoá gì', async () => {
    const { svc, runRepo } = make(null);
    await expect(svc.cleanupByCron()).resolves.toMatchObject({
      skipped: true,
      reason: 'DISABLED',
    });
    expect(runRepo.delete).not.toHaveBeenCalled();
  });

  it('cron bật -> xoá lượt cũ hơn số ngày giữ, GIỮ lượt đang chạy, xoá cả Chi tiết', async () => {
    const { svc, runRepo, runDetailRepo } = make({
      cleanupEnabled: true,
      keepDays: 30,
    });
    const r = await svc.cleanupByCron();
    expect(r).toMatchObject({ skipped: false, deleted: 1 });
    expect(runRepo.find).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { startedAt: LessThan(expect.any(Date)) },
      }),
    );
    expect(runRepo.delete).toHaveBeenCalledWith({
      id: expect.objectContaining({ _value: ['old'] }),
    });
    expect(runDetailRepo.delete).toHaveBeenCalledWith({
      runId: expect.objectContaining({ _value: ['old'] }),
    });
  });

  it('xoá log: phải chọn đúng 1 cách; danh sách gần nhất trong settings cũng được bỏ', async () => {
    const state = {
      runs: [
        {
          id: 'old',
          source: 'web',
          mode: 'today',
          startedAt: new Date(Date.now() - 40 * 86_400_000).toISOString(),
          status: 'success',
        },
      ],
    };
    const { svc, settingStore } = make(null, state);
    await expect(svc.deleteRuns({})).rejects.toThrow('Chọn đúng 1 cách xoá');
    await expect(
      svc.deleteRuns({ olderThanDays: 30, all: true }),
    ).rejects.toThrow('Chọn đúng 1 cách xoá');
    await svc.deleteRuns({ olderThanDays: 30 });
    expect(JSON.parse(settingStore['fanpage_kpi.bot_state']).runs).toEqual([]);
  });

  it('cài đặt: lưu và đọc lại', async () => {
    const { svc } = make(null);
    await expect(svc.getRunLogSettings()).resolves.toEqual({
      cleanupEnabled: false,
      keepDays: 30,
    });
    await expect(
      svc.updateRunLogSettings({ cleanupEnabled: true }),
    ).resolves.toEqual({ cleanupEnabled: true, keepDays: 30 });
    await expect(svc.getRunLogSettings()).resolves.toEqual({
      cleanupEnabled: true,
      keepDays: 30,
    });
  });

  it('danh sách: mới nhất trước, đúng trang', async () => {
    const { svc, runRepo } = make(null);
    const r = await svc.listRuns({ page: 2 });
    expect(runRepo.findAndCount).toHaveBeenCalledWith({
      order: { startedAt: 'DESC', id: 'DESC' },
      skip: 20,
      take: 20,
    });
    expect(r).toMatchObject({
      page: 2,
      limit: 20,
      total: 0,
      settings: { cleanupEnabled: false, keepDays: 30 },
    });
  });
});
