import { HttpException } from '@nestjs/common';
import { PushCronController } from './push-cron.controller';

describe('PushCronController', () => {
  const OLD = process.env.CRON_SECRET;
  afterEach(() => {
    process.env.CRON_SECRET = OLD;
  });

  it('sai / thiếu secret -> 401; chưa cấu hình -> 503; đúng -> chạy gửi bù', async () => {
    const dispatch = { runCatchupDue: jest.fn().mockResolvedValue({ checked: 2, sent: 1 }) };
    const c = new PushCronController(dispatch as never);
    delete process.env.CRON_SECRET;
    await expect(c.catchUp('x')).rejects.toMatchObject({ status: 503 });
    process.env.CRON_SECRET = 'top-secret-value';
    await expect(c.catchUp('wrong')).rejects.toBeInstanceOf(HttpException);
    await expect(c.catchUp()).rejects.toMatchObject({ status: 401 });
    await expect(c.catchUp(undefined, 'top-secret-value')).resolves.toEqual({ checked: 2, sent: 1 });
    await expect(c.catchUp(undefined, undefined, 'Bearer top-secret-value')).resolves.toEqual({ checked: 2, sent: 1 });
    expect(dispatch.runCatchupDue).toHaveBeenCalledTimes(2);
  });
});
