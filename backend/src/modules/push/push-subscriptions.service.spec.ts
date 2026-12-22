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
  const perms = {
    checkerFor: jest.fn(async () => (p: string) => p === 'customers.view'),
  };
  const svc = new PushSubscriptionsService(
    subRepo as never,
    settingRepo as never,
    sender as never,
    perms as never,
  );
  return { svc, subRepo, settingRepo };
}

describe('PushSubscriptionsService', () => {
  it('config: mặc định + Module theo quyền (không lộ tên quyền)', async () => {
    const { svc } = setup(false);
    const c = await svc.getConfig(1);
    expect(c).toEqual(expect.objectContaining({ available: false, vapidPublicKey: null, devices: [] }));
    expect(c.settings).toEqual(
      expect.objectContaining({ enabled: true, disabledKeys: [], quietEnabled: false, quietStart: '22:00', quietEnd: '07:00', catchupMode: 'summary', quietUntil: null }),
    );
    expect(c.modules.map((m) => m.key)).toEqual(['customer', 'manual']);
    expect(c.modules[0]).not.toHaveProperty('permission');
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

  // [AUDIT C-PUSH-1] 2 request đăng ký CÙNG endpoint song song (mở app + trang Cài đặt cùng "làm mới thiết bị"): cả 2
  // thấy chưa có -> cùng INSERT -> request sau dính UNIQUE endpoint_hash -> 500. Giờ: chạy lại 1 lần theo nhánh cập nhật.
  it('[C-PUSH-1] register song song cùng endpoint: INSERT dính ER_DUP_ENTRY -> cập nhật dòng vừa được tạo, không 500', async () => {
    const { svc, subRepo } = setup();
    const winner = {
      id: 9,
      userId: 5,
      endpointHash: hashEndpoint(EP),
      deviceLabel: 'Chrome · Windows',
      platform: 'windows',
      isActive: true,
      failCount: 0,
      createdAt: new Date(),
      lastSeenAt: new Date(),
      lastSuccessAt: null,
    };
    subRepo.findOne.mockResolvedValueOnce(null).mockResolvedValueOnce(winner);
    const dup = Object.assign(new Error("Duplicate entry 'x' for key 'endpoint_hash'"), {
      driverError: { code: 'ER_DUP_ENTRY' },
    });
    subRepo.save.mockRejectedValueOnce(dup);

    const r = await svc.register(5, { endpoint: EP, keys: KEYS }, UA);

    expect(r.id).toBe(9);
    expect(subRepo.findOne).toHaveBeenCalledTimes(2);
    expect(subRepo.save).toHaveBeenCalledTimes(2);
    expect(subRepo.save).toHaveBeenLastCalledWith(expect.objectContaining({ id: 9, userId: 5, p256dh: KEYS.p256dh }));
  });

  it('[C-PUSH-1] lỗi DB khác khi đăng ký -> vẫn ném ra (không nuốt, không thử lại)', async () => {
    const { svc, subRepo } = setup();
    subRepo.save.mockRejectedValueOnce(new Error('db down'));
    await expect(svc.register(5, { endpoint: EP, keys: KEYS }, UA)).rejects.toThrow('db down');
    expect(subRepo.save).toHaveBeenCalledTimes(1);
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

  it('updateSettings: lọc khoá lạ, sắp xếp thứ, bật giờ yên lặng thì đặt mốc gửi bù', async () => {
    const { svc, settingRepo } = setup();
    await svc.updateSettings(5, {
      disabledKeys: ['task.locked', 'hack', 'module:task'],
      quietEnabled: true,
      quietStart: '21:30',
      quietEnd: '06:00',
      quietDays: [5, 1, 1],
      timezone: 'Asia/Tokyo',
      catchupMode: 'each',
      quietAllowManual: true,
    });
    expect(settingRepo.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 5,
        disabledKeys: ['task.locked', 'module:task'],
        quietEnabled: true,
        quietStart: '21:30',
        quietEnd: '06:00',
        quietDays: [1, 5],
        timezone: 'Asia/Tokyo',
        catchupMode: 'each',
        quietAllowManual: true,
        lastCatchupAt: expect.any(Date),
      }),
      ['userId'],
    );
  });

  it('updateSettings: múi giờ sai / giờ bắt đầu = kết thúc -> 400', async () => {
    const { svc, settingRepo } = setup();
    await expect(svc.updateSettings(5, { timezone: 'Mars/Base' })).rejects.toBeInstanceOf(BadRequestException);
    await expect(svc.updateSettings(5, { quietStart: '07:00' })).rejects.toBeInstanceOf(BadRequestException); // kết thúc mặc định 07:00
    expect(settingRepo.upsert).not.toHaveBeenCalled();
  });

  it('getSettings: đang trong giờ yên lặng -> quietUntil; JSON dạng chuỗi', async () => {
    const { svc, settingRepo } = setup();
    settingRepo.findOne.mockResolvedValue({
      userId: 5,
      enabled: true,
      quietEnabled: true,
      quietStart: '22:00',
      quietEnd: '07:00',
      timezone: 'Asia/Ho_Chi_Minh',
      quietDays: '[]',
      disabledKeys: '["task.locked"]',
    });
    const r = await svc.getSettings(5, Date.parse('2026-12-04T23:00:00+07:00'));
    expect(r.quietUntil).toBe(new Date(Date.parse('2026-12-05T07:00:00+07:00')).toISOString());
    expect(r.quietDays).toEqual([]);
    expect(r.disabledKeys).toEqual(['task.locked']);
  });

  it('config: module "Giám sát Công việc" chỉ hiện khi người dùng đang là người giám sát', async () => {
    const make = (count: number) => {
      const subRepo = { find: jest.fn().mockResolvedValue([]) };
      const settingRepo = { findOne: jest.fn().mockResolvedValue(null) };
      const sender = { isConfigured: () => true, getPublicKey: () => 'PUB' };
      const perms = { checkerFor: jest.fn(async () => () => true) };
      const supervisorRepo = { count: jest.fn().mockResolvedValue(count) };
      return new PushSubscriptionsService(subRepo as never, settingRepo as never, sender as never, perms as never, supervisorRepo as never);
    };
    expect((await make(0).getConfig(1)).modules.map((m) => m.key)).not.toContain('supervisor');
    expect((await make(1).getConfig(1)).modules.map((m) => m.key)).toContain('supervisor');
  });
});
