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
  can = ((_uid: number, _perm: string) => true) as (uid: number, perm: string) => boolean,
  notifications: notifRows = [] as unknown[],
  claim = 1,
} = {}) {
  const qb = {
    update: jest.fn().mockReturnThis(),
    set: jest.fn().mockReturnThis(),
    where: jest.fn().mockReturnThis(),
    andWhere: jest.fn().mockReturnThis(),
    execute: jest.fn().mockResolvedValue({ affected: claim }),
  };
  const subRepo = {
    find: jest.fn().mockResolvedValue(subs),
    update: jest.fn(),
    delete: jest.fn(),
  };
  const settingRepo = { find: jest.fn().mockResolvedValue(settings), createQueryBuilder: jest.fn(() => qb) };
  const notificationRepo = { find: jest.fn().mockResolvedValue(notifRows) };
  const sender = { isConfigured: () => configured, send: jest.fn().mockResolvedValue(result) };
  const notifications = { registerDeliveryListener: jest.fn() };
  const perms = {
    checkersFor: jest.fn(async (ids: number[]) => new Map(ids.map((id) => [id, (p: string) => can(id, p)]))),
  };
  const svc = new PushDispatchService(
    subRepo as never,
    settingRepo as never,
    notificationRepo as never,
    sender as never,
    notifications as never,
    perms as never,
  );
  return { svc, subRepo, settingRepo, notificationRepo, sender, notifications, perms, qb };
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

const VN = (iso: string) => Date.parse(`${iso}+07:00`);
const quiet = (userId: number, extra = {}) => ({
  userId,
  enabled: true,
  contentMode: 'detailed',
  disabledKeys: [],
  quietEnabled: true,
  quietStart: '22:00',
  quietEnd: '07:00',
  quietDays: null,
  quietAllowManual: false,
  timezone: 'Asia/Ho_Chi_Minh',
  catchupMode: 'summary',
  lastCatchupAt: null,
  ...extra,
});

describe('PushDispatchService - GĐ 3 (loại theo Module)', () => {
  it('khoá đang tắt / cả Module tắt -> không đẩy', async () => {
    const { svc, sender } = setup({
      subs: [sub(1, 1), sub(2, 2)],
      settings: [
        { userId: 1, enabled: true, disabledKeys: ['task.assigned', 'task.locked'] },
        { userId: 2, enabled: true, disabledKeys: '["module:task"]' }, // MariaDB trả JSON dạng chuỗi
      ],
    });
    await svc.dispatch([item(1, { eventType: 'task.locked' }), item(2, { eventType: 'task.locked' })]);
    expect(sender.send).not.toHaveBeenCalled();
    await svc.dispatch([item(1, { eventType: 'task.status_changed' })]);
    expect(sender.send).toHaveBeenCalledTimes(1);
  });

  it('checklist: tắt riêng "Tick" vẫn nhận "Thêm"', async () => {
    const { svc, sender } = setup({ subs: [sub(1, 1)], settings: [{ userId: 1, enabled: true, disabledKeys: ['task.checklist.checked'] }] });
    await svc.dispatch([item(1, { eventType: 'task.checklist_changed', pushKey: 'task.checklist.checked' })]);
    expect(sender.send).not.toHaveBeenCalled();
    await svc.dispatch([item(1, { eventType: 'task.checklist_changed', pushKey: 'task.checklist.added' })]);
    expect(sender.send).toHaveBeenCalledTimes(1);
  });

  it('mất quyền xem Module -> không đẩy; thông báo từ quản lý không cần quyền', async () => {
    const { svc, sender } = setup({ subs: [sub(1, 1)], can: () => false });
    await svc.dispatch([item(1), item(1, { eventType: 'customer.updated', category: 'customer', entityType: 'customer' })]);
    expect(sender.send).not.toHaveBeenCalled();
    await svc.dispatch([item(1, { eventType: 'manual.broadcast', category: 'manual', entityType: null, entityId: null })]);
    expect(sender.send).toHaveBeenCalledTimes(1);
  });
});

describe('PushDispatchService - Người giám sát (module "Giám sát Công việc" riêng)', () => {
  it('tắt riêng phần giám sát: vẫn nhận việc của mình, không nhận thông báo giám sát', async () => {
    const { svc, sender } = setup({ subs: [sub(1, 1)], settings: [{ userId: 1, enabled: true, disabledKeys: ['module:supervisor'] }] });
    await svc.dispatch([
      item(1, { eventType: 'task.status_changed', relation: 'TASK_SUPERVISOR', title: '[Giám sát] X' }),
      item(1, { eventType: 'task.status_changed', relation: 'TASK_PRIMARY_ASSIGNEE', title: 'Việc của tôi' }),
    ]);
    expect(sender.send.mock.calls.map((c) => c[1].body)).toEqual(['Việc của tôi']);
  });

  it('tắt "Đổi trạng thái" của Công việc KHÔNG tắt phần giám sát (2 công tắc độc lập)', async () => {
    const { svc, sender } = setup({ subs: [sub(1, 1)], settings: [{ userId: 1, enabled: true, disabledKeys: ['task.status_changed'] }] });
    await svc.dispatch([item(1, { eventType: 'task.status_changed', relation: 'TASK_SUPERVISOR', title: '[Giám sát] X' })]);
    expect(sender.send).toHaveBeenCalledTimes(1);
  });
});

describe('PushDispatchService - GĐ 4 (giờ yên lặng + gửi bù)', () => {
  it('đang giờ yên lặng -> giữ lại (không đẩy, không gửi bù)', async () => {
    const { svc, sender, notificationRepo } = setup({ subs: [sub(1, 1)], settings: [quiet(1)] });
    await svc.dispatch([item(1)], VN('2026-12-04T23:00:00'));
    expect(sender.send).not.toHaveBeenCalled();
    expect(notificationRepo.find).not.toHaveBeenCalled();
  });

  it('giờ yên lặng + cho phép thông báo từ quản lý -> vẫn đẩy broadcast, còn lại giữ', async () => {
    const { svc, sender } = setup({ subs: [sub(1, 1)], settings: [quiet(1, { quietAllowManual: true })] });
    await svc.dispatch(
      [item(1), item(1, { eventType: 'manual.broadcast', category: 'manual', entityType: null, entityId: null, title: 'Sếp: Họp' })],
      VN('2026-12-04T23:00:00'),
    );
    expect(sender.send).toHaveBeenCalledTimes(1);
    expect(sender.send.mock.calls[0][1].body).toBe('Sếp: Họp');
  });

  it('thông báo đầu tiên sau giờ yên lặng -> gửi bù (tóm tắt) TRƯỚC rồi mới đẩy thông báo mới', async () => {
    const rows = [
      { eventType: 'task.updated', category: 'task', entityType: 'periodic_task', entityId: 3, title: 'A', params: null, occurrences: 1 },
      { eventType: 'customer.updated', category: 'customer', entityType: 'customer', entityId: 4, title: 'B', params: null, occurrences: 1 },
      { eventType: 'task.locked', category: 'task', entityType: 'periodic_task', entityId: 5, title: 'C (đang tắt)', params: null, occurrences: 1 },
    ];
    const { svc, sender, qb, notificationRepo } = setup({
      subs: [sub(1, 1)],
      settings: [quiet(1, { disabledKeys: ['task.locked'] })],
      notifications: rows,
    });
    await svc.dispatch([item(1, { title: 'Mới' })], VN('2026-12-05T08:00:00'));
    expect(qb.execute).toHaveBeenCalled();
    expect(notificationRepo.find).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ recipientId: 1, isRead: false }) }));
    const bodies = sender.send.mock.calls.map((c) => c[1].body);
    expect(bodies).toEqual(['Trong giờ yên lặng bạn có 2 thông báo mới: Công việc 1 · Khách hàng 1', 'Mới']);
  });

  // [AUDIT C-PUSH-2] Thông báo GỘP: dòng "cập nhật KH #4" tạo lúc 23:00 (trong giờ yên lặng), 08:00 có thêm 1 lần cập
  // nhật -> gộp vào CHÍNH dòng đó (created_at vẫn 23:00, chưa đọc) + đẩy trực tiếp. Trước đây lượt gửi bù chạy cùng lúc
  // cũng đếm/đẩy lại dòng này -> người dùng nhận 2 lần cho cùng 1 thông báo.
  it('[C-PUSH-2] gửi bù kích hoạt bởi thông báo trực tiếp -> KHÔNG đẩy lại chính thông báo đó trong gửi bù', async () => {
    const rows = [
      { eventType: 'task.updated', category: 'task', entityType: 'periodic_task', entityId: 3, title: 'A', params: null, occurrences: 1 },
      { eventType: 'customer.updated', category: 'customer', entityType: 'customer', entityId: 4, title: 'B (đã gộp)', params: null, occurrences: 2 },
    ];
    const { svc, sender } = setup({ subs: [sub(1, 1)], settings: [quiet(1)], notifications: rows });
    await svc.dispatch(
      [item(1, { eventType: 'customer.updated', category: 'customer', entityType: 'customer', entityId: 4, title: 'B mới' })],
      VN('2026-12-05T08:00:00'),
    );
    const bodies = sender.send.mock.calls.map((c) => c[1].body);
    expect(bodies).toEqual(['Trong giờ yên lặng bạn có 1 thông báo mới: Công việc 1', 'B mới']);
  });

  it('[C-PUSH-2] mọi mục gửi bù trùng thông báo trực tiếp -> chỉ đẩy trực tiếp, không có tin gửi bù rỗng', async () => {
    const rows = [
      { eventType: 'customer.updated', category: 'customer', entityType: 'customer', entityId: 4, title: 'B', params: null, occurrences: 2 },
    ];
    const { svc, sender } = setup({ subs: [sub(1, 1)], settings: [quiet(1, { catchupMode: 'each' })], notifications: rows });
    await svc.dispatch(
      [item(1, { eventType: 'customer.updated', category: 'customer', entityType: 'customer', entityId: 4, title: 'B mới' })],
      VN('2026-12-05T08:00:00'),
    );
    expect(sender.send.mock.calls.map((c) => c[1].body)).toEqual(['B mới']);
  });

  it('đã gửi bù khoảng này rồi -> không gửi lại', async () => {
    const { svc, sender, qb } = setup({
      subs: [sub(1, 1)],
      settings: [quiet(1, { lastCatchupAt: new Date(VN('2026-12-05T07:10:00')) })],
    });
    await svc.dispatch([item(1, { title: 'Mới' })], VN('2026-12-05T08:00:00'));
    expect(qb.execute).not.toHaveBeenCalled();
    expect(sender.send.mock.calls.map((c) => c[1].body)).toEqual(['Mới']);
  });

  it('runCatchupDue: chỉ người đến hạn; tiến trình khác đã giành lượt -> không gửi', async () => {
    const rows = [{ eventType: 'task.updated', category: 'task', entityType: 'periodic_task', entityId: 3, title: 'A', params: null, occurrences: 1 }];
    const a = setup({ subs: [sub(1, 1)], settings: [quiet(1), quiet(2, { quietEnd: '09:00' })], notifications: rows });
    await expect(a.svc.runCatchupDue(VN('2026-12-05T07:20:00'))).resolves.toEqual({ checked: 2, sent: 1 });
    expect(a.perms.checkersFor).toHaveBeenCalledWith([1]); // người 2 còn đang yên lặng
    const b = setup({ subs: [sub(1, 1)], settings: [quiet(1)], notifications: rows, claim: 0 });
    await expect(b.svc.runCatchupDue(VN('2026-12-05T07:20:00'))).resolves.toEqual({ checked: 1, sent: 0 });
    expect(b.sender.send).not.toHaveBeenCalled();
  });

  it('gửi bù kiểu "off" -> chỉ đánh dấu, không gửi; không có gì chưa đọc -> không gửi', async () => {
    const a = setup({ subs: [sub(1, 1)], settings: [quiet(1, { catchupMode: 'off' })] });
    await a.svc.runCatchupDue(VN('2026-12-05T07:20:00'));
    expect(a.qb.execute).toHaveBeenCalled();
    expect(a.notificationRepo.find).not.toHaveBeenCalled();
    const b = setup({ subs: [sub(1, 1)], settings: [quiet(1)] });
    await b.svc.runCatchupDue(VN('2026-12-05T07:20:00'));
    expect(b.sender.send).not.toHaveBeenCalled();
  });

  it('gửi bù checklist gộp nhiều lần: còn khoá checklist nào bật là tính', async () => {
    const rows = [
      { eventType: 'task.checklist_changed', category: 'task', entityType: 'periodic_task', entityId: 3, title: 'X', params: '{"pushKey":"task.checklist.checked"}', occurrences: 1 },
      { eventType: 'task.checklist_changed', category: 'task', entityType: 'periodic_task', entityId: 4, title: 'Y', params: { pushKey: 'task.checklist.checked' }, occurrences: 3 },
    ];
    const { svc, sender } = setup({ subs: [sub(1, 1)], settings: [quiet(1, { disabledKeys: ['task.checklist.checked'] })], notifications: rows });
    await svc.runCatchupDue(VN('2026-12-05T07:20:00'));
    expect(sender.send.mock.calls[0][1].body).toBe('Trong giờ yên lặng bạn có 1 thông báo mới: Công việc 1');
  });
});

describe('PushDispatchService - GĐ 5 (badge)', () => {
  it('gắn số chưa đọc theo từng người (1 truy vấn gộp)', async () => {
    const { svc, sender, notificationRepo } = setup({ subs: [sub(1, 1), sub(2, 2)] });
    (notificationRepo as any).query = jest.fn().mockResolvedValue([{ userId: '1', n: '7' }]);
    await svc.dispatch([item(1), item(2)]);
    expect((notificationRepo as any).query).toHaveBeenCalledTimes(1);
    expect((notificationRepo as any).query.mock.calls[0][1]).toEqual([[1, 2]]);
    const badgeOf = (id: number) => sender.send.mock.calls.find((c) => c[0].id === id)[1].badge;
    expect(badgeOf(1)).toBe(7);
    expect(badgeOf(2)).toBe(0);
  });

  it('đếm lỗi -> vẫn đẩy, không có badge', async () => {
    const { svc, sender, notificationRepo } = setup({ subs: [sub(1, 1)] });
    (notificationRepo as any).query = jest.fn().mockRejectedValue(new Error('db'));
    await svc.dispatch([item(1)]);
    expect(sender.send).toHaveBeenCalledTimes(1);
    expect(sender.send.mock.calls[0][1]).not.toHaveProperty('badge');
  });
});
