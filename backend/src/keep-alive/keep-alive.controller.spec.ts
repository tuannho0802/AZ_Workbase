import { Logger } from '@nestjs/common';
import { KeepAliveController } from './keep-alive.controller';

describe('KeepAliveController (Plan CPU mục 7B)', () => {
  const makeCtl = () => {
    const ds: any = { isInitialized: true, query: jest.fn().mockResolvedValue([{ alive: 1 }]) };
    return { ctl: new KeepAliveController(ds), ds };
  };
  let logSpy: jest.SpyInstance;
  beforeEach(() => {
    logSpy = jest.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
  });
  afterEach(() => logSpy.mockRestore());

  it('HEAD: vẫn SELECT 1 nhưng KHÔNG ghi log', async () => {
    const { ctl, ds } = makeCtl();
    const res = await ctl.ping({ method: 'HEAD' } as any);
    expect(ds.query).toHaveBeenCalledWith('SELECT 1 as alive');
    expect(res.status).toBe('ok');
    expect(logSpy).not.toHaveBeenCalled();
  });

  it('GET: vẫn ghi log như cũ và response không đổi', async () => {
    const { ctl } = makeCtl();
    const res: any = await ctl.ping({ method: 'GET' } as any);
    expect(res).toMatchObject({ status: 'ok', db: { alive: 1 } });
    expect(logSpy).toHaveBeenCalledTimes(1);
  });

  it('HEAD trùng nhau (song song hoặc < 15s): chỉ 1 SELECT 1', async () => {
    const { ctl, ds } = makeCtl();
    await Promise.all([ctl.ping({ method: 'HEAD' } as any), ctl.ping({ method: 'HEAD' } as any)]);
    await ctl.ping({ method: 'HEAD' } as any);
    expect(ds.query).toHaveBeenCalledTimes(1);
  });

  it('GET luôn SELECT 1 thật, không dùng cache của HEAD', async () => {
    const { ctl, ds } = makeCtl();
    await ctl.ping({ method: 'HEAD' } as any);
    await ctl.ping({ method: 'GET' } as any);
    expect(ds.query).toHaveBeenCalledTimes(2);
  });

  it('HEAD lỗi DB không bị cache: lần sau thử lại', async () => {
    const { ctl, ds } = makeCtl();
    ds.query.mockRejectedValueOnce(new Error('ECONNRESET'));
    jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    await ctl.ping({ method: 'HEAD' } as any);
    ds.isInitialized = true;
    const res: any = await ctl.ping({ method: 'HEAD' } as any);
    expect(res.status).toBe('ok');
  });
});

describe('KeepAliveController - endpoint công khai khi DB lỗi (review N7)', () => {
  beforeEach(() => {
    jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    jest.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
  });
  afterEach(() => jest.restoreAllMocks());

  const failingDs = (reconnectError?: Error) => {
    const ds: any = {
      isInitialized: true,
      query: jest.fn().mockRejectedValue(new Error('Too many connections')),
      destroy: jest.fn(async () => {
        await new Promise((r) => setTimeout(r, 5));
        ds.isInitialized = false;
      }),
      initialize: jest.fn(async () => {
        await new Promise((r) => setTimeout(r, 5));
        if (reconnectError) throw reconnectError;
        ds.isInitialized = true;
      }),
    };
    return ds;
  };

  it('10 request GET lỗi song song -> pool chỉ bị destroy/initialize 1 lần (trước: 10 lần, đóng pool của mọi API khác)', async () => {
    const ds = failingDs();
    const ctl = new KeepAliveController(ds);
    const res = await Promise.all(Array.from({ length: 10 }, () => ctl.ping({ method: 'GET' } as any)));
    expect(ds.destroy).toHaveBeenCalledTimes(1);
    expect(ds.initialize).toHaveBeenCalledTimes(1);
    expect(res.every((r: any) => r.status === 'reconnected')).toBe(true);
    // Lỗi tiếp ngay sau đó (trong cooldown) -> không đóng pool lần nữa.
    const again: any = await ctl.ping({ method: 'GET' } as any);
    expect(again.status).toBe('error');
    expect(ds.destroy).toHaveBeenCalledTimes(1);
  });

  it('reconnect lỗi -> KHÔNG lộ nguyên văn lỗi driver (host/user DB) ra response công khai', async () => {
    const ds = failingDs(new Error("Access denied for user 'avnadmin'@'10.0.0.5' (using password: YES) mysql-secret.aivencloud.com"));
    const ctl = new KeepAliveController(ds);
    const res: any = await ctl.ping({ method: 'GET' } as any);
    expect(res.status).toBe('error');
    expect(JSON.stringify(res)).not.toMatch(/avnadmin|aivencloud|10\.0\.0\.5|Access denied/);
  });
});
