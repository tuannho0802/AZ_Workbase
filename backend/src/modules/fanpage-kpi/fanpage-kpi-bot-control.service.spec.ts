import { FanpageKpiBotControlService } from './fanpage-kpi-bot-control.service';
import { BOT_STATE_KEY } from './fanpage-kpi-bot-state';

describe('FanpageKpiBotControlService.waitForJob (chờ tín hiệu)', () => {
  const make = (rows: Array<string | null>) => {
    const settingRepo = { findOne: jest.fn() };
    rows.forEach((v) =>
      settingRepo.findOne.mockResolvedValueOnce(
        v == null ? null : { key: BOT_STATE_KEY, value: v },
      ),
    );
    settingRepo.findOne.mockResolvedValue(null);
    const svc = new FanpageKpiBotControlService(
      settingRepo as never,
      {} as never,
      {} as never,
      { save: jest.fn(), create: (x: unknown) => x } as never,
    );
    const heartbeat = jest.spyOn(svc, 'heartbeat');
    return { svc, heartbeat, settingRepo };
  };
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('có yêu cầu ngay lần đầu -> trả job, không chờ', async () => {
    const { svc, heartbeat } = make([]);
    heartbeat.mockResolvedValueOnce({
      job: { id: 'j1' } as never,
      serverTime: '',
    });
    await expect(svc.waitForJob({ status: 'idle' }, 25)).resolves.toMatchObject(
      { job: { id: 'j1' } },
    );
    expect(heartbeat).toHaveBeenCalledTimes(1);
  });

  it('chưa có -> chờ, Admin bấm Quét giữa chừng -> nhận việc ngay', async () => {
    const { svc, heartbeat } = make([
      JSON.stringify({ request: null }),
      JSON.stringify({
        request: {
          id: 'r1',
          mode: 'today',
          requestedAt: new Date().toISOString(),
        },
      }),
    ]);
    heartbeat
      .mockResolvedValueOnce({ job: null, serverTime: '' })
      .mockResolvedValueOnce({ job: { id: 'r1' } as never, serverTime: '' });
    const p = svc.waitForJob({ status: 'idle' }, 25);
    await jest.advanceTimersByTimeAsync(4100);
    await expect(p).resolves.toMatchObject({ job: { id: 'r1' } });
    expect(heartbeat).toHaveBeenCalledTimes(2);
  });

  it('hết thời gian chờ mà không có việc -> job null; bot đang quét thì không chờ', async () => {
    const { svc, heartbeat } = make([]);
    heartbeat.mockResolvedValue({ job: null, serverTime: '' });
    const p = svc.waitForJob({ status: 'idle' }, 6);
    await jest.advanceTimersByTimeAsync(7000);
    await expect(p).resolves.toMatchObject({ job: null });
    const busy = await svc.waitForJob({ status: 'running' }, 25);
    expect(busy.job).toBeNull();
  });
});
