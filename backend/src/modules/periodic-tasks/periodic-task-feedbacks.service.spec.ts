import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { PeriodicTaskFeedbacksService } from './periodic-task-feedbacks.service';
import { loadFeedbackSummaries } from './helpers/feedback.helper';

describe('PeriodicTaskFeedbacksService', () => {
  const task = { id: 7, title: 'Clip review', primaryAssigneeId: 2 };
  let feedbackRepo: any;
  let userRepo: any;
  let tasksService: any;
  let auditService: any;
  let editRepo: any;
  let permissionsService: any;
  let txEditInsert: jest.Mock;
  let txFeedbackUpdate: jest.Mock;
  let service: PeriodicTaskFeedbacksService;

  beforeEach(() => {
    feedbackRepo = {
      create: jest.fn((x) => x),
      save: jest.fn(async (x) => ({ id: 11, createdAt: new Date('2026-12-01T09:00:00Z'), updatedAt: new Date('2026-12-01T09:00:00Z'), ...x })),
      findOne: jest.fn(),
      delete: jest.fn(),
      createQueryBuilder: jest.fn(() => {
        const qb: any = {};
        for (const k of ['select', 'where', 'andWhere']) qb[k] = jest.fn(() => qb);
        // người từng feedback: 5 (chính người đang gửi - emit tự loại) và 9 (quản lý đã feedback trước)
        qb.getRawMany = jest.fn().mockResolvedValue([{ userId: '5' }, { userId: 9 }]);
        return qb;
      }),
    };
    userRepo = { findOne: jest.fn().mockResolvedValue({ id: 5, name: 'Mentor A' }) };
    tasksService = {
      findForChecklist: jest.fn().mockResolvedValue(task),
      notifyTaskSafely: jest.fn(async (_l: string, run: () => Promise<void>) => run()),
      getSecondaryAssigneeIds: jest.fn().mockResolvedValue([3]),
      emitTaskNotification: jest.fn(),
    };
    auditService = { logActionAsync: jest.fn() };
    editRepo = { find: jest.fn().mockResolvedValue([]) };
    permissionsService = { hasPermission: jest.fn().mockResolvedValue({ allowed: true, scope: 'department' }) };
    txEditInsert = jest.fn();
    txFeedbackUpdate = jest.fn();
    feedbackRepo.manager = {
      findOne: jest.fn().mockResolvedValue({ id: 7, createdById: 4 }),
      transaction: jest.fn(async (cb: (m: any) => Promise<void>) =>
        cb({ getRepository: (e: { name: string }) => (e.name === 'PeriodicTaskFeedbackEdit' ? { insert: txEditInsert } : { update: txFeedbackUpdate }) }),
      ),
    };
    service = new PeriodicTaskFeedbacksService(feedbackRepo, userRepo, editRepo, tasksService, auditService, permissionsService);
  });

  it('gửi feedback: kiểm quyền xem Task, chụp tên người gửi, ghi audit + báo người phụ trách', async () => {
    const r = await service.create(7, '  Cắt bớt intro  ', { id: 5, role: 'manager' }, 'department');
    expect(tasksService.findForChecklist).toHaveBeenCalledWith(7, 5, 'manager', 'department');
    expect(feedbackRepo.create).toHaveBeenCalledWith({ taskId: 7, userId: 5, userName: 'Mentor A', content: 'Cắt bớt intro' });
    expect(r).toMatchObject({ id: 11, taskId: 7, content: 'Cắt bớt intro', user: { id: 5, name: 'Mentor A', deleted: false } });
    expect(auditService.logActionAsync).toHaveBeenCalledWith(7, 5, 'feedback_added', null, { feedbackId: 11, content: 'Cắt bớt intro' });
    await new Promise((r) => setImmediate(r));
    expect(tasksService.emitTaskNotification).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'task.feedback_added',
        // + người tạo Task và người từng feedback -> phản hồi 2 chiều không bị sót
        recipients: { task: { primaryAssigneeId: 2, secondaryAssigneeIds: [3], createdById: 4, feedbackParticipantIds: [5, 9] } },
      }),
    );
  });

  it('xoá: chỉ người gửi hoặc Admin; không thấy -> 404', async () => {
    feedbackRepo.findOne.mockResolvedValueOnce(null);
    await expect(service.remove(7, 99, { id: 5, role: 'manager' })).rejects.toThrow(NotFoundException);

    feedbackRepo.findOne.mockResolvedValue({ id: 11, taskId: 7, userId: 9, userName: 'B', content: 'x' });
    await expect(service.remove(7, 11, { id: 5, role: 'manager' })).rejects.toThrow(ForbiddenException);
    await expect(service.remove(7, 11, { id: 1, role: 'admin' })).resolves.toEqual({ deleted: true });
    expect(feedbackRepo.delete).toHaveBeenCalledWith({ id: 11 });
    // xoá thành công -> báo người phụ trách (+ người giám sát); bị chặn thì không báo
    await new Promise((r) => setImmediate(r));
    expect(tasksService.emitTaskNotification).toHaveBeenCalledTimes(1);
    expect(tasksService.emitTaskNotification).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'task.feedback_deleted', actorId: 1, recipients: { task: { primaryAssigneeId: 2, secondaryAssigneeIds: [3] } } }),
    );
  });

  it('tóm tắt cho danh sách: đếm + tối đa 5 feedback mới nhất/Task; người gửi đã xoá cứng vẫn có tên chụp lại', async () => {
    const rows = Array.from({ length: 7 }, (_, i) => ({
      id: 100 - i, taskId: 1, userId: i === 0 ? null : 4, userName: 'Cũ', user: i === 0 ? null : { id: 4, name: 'Lan', deletedAt: null },
      content: `fb ${i}`, createdAt: new Date(), updatedAt: new Date(),
    }));
    const repo = {
      createQueryBuilder: () => {
        const qb: any = {};
        for (const k of ['select', 'addSelect', 'where', 'groupBy']) qb[k] = () => qb;
        qb.getRawMany = async () => [{ taskId: '1', cnt: '7' }];
        return qb;
      },
      find: jest.fn().mockResolvedValue(rows),
    };
    const map = await loadFeedbackSummaries({ getRepository: () => repo } as any, [1, 2]);
    expect(map.get(1)?.feedbackCount).toBe(7);
    expect(map.get(1)?.latestFeedbacks).toHaveLength(5);
    expect(map.get(1)?.latestFeedbacks[0].user).toEqual({ id: null, name: 'Cũ', deleted: true });
    expect(map.get(2)).toBeUndefined();
  });

  describe('sửa feedback', () => {
    const own = () => ({ id: 11, taskId: 7, userId: 5, userName: 'Mentor A', content: 'cũ', editCount: 0, editedAt: null, user: { id: 5, name: 'Mentor A' } });

    it('CHỈ người gửi sửa được - Admin sửa feedback của người khác cũng bị chặn', async () => {
      feedbackRepo.findOne.mockResolvedValue({ ...own(), userId: 9 });
      await expect(service.update(7, 11, 'mới', { id: 1, role: 'admin', isRootAdmin: true })).rejects.toThrow(ForbiddenException);
      expect(txEditInsert).not.toHaveBeenCalled();
    });

    it('người gửi sửa -> lưu lịch sử (cũ -> mới) + tăng edit_count trong 1 transaction, ghi audit', async () => {
      feedbackRepo.findOne.mockResolvedValue(own());
      const r = await service.update(7, 11, '  mới  ', { id: 5, role: 'manager' }, 'department');
      expect(txEditInsert).toHaveBeenCalledWith(
        expect.objectContaining({ feedbackId: 11, taskId: 7, oldContent: 'cũ', newContent: 'mới', editedById: 5, editedByName: 'Mentor A' }),
      );
      expect(txFeedbackUpdate).toHaveBeenCalledWith({ id: 11 }, expect.objectContaining({ content: 'mới' }));
      expect(r).toMatchObject({ content: 'mới', editCount: 1 });
      expect(r.editedAt).toBeInstanceOf(Date);
      expect(auditService.logActionAsync).toHaveBeenCalledWith(7, 5, 'feedback_updated', { feedbackId: 11, content: 'cũ' }, { feedbackId: 11, content: 'mới' });
      await new Promise((r) => setImmediate(r));
      expect(tasksService.emitTaskNotification).toHaveBeenCalledWith(expect.objectContaining({ type: 'task.feedback_updated', actorId: 5 }));
    });

    it('nội dung không đổi -> không ghi lịch sử, không báo', async () => {
      feedbackRepo.findOne.mockResolvedValue(own());
      await service.update(7, 11, 'cũ', { id: 5, role: 'manager' });
      expect(txEditInsert).not.toHaveBeenCalled();
      expect(tasksService.emitTaskNotification).not.toHaveBeenCalled();
    });

    it('xem lịch sử sửa: áp phạm vi XEM Task của người gọi, trả mới nhất trước', async () => {
      feedbackRepo.findOne.mockResolvedValue(own());
      editRepo.find.mockResolvedValue([
        { id: 2, feedbackId: 11, oldContent: 'b', newContent: 'c', editedAt: new Date(), editedById: 5, editedByName: 'Mentor A', editedBy: null },
      ]);
      const r = await service.listEdits(7, 11, { id: 5, role: 'manager', departmentId: 3 });
      expect(permissionsService.hasPermission).toHaveBeenCalledWith('manager', 'periodic_tasks.view', 3, undefined);
      expect(tasksService.findForChecklist).toHaveBeenCalledWith(7, 5, 'manager', 'department');
      expect(r[0]).toMatchObject({ oldContent: 'b', newContent: 'c', editedBy: { id: 5, name: 'Mentor A' } });

      permissionsService.hasPermission.mockResolvedValue({ allowed: false, scope: null });
      await expect(service.listEdits(7, 11, { id: 6, role: 'employee' })).rejects.toThrow(ForbiddenException);
    });
  });
});
