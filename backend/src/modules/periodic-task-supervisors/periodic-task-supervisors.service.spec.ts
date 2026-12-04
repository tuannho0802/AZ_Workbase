import { BadRequestException, NotFoundException } from '@nestjs/common';
import { PeriodicTaskSupervisorsService } from './periodic-task-supervisors.service';
import type { EmitInput } from '../notifications/notifications.service';

const mk = () => ({
  find: jest.fn().mockResolvedValue([]),
  findOne: jest.fn().mockResolvedValue(null),
  count: jest.fn().mockResolvedValue(0),
  create: jest.fn((d) => ({ ...d })),
  save: jest.fn(async (d) => d),
  delete: jest.fn(),
});

describe('PeriodicTaskSupervisorsService', () => {
  let repo: ReturnType<typeof mk>;
  let taskRepo: ReturnType<typeof mk>;
  let secRepo: ReturnType<typeof mk>;
  let deptRepo: ReturnType<typeof mk>;
  let userRepo: ReturnType<typeof mk>;
  const notifications = { registerRecipientEnricher: jest.fn() };
  const audit = { logActionAsync: jest.fn() };
  let s: PeriodicTaskSupervisorsService;
  const input = (over: Partial<EmitInput> = {}): EmitInput => ({
    type: 'task.status_changed',
    actorId: 9,
    entity: { type: 'periodic_task', id: 5 },
    entityName: 'TASK',
    recipients: { task: { primaryAssigneeId: 50 } },
    ...over,
  });

  beforeEach(() => {
    jest.clearAllMocks();
    [repo, taskRepo, secRepo, deptRepo, userRepo] = [mk(), mk(), mk(), mk(), mk()];
    s = new PeriodicTaskSupervisorsService(repo as never, taskRepo as never, secRepo as never, deptRepo as never, userRepo as never, notifications as never, audit as never);
  });

  it('khởi động: đăng ký bổ sung người nhận cho thông báo periodic_task', () => {
    s.onModuleInit();
    expect(notifications.registerRecipientEnricher).toHaveBeenCalledWith('periodic_task', expect.any(Function));
  });

  it('chưa có người giám sát -> trả nguyên, KHÔNG query Task', async () => {
    const ctx = await s.enrichRecipients(input());
    expect(ctx).toEqual({ task: { primaryAssigneeId: 50 } });
    expect(taskRepo.findOne).not.toHaveBeenCalled();
  });

  it('chỉ có người giám sát toàn hệ thống -> thêm vào, vẫn KHÔNG query Task; danh sách được cache', async () => {
    repo.find.mockResolvedValue([{ userId: 1, scope: 'all', departmentIds: null, watchedUserIds: null }]);
    expect((await s.enrichRecipients(input())).task?.supervisorIds).toEqual([1]);
    await s.enrichRecipients(input());
    expect(repo.find).toHaveBeenCalledTimes(1);
    expect(taskRepo.findOne).not.toHaveBeenCalled();
  });

  it('theo phòng ban / người: đọc phòng ban + phụ trách chính/phụ của Task (kể cả người vừa bị thay)', async () => {
    repo.find.mockResolvedValue([
      { userId: 2, scope: 'departments', departmentIds: [10], watchedUserIds: null },
      { userId: 3, scope: 'users', departmentIds: null, watchedUserIds: [77] },
      { userId: 4, scope: 'users', departmentIds: null, watchedUserIds: [88] },
    ]);
    taskRepo.findOne.mockResolvedValue({ id: 5, departmentId: 10, primaryAssigneeId: 50 });
    secRepo.find.mockResolvedValue([{ userId: 60 }]);
    const ctx = await s.enrichRecipients(input({ type: 'task.primary_changed', recipients: { newUserIds: [50], previousUserIds: [77] } }));
    expect(ctx.task?.supervisorIds).toEqual([2, 3]);
    expect(ctx.newUserIds).toEqual([50]); // không đụng ngữ cảnh gốc
    expect(taskRepo.findOne).toHaveBeenCalledWith(expect.objectContaining({ withDeleted: true }));
  });

  it('nhắc hạn tự động (không phải thay đổi) -> không bổ sung người giám sát', async () => {
    repo.find.mockResolvedValue([{ userId: 1, scope: 'all' }]);
    const ctx = await s.enrichRecipients(input({ type: 'task.deadline_reminder' }));
    expect(ctx.task?.supervisorIds).toBeUndefined();
    expect(repo.find).not.toHaveBeenCalled();
  });

  describe('quản lý', () => {
    beforeEach(() => {
      userRepo.findOne.mockResolvedValue({ id: 3, name: 'Giám sát', isActive: true });
      repo.find.mockResolvedValue([]);
    });

    it('phạm vi phòng ban/người phải chọn ít nhất 1; id không tồn tại -> 400; nhân viên bị khoá / không có -> lỗi', async () => {
      await expect(s.upsert(3, { scope: 'departments', departmentIds: [] }, 1)).rejects.toThrow(BadRequestException);
      await expect(s.upsert(3, { scope: 'users', userIds: [3] }, 1)).rejects.toThrow(/ít nhất 1 người/);
      deptRepo.count.mockResolvedValueOnce(1);
      await expect(s.upsert(3, { scope: 'departments', departmentIds: [1, 2] }, 1)).rejects.toThrow(/không tồn tại/);
      userRepo.findOne.mockResolvedValueOnce({ id: 3, name: 'X', isActive: false });
      await expect(s.upsert(3, { scope: 'all' }, 1)).rejects.toThrow(/khoá/);
      userRepo.findOne.mockResolvedValueOnce(null);
      await expect(s.upsert(3, { scope: 'all' }, 1)).rejects.toThrow(NotFoundException);
    });

    it('tạo mới -> lưu đúng phạm vi, xoá cache, ghi Audit CREATE_TASK_SUPERVISOR; sửa -> UPDATE_TASK_SUPERVISOR', async () => {
      userRepo.count.mockResolvedValueOnce(2);
      await s.upsert(3, { scope: 'users', userIds: [7, 8, 7] }, 1);
      expect(repo.save).toHaveBeenCalledWith(expect.objectContaining({ userId: 3, scope: 'users', watchedUserIds: [7, 8], departmentIds: null, isActive: true, createdBy: 1 }));
      expect(audit.logActionAsync).toHaveBeenCalledWith(1, 'CREATE_TASK_SUPERVISOR', 'periodic_task_supervisor', 3, null, expect.objectContaining({ scope: 'users' }));
      repo.findOne.mockResolvedValueOnce({ userId: 3, scope: 'users', departmentIds: null, watchedUserIds: [7], isActive: true, note: null });
      await s.upsert(3, { scope: 'all', isActive: false }, 1);
      expect(repo.save).toHaveBeenLastCalledWith(expect.objectContaining({ scope: 'all', watchedUserIds: null, isActive: false }));
      expect(audit.logActionAsync).toHaveBeenLastCalledWith(1, 'UPDATE_TASK_SUPERVISOR', 'periodic_task_supervisor', 3, expect.objectContaining({ scope: 'users' }), expect.objectContaining({ scope: 'all' }));
    });

    it('xoá: chưa là người giám sát -> 404; có -> xoá + Audit DELETE_TASK_SUPERVISOR', async () => {
      await expect(s.remove(3, 1)).rejects.toThrow(NotFoundException);
      repo.findOne.mockResolvedValueOnce({ userId: 3, scope: 'all' });
      await s.remove(3, 1);
      expect(repo.delete).toHaveBeenCalledWith({ userId: 3 });
      expect(audit.logActionAsync).toHaveBeenCalledWith(1, 'DELETE_TASK_SUPERVISOR', 'periodic_task_supervisor', 3, expect.anything(), null);
    });
  });
});
