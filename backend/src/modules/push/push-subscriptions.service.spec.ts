import { BadRequestException, NotFoundException } from '@nestjs/common';
import {
  MAX_PUSH_DEVICES,
  PushSubscriptionsService,
} from './push-subscriptions.service';
import { hashEndpoint } from './push-endpoint';

const EP = 'https://fcm.googleapis.com/fcm/send/abc';
const KEYS = { p256dh: 'B'.repeat(87), auth: 'a'.repeat(22) };
const UA = 'Mozilla/5.0 (Windows NT 10.0) Chrome/124.0 Safari/537.36';

function setup(configured = true) {
  const subRepo = {
    find: jest.fn().mockResolvedValue([]),
    findOne: jest.fn().mockResolvedValue(null),
    count: jest.fn().mockResolvedValue(0),
    delete: jest.fn().mockResolvedValue({ affected: 1 }),
    save: jest.fn(async (x) => ({
      id: 1,
      createdAt: new Date(),
      lastSuccessAt: null,
      ...x,
    })),
    create: jest.fn((x) => x),
  };
  const settingRepo = {
    findOne: jest.fn().mockResolvedValue(null),
    upsert: jest.fn(),
  };
  const sender = {
    isConfigured: () => configured,
    getPublicKey: () => (configured ? 'PUB' : null),
  };
  const svc = new PushSubscriptionsService(
    subRepo as never,
    settingRepo as never,
    sender as never,
  );
  return { svc, subRepo, settingRepo };
}

describe('PushSubscriptionsService', () => {
  it('config: mặc định enabled, available theo VAPID', async () => {
    const { svc } = setup(false);
    await expect(svc.getConfig(1)).resolves.toEqual({
      available: false,
      vapidPublicKey: null,
      settings: { enabled: true },
      devices: [],
    });
  });

  it('register: chưa cấu hình VAPID -> 400', async () => {
    const { svc } = setup(false);
    await expect(
      svc.register(1, { endpoint: EP, keys: KEYS }, UA),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('register: endpoint lạ / khoá sai -> 400', async () => {
    const { svc } = setup();
    await expect(
      svc.register(1, { endpoint: 'https://evil.com/x', keys: KEYS }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      svc.register(1, { endpoint: EP, keys: { p256dh: 'x', auth: 'y' } }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('register mới: lưu hash + tên đoán từ UA', async () => {
    const { svc, subRepo } = setup();
    const r = await svc.register(5, { endpoint: EP, keys: KEYS }, UA);
    expect(subRepo.save).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 5,
        endpointHash: hashEndpoint(EP),
        platform: 'windows',
        deviceLabel: 'Chrome · Windows',
      }),
    );
    expect(r.deviceLabel).toBe('Chrome · Windows');
    expect(r).not.toHaveProperty('endpoint');
  });

  it('register cùng endpoint: cập nhật, không tạo mới, giữ tên tự đặt', async () => {
    const { svc, subRepo } = setup();
    subRepo.findOne.mockResolvedValue({
      id: 9,
      userId: 5,
      deviceLabel: 'Máy công ty',
      isActive: false,
      failCount: 3,
    });
    await svc.register(5, { endpoint: EP, keys: KEYS }, UA);
    expect(subRepo.create).not.toHaveBeenCalled();
    expect(subRepo.save).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 9,
        deviceLabel: 'Máy công ty',
        isActive: false,
        failCount: 0,
      }),
    );
  });

  it('register endpoint của người khác (máy dùng chung): chuyển chủ + bật lại + đổi tên', async () => {
    const { svc, subRepo } = setup();
    subRepo.findOne.mockResolvedValue({
      id: 9,
      userId: 2,
      deviceLabel: 'Máy của B',
      isActive: false,
      failCount: 0,
    });
    await svc.register(5, { endpoint: EP, keys: KEYS }, UA);
    expect(subRepo.save).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 9,
        userId: 5,
        isActive: true,
        deviceLabel: 'Chrome · Windows',
      }),
    );
  });

  it(`register thiết bị thứ ${MAX_PUSH_DEVICES + 1}: xoá thiết bị lâu không dùng nhất`, async () => {
    const { svc, subRepo } = setup();
    subRepo.count.mockResolvedValue(MAX_PUSH_DEVICES);
    subRepo.find.mockResolvedValue([{ id: 3 }]);
    await svc.register(5, { endpoint: EP, keys: KEYS }, UA);
    expect(subRepo.find).toHaveBeenCalledWith(
      expect.objectContaining({ where: { userId: 5 }, take: 1 }),
    );
    expect(subRepo.delete).toHaveBeenCalledWith([3]);
  });

  it('update / remove chỉ trên thiết bị của chính mình (IDOR -> 404)', async () => {
    const { svc, subRepo } = setup();
    await expect(svc.update(5, 9, { isActive: false })).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(subRepo.findOne).toHaveBeenCalledWith({
      where: { id: 9, userId: 5 },
    });
    subRepo.delete.mockResolvedValue({ affected: 0 });
    await expect(svc.remove(5, 9)).rejects.toBeInstanceOf(NotFoundException);
    expect(subRepo.delete).toHaveBeenCalledWith({ id: 9, userId: 5 });
  });

  it('update: đổi tên rỗng -> 400; hợp lệ -> lưu', async () => {
    const { svc, subRepo } = setup();
    subRepo.findOne.mockResolvedValue({
      id: 9,
      userId: 5,
      deviceLabel: 'x',
      isActive: true,
    });
    await expect(
      svc.update(5, 9, { deviceLabel: '  ' }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await svc.update(5, 9, { deviceLabel: ' Laptop ', isActive: false });
    expect(subRepo.save).toHaveBeenLastCalledWith(
      expect.objectContaining({ deviceLabel: 'Laptop', isActive: false }),
    );
  });

  it('unsubscribeByEndpoint: theo hash + userId', async () => {
    const { svc, subRepo } = setup();
    await expect(svc.unsubscribeByEndpoint(5, EP)).resolves.toEqual({
      success: true,
      removed: true,
    });
    expect(subRepo.delete).toHaveBeenCalledWith({
      endpointHash: hashEndpoint(EP),
      userId: 5,
    });
  });

  it('updateSettings: upsert công tắc tổng', async () => {
    const { svc, settingRepo } = setup();
    await svc.updateSettings(5, { enabled: false });
    expect(settingRepo.upsert).toHaveBeenCalledWith(
      { userId: 5, enabled: false },
      ['userId'],
    );
  });
});
