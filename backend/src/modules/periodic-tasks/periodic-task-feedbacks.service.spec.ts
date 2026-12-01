import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { PeriodicTaskFeedbacksService } from './periodic-task-feedbacks.service';
import { loadFeedbackSummaries } from './helpers/feedback.helper';

describe('PeriodicTaskFeedbacksService', () => {
  const task = { id: 7, title: 'Clip review', primaryAssigneeId: 2 };
  let feedbackRepo: any;
  let userRepo: any;
  let tasksService: any;
  let auditService: any;
  let service: PeriodicTaskFeedbacksService;

  beforeEach(() => {
    feedbackRepo = {
      create: jest.fn((x) => x),
      save: jest.fn(async (x) => ({ id: 11, createdAt: new Date('2026-12-01T09:00:00Z'), updatedAt: new Date('2026-12-01T09:00:00Z'), ...x })),
      findOne: jest.fn(),
      delete: jest.fn(),
      createQueryBuilder: jest.fn(),
    };
    userRepo = { findOne: jest.fn().mockResolvedValue({ id: 5, name: 'Mentor A' }) };
    tasksService = {
      findForChecklist: jest.fn().mockResolvedValue(task),
      notifyTaskSafely: jest.fn(async (_l: string, run: () => Promise<void>) => run()),
      getSecondaryAssigneeIds: jest.fn().mockResolvedValue([3]),
      emitTaskNotification: jest.fn(),
    };
    auditService = { logActionAsync: jest.fn() };
    service = new PeriodicTaskFeedbacksService(feedbackRepo, userRepo, tasksService, auditService);
  });

  it('gửi feedback: kiểm quyền xem Task, chụp tên người gửi, ghi audit + báo người phụ trách', async () => {
    const r = await service.create(7, '  Cắt bớt intro  ', { id: 5, role: 'manager' }, 'department');
    expect(tasksService.findForChecklist).toHaveBeenCalledWith(7, 5, 'manager', 'department');
    expect(feedbackRepo.create).toHaveBeenCalledWith({ taskId: 7, userId: 5, userName: 'Mentor A', content: 'Cắt bớt intro' });
    expect(r).toMatchObject({ id: 11, taskId: 7, content: 'Cắt bớt intro', user: { id: 5, name: 'Mentor A', deleted: false } });
    expect(auditService.logActionAsync).toHaveBeenCalledWith(7, 5, 'feedback_added', null, { feedbackId: 11, content: 'Cắt bớt intro' });
    expect(tasksService.emitTaskNotification).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'task.feedback_added', recipients: { task: { primaryAssigneeId: 2, secondaryAssigneeIds: [3] } } }),
    );
  });

  it('xoá: chỉ người gửi hoặc Admin; không thấy -> 404', async () => {
    feedbackRepo.findOne.mockResolvedValueOnce(null);
    await expect(service.remove(7, 99, { id: 5, role: 'manager' })).rejects.toThrow(NotFoundException);

    feedbackRepo.findOne.mockResolvedValue({ id: 11, taskId: 7, userId: 9, userName: 'B', content: 'x' });
    await expect(service.remove(7, 11, { id: 5, role: 'manager' })).rejects.toThrow(ForbiddenException);
    await expect(service.remove(7, 11, { id: 1, role: 'admin' })).resolves.toEqual({ deleted: true });
    expect(feedbackRepo.delete).toHaveBeenCalledWith({ id: 11 });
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
});
