import { PeriodicTaskBulkNotifyService } from './periodic-task-bulk-notify.service';

describe('PeriodicTaskBulkNotifyService (đợt quá hạn / tự khoá gộp theo người nhận)', () => {
  const tasks = [
    { id: 1, title: 'A', primaryAssigneeId: 10 },
    { id: 2, title: 'B', primaryAssigneeId: 10 },
    { id: 3, title: 'C', primaryAssigneeId: 20 },
  ];
  let taskRepo: { find: jest.Mock };
  let secRepo: { find: jest.Mock };
  let notifications: { isEnabled: jest.Mock; enrichRecipients: jest.Mock; emitNow: jest.Mock; findEmittedEntityIds: jest.Mock };
  let svc: PeriodicTaskBulkNotifyService;

  beforeEach(() => {
    taskRepo = { find: jest.fn().mockResolvedValue(tasks) };
    secRepo = { find: jest.fn().mockResolvedValue([{ taskId: 3, userId: 10 }]) };
    notifications = {
      isEnabled: jest.fn().mockReturnValue(true),
      // người giám sát 99 giám sát mọi Task; 20 (phụ trách Task C) cũng giám sát Task A
      enrichRecipients: jest.fn(async (i: { entity: { id: number }; recipients: object }) => ({
        ...i.recipients,
        task: { ...(i.recipients as { task: object }).task, supervisorIds: i.entity.id === 1 ? [99, 20] : [99] },
      })),
      emitNow: jest.fn().mockResolvedValue(undefined),
      findEmittedEntityIds: jest.fn().mockResolvedValue(new Set<number>()),
    };
    svc = new PeriodicTaskBulkNotifyService(taskRepo as never, secRepo as never, notifications as never);
  });

  const calls = () => notifications.emitNow.mock.calls.map((c) => c[0]);

  it('mỗi người 1 thông báo: việc của mình gộp "N công việc"; phần giám sát tách riêng; không trùng Task đã là phụ trách', async () => {
    const r = await svc.notifyGrouped('task.overdue', [1, 2, 3], '2026-12-07');
    const byKey = new Map(calls().map((c) => [`${c.recipients.task.primaryAssigneeId ?? 'sup:' + c.recipients.task.supervisorIds}`, c]));
    // 10: phụ trách A, B (chính) + C (phụ) -> 1 thông báo 3 công việc, mở trang danh sách
    expect(byKey.get('10')).toMatchObject({ type: 'task.overdue', actorId: null, count: 3, entity: { type: 'periodic_task', id: null }, skipEnrichment: true });
    expect(byKey.get('10').params).toEqual({ auto: true, entityIds: [1, 2, 3] });
    // 20: phụ trách C -> 1 công việc, mở thẳng Task; còn giám sát A -> thông báo giám sát riêng
    expect(byKey.get('20')).toMatchObject({ count: 1, entity: { id: 3 }, entityName: 'C', params: { auto: true } });
    expect(byKey.get('sup:20')).toMatchObject({ count: 1, entity: { id: 1 } });
    // 99: giám sát cả 3
    expect(byKey.get('sup:99')).toMatchObject({ count: 3, entity: { id: null } });
    expect(r.recipients).toBe(4);
    expect(calls()).toHaveLength(4);
  });

  it('khoá chống trùng gồm ngày + vai trò + người + tập Task (chạy lại cùng tập không gửi lại, tập khác vẫn gửi)', async () => {
    await svc.notifyGrouped('task.locked', [1, 2, 3], '2026-12-07');
    const first = calls().map((c) => c.dedupeSuffix);
    notifications.emitNow.mockClear();
    await svc.notifyGrouped('task.locked', [3, 2, 1], '2026-12-07');
    expect(calls().map((c) => c.dedupeSuffix)).toEqual(first);
    expect(first.every((k) => /^2026-12-07:(own|sup):\d+:[0-9a-f]{12}$/.test(k))).toBe(true);
    expect(Math.max(...first.map((k) => k.length))).toBeLessThan(60);
  });

  it('tắt thông báo / không có Task -> không làm gì; lỗi -> không throw', async () => {
    notifications.isEnabled.mockReturnValue(false);
    expect(await svc.notifyGrouped('task.overdue', [1], 'd')).toEqual({ recipients: 0 });
    notifications.isEnabled.mockReturnValue(true);
    expect(await svc.notifyGrouped('task.overdue', [], 'd')).toEqual({ recipients: 0 });
    taskRepo.find.mockRejectedValue(new Error('db'));
    await expect(svc.notifyGrouped('task.overdue', [1], 'd')).resolves.toEqual({ recipients: 0 });
    expect(notifications.emitNow).not.toHaveBeenCalled();
  });

  it('notifyEach (khôi phục): mỗi Task 1 thông báo tới phụ trách chính + phụ, người giám sát do bộ bổ sung lo', async () => {
    taskRepo.find.mockResolvedValueOnce([tasks[2]]);
    await svc.notifyEach('task.restored', [3], 5);
    expect(calls()).toEqual([
      expect.objectContaining({
        type: 'task.restored',
        actorId: 5,
        entity: { type: 'periodic_task', id: 3 },
        recipients: { task: { primaryAssigneeId: 20, secondaryAssigneeIds: [10] } },
      }),
    ]);
    expect(calls()[0].skipEnrichment).toBeUndefined();
  });

  it('notifyDeadlinePassed: mỗi Task 1 thông báo kèm ngày hạn; đã báo kỳ hạn này rồi thì bỏ qua', async () => {
    notifications.findEmittedEntityIds.mockImplementation(async (_t: string, _e: string, ids: number[], suffix: string) =>
      suffix === 'passed:2026-12-04' ? new Set([1]) : new Set(),
    );
    taskRepo.find.mockResolvedValueOnce([tasks[1], tasks[2]]);
    const sent = await svc.notifyDeadlinePassed([
      { id: 1, periodEnd: '2026-12-04' },
      { id: 2, periodEnd: '2026-12-04' },
      { id: 3, periodEnd: '2026-12-05' },
    ]);
    expect(sent).toBe(2);
    expect(calls()).toEqual([
      expect.objectContaining({ type: 'task.deadline_passed', actorId: null, entity: { type: 'periodic_task', id: 2 }, params: { deadline: '04/12/2026' }, dedupeSuffix: 'passed:2026-12-04' }),
      expect.objectContaining({ entity: { type: 'periodic_task', id: 3 }, params: { deadline: '05/12/2026' }, recipients: { task: { primaryAssigneeId: 20, secondaryAssigneeIds: [10] } } }),
    ]);
    // người giám sát được bổ sung bình thường (không skipEnrichment)
    expect(calls().every((c) => c.skipEnrichment === undefined)).toBe(true);
  });
});
