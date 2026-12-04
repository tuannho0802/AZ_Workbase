import { HttpException, NotFoundException } from '@nestjs/common';
import { PUSH_FAIL_LIMIT, PushDispatchService } from './push-dispatch.service';

const item = (userId: number, extra = {}) => ({
  userId,
  eventType: 'task.assigned',
  category: 'task',
  entityType: 'periodic_task',
  entityId: 7,
  title: 'Bạn được giao "Báo cáo"',
  ...extra,
});
const sub = (id: number, userId: number, extra = {}) => ({
  id,
  userId,
  endpoint: `e${id}`,
  p256dh: 'p',
  auth: 'a',
  failCount: 0,
  isActive: true,
  ...extra,
});

function setup({
  subs = [] as unknown[],
  settings = [] as unknown[],
  configured = true,
  result = { ok: true } as unknown,
} = {}) {
  const subRepo = {
    find: jest.fn().mockResolvedValue(subs),
    update: jest.fn(),
    delete: jest.fn(),
  };
  const settingRepo = { find: jest.fn().mockResolvedValue(settings) };
  const sender = {
    isConfigured: () => configured,
    send: jest.fn().mockResolvedValue(result),
  };
  const notifications = { registerDeliveryListener: jest.fn() };
  const svc = new PushDispatchService(
    subRepo as never,
    settingRepo as never,
    sender as never,
    notifications as never,
  );
  return { svc, subRepo, settingRepo, sender, notifications };
}

describe('PushDispatchService', () => {
  it('đăng ký làm kênh giao thêm lúc khởi động', () => {
    const { svc, notifications } = setup();
    svc.onModuleInit();
    expect(notifications.registerDeliveryListener).toHaveBeenCalledWith(
      expect.any(Function),
    );
  });

  it('chưa cấu hình VAPID / không ai có thiết bị -> không gửi', async () => {
    const a = setup({ configured: false });
    await a.svc.dispatch([item(1)]);
    expect(a.subRepo.find).not.toHaveBeenCalled();
    const b = setup();
    await b.svc.dispatch([item(1)]);
    expect(b.settingRepo.find).not.toHaveBeenCalled();
    expect(b.sender.send).not.toHaveBeenCalled();
  });

  it('gửi tới mọi thiết bị đang bật của đúng người nhận; công tắc tổng tắt -> bỏ qua', async () => {
    const { svc, sender, subRepo } = setup({
      subs: [sub(1, 1), sub(2, 1), sub(3, 2)],
      settings: [{ userId: 2, enabled: false }],
    });
    await svc.dispatch([item(1), item(2)]);
    expect(subRepo.find).toHaveBeenCalledWith({
      where: expect.objectContaining({ isActive: true }),
    });
    expect(sender.send.mock.calls.map((c) => c[0].id).sort()).toEqual([1, 2]);
    const [, payload, opts] = sender.send.mock.calls[0];
    expect(payload).toEqual(
      expect.objectContaining({
        title: 'AZWorkbase · Công việc',
        url: '/cong-viec-dinh-ky?focus=7',
      }),
    );
    expect(opts).toEqual(
      expect.objectContaining({ urgency: 'normal', topic: expect.any(String) }),
    );
    expect(subRepo.update).toHaveBeenCalledWith(
      { id: 1 },
      expect.objectContaining({
        failCount: 0,
        lastSuccessAt: expect.any(Date),
      }),
    );
  });

  it('quan trọng -> urgency high; content_mode compact -> tóm gọn', async () => {
    const { svc, sender } = setup({
      subs: [sub(1, 1)],
      settings: [{ userId: 1, enabled: true, contentMode: 'compact' }],
    });
    await svc.dispatch([item(1, { important: true })]);
    const [, payload, opts] = sender.send.mock.calls[0];
    expect(opts.urgency).toBe('high');
    expect(payload.body).not.toContain('Báo cáo');
  });

  it('404/410 -> xoá thiết bị', async () => {
    const { svc, subRepo } = setup({
      subs: [sub(1, 1)],
      result: { ok: false, gone: true, status: 410, message: 'Gone' },
    });
    await svc.dispatch([item(1)]);
    expect(subRepo.delete).toHaveBeenCalledWith({ id: 1 });
  });

  it('lỗi khác -> tăng fail_count; tới ngưỡng -> xoá', async () => {
    const fail = { ok: false, gone: false, status: 500, message: 'x' };
    const a = setup({ subs: [sub(1, 1, { failCount: 2 })], result: fail });
    await a.svc.dispatch([item(1)]);
    expect(a.subRepo.update).toHaveBeenCalledWith({ id: 1 }, { failCount: 3 });
    const b = setup({
      subs: [sub(1, 1, { failCount: PUSH_FAIL_LIMIT - 1 })],
      result: fail,
    });
    await b.svc.dispatch([item(1)]);
    expect(b.subRepo.delete).toHaveBeenCalledWith({ id: 1 });
  });

  it('sender throw -> không lan lỗi', async () => {
    const { svc, sender } = setup({ subs: [sub(1, 1)] });
    sender.send.mockRejectedValue(new Error('boom'));
    await expect(svc.dispatch([item(1)])).resolves.toBeUndefined();
  });

  it('sendTest: không có thiết bị -> 404; giới hạn 5 lần / 10 phút', async () => {
    const empty = setup();
    await expect(empty.svc.sendTest(1)).rejects.toBeInstanceOf(
      NotFoundException,
    );
    const { svc, sender, subRepo } = setup({ subs: [sub(1, 1)] });
    for (let i = 0; i < 5; i++)
      await expect(svc.sendTest(1)).resolves.toEqual({ sent: 1, failed: 0 });
    await expect(svc.sendTest(1)).rejects.toBeInstanceOf(HttpException);
    expect(sender.send).toHaveBeenCalledTimes(5);
    await svc.sendTest(2, 9).catch(() => undefined);
    expect(subRepo.find).toHaveBeenLastCalledWith({
      where: { id: 9, userId: 2 },
    });
  });
});
