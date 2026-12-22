import * as dateVnUtil from '../../common/utils/date-vn.util';
import { PeriodicTaskAutoOverdueService } from './periodic-task-auto-overdue.service';
import { AUTO_LOCK_NOTE } from './helpers/overdue.helper';

describe('PeriodicTaskAutoOverdueService', () => {
  const makeSelectQb = (rows: any[]) => ({
    leftJoin: jest.fn().mockReturnThis(),
    select: jest.fn().mockReturnThis(),
    where: jest.fn().mockReturnThis(),
    andWhere: jest.fn().mockReturnThis(),
    getMany: jest.fn().mockResolvedValue(rows),
  });
  const makeUpdateQb = () => {
    const qb: any = {
      update: jest.fn().mockReturnThis(),
      set: jest.fn().mockReturnThis(),
      whereInIds: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      execute: jest.fn().mockResolvedValue({ affected: 1 }),
    };
    return qb;
  };

  const setup = (rows: any[]) => {
    const selectQb = makeSelectQb(rows);
    const updateQbs: any[] = [];
    const repo: any = {
      createQueryBuilder: jest.fn().mockImplementation((alias?: string) => {
        if (alias) return selectQb;
        const q = makeUpdateQb();
        updateQbs.push(q);
        return q;
      }),
    };
    return { service: new PeriodicTaskAutoOverdueService(repo), selectQb, updateQbs };
  };

  beforeEach(() => {
    jest.spyOn(dateVnUtil, 'todayVnStr').mockReturnValue('2026-09-28');
  });
  afterEach(() => jest.restoreAllMocks());

  it('đánh dấu khi period_end_date <= hôm nay - 3 ngày (2026-09-25); mốc khoá quá ân hạn = hôm nay - 7 ngày (< 2026-09-21)', async () => {
    const { service, selectQb } = setup([]);
    const res = await service.runSweep();
    expect(res.cutoffPeriodEnd).toBe('2026-09-21');
    expect(res.overdueCutoffPeriodEnd).toBe('2026-09-25');
    const todayCall = (selectQb.andWhere.mock.calls as any[][]).find((c) => String(c[0]).includes('task.periodEndDate <= :overdueCutoff'));
    expect(todayCall?.[1]).toEqual({ overdueCutoff: '2026-09-25' });
    const cutoffCall = (selectQb.andWhere.mock.calls as any[][]).find((c) => String(c[0]).includes(':cutoff'));
    expect(cutoffCall?.[1]).toEqual({ notLocked: 0, cutoff: '2026-09-21' });
    const statusCall = (selectQb.andWhere.mock.calls as any[][]).find((c) => String(c[0]).includes('status.code'));
    expect(statusCall?.[1]).toEqual({ doneCodes: ['in_review', 'done', 'completed'] });
    const doneStateCall = (selectQb.andWhere.mock.calls as any[][]).find((c) => String(c[0]).includes('status.isDoneState'));
    expect(doneStateCall?.[1]).toEqual({ notDone: 0 });
    // Chỉ quét trạng thái bật toggle "Tính là hết hạn nếu quá Deadline" (status.is_overdue_tracked).
    const trackedCall = (selectQb.andWhere.mock.calls as any[][]).find((c) => String(c[0]).includes('status.isOverdueTracked'));
    expect(trackedCall?.[1]).toEqual({ overdueTracked: 1 });
  });

  it('chưa đánh dấu -> đánh dấu; chỉ khoá khi quá ân hạn; Task còn trong ân hạn chỉ được đánh dấu', async () => {
    const { service, updateQbs } = setup([
      { id: 1, periodEndDate: '2026-09-10', overdueMarkedAt: null, isLocked: false }, // quá ân hạn: cả 2
      { id: 2, periodEndDate: '2026-09-10', overdueMarkedAt: new Date(), isLocked: false }, // chỉ khoá
      { id: 3, periodEndDate: '2026-09-10', overdueMarkedAt: null, isLocked: true }, // chỉ đánh dấu (khoá tay giữ nguyên)
      { id: 4, periodEndDate: '2026-09-25', overdueMarkedAt: null, isLocked: false }, // trong ân hạn: chỉ đánh dấu, KHÔNG khoá
    ]);
    const res = await service.runSweep();

    expect(res.candidates).toBe(4);
    expect(res.markedTaskIds).toEqual([1, 3, 4]);
    expect(res.lockedTaskIds).toEqual([1, 2]);

    const markQb = updateQbs.find((q) => 'overdueMarkedAt' in q.set.mock.calls[0][0]);
    expect(markQb.set.mock.calls[0][0]).toMatchObject({ overdueMarkedById: null });
    expect(markQb.whereInIds).toHaveBeenCalledWith([1, 3, 4]);

    const lockQb = updateQbs.find((q) => 'isLocked' in q.set.mock.calls[0][0]);
    expect(lockQb.set.mock.calls[0][0]).toMatchObject({ isLocked: true, lockedById: null, lockNote: AUTO_LOCK_NOTE });
    expect(lockQb.whereInIds).toHaveBeenCalledWith([1, 2]);
  });

  it('dryRun=true -> chỉ đếm, KHÔNG update', async () => {
    const { service, updateQbs } = setup([{ id: 1, periodEndDate: '2026-09-10', overdueMarkedAt: null, isLocked: false }]);
    const res = await service.runSweep({ dryRun: true });
    expect(res).toMatchObject({ dryRun: true, markedOverdue: 1, locked: 1 });
    expect(updateQbs).toHaveLength(0);
  });

  it('không có ứng viên -> không update gì', async () => {
    const { service, updateQbs } = setup([]);
    const res = await service.runSweep();
    expect(res).toMatchObject({ candidates: 0, markedOverdue: 0, locked: 0 });
    expect(updateQbs).toHaveLength(0);
  });

  it('báo người phụ trách + người giám sát: quá hạn và tự khoá gộp theo người; Task vừa bị khoá chỉ nhận thông báo khoá', async () => {
    const { selectQb } = setup([]);
    void selectQb;
    const rows = [
      { id: 1, periodEndDate: '2026-09-10', overdueMarkedAt: null, isLocked: false }, // đánh dấu + khoá -> chỉ báo khoá
      { id: 2, periodEndDate: '2026-09-10', overdueMarkedAt: new Date(), isLocked: false }, // chỉ khoá
      { id: 4, periodEndDate: '2026-09-25', overdueMarkedAt: null, isLocked: false }, // chỉ đánh dấu
    ];
    const { service: base } = setup(rows);
    const bulkNotify = { notifyGrouped: jest.fn().mockResolvedValue({ recipients: 1 }), notifyDeadlinePassed: jest.fn().mockResolvedValue(0) };
    const service = new PeriodicTaskAutoOverdueService((base as any).taskRepo, bulkNotify as any);
    await service.runSweep();
    expect(bulkNotify.notifyGrouped).toHaveBeenCalledWith('task.overdue', [4], '2026-09-28');
    expect(bulkNotify.notifyGrouped).toHaveBeenCalledWith('task.locked', [1, 2], '2026-09-28');
    bulkNotify.notifyGrouped.mockClear();
    await service.runSweep({ dryRun: true });
    expect(bulkNotify.notifyGrouped).not.toHaveBeenCalled();
  });

  it('Task VỪA HẾT HẠN (chưa tới mốc Quá hạn 3 ngày) -> báo vượt deadline; Task đang được đánh dấu quá hạn thì không', async () => {
    // hôm nay 2026-09-28: mốc quá hạn = 25/09 -> Task hết hạn 26-27/09 là "vừa hết hạn"
    const rows = [
      { id: 7, periodEndDate: '2026-09-27', overdueMarkedAt: null, isLocked: false },
      { id: 8, periodEndDate: '2026-09-26', overdueMarkedAt: null, isLocked: false },
    ];
    const { service: base, selectQb } = setup([]);
    // truy vấn 1 (ứng viên quá hạn) rỗng; truy vấn 2 (vừa hết hạn) trả 2 Task
    selectQb.getMany.mockReset().mockResolvedValueOnce([]).mockResolvedValueOnce(rows);
    const bulkNotify = { notifyGrouped: jest.fn().mockResolvedValue({ recipients: 0 }), notifyDeadlinePassed: jest.fn().mockResolvedValue(2) };
    const service = new PeriodicTaskAutoOverdueService((base as any).taskRepo, bulkNotify as any);
    const res = await service.runSweep();
    const andWhere = (selectQb.andWhere.mock.calls as any[][]).map((c) => String(c[0]));
    expect(andWhere).toContain('task.periodEndDate < :today');
    expect(andWhere).toContain('task.periodEndDate > :overdueCutoff');
    expect(andWhere).toContain('task.overdueMarkedAt IS NULL');
    expect(bulkNotify.notifyDeadlinePassed).toHaveBeenCalledWith([
      { id: 7, periodEnd: '2026-09-27' },
      { id: 8, periodEnd: '2026-09-26' },
    ]);
    expect(res.deadlinePassedNotified).toBe(2);
  });

  it('C-TASK-2: UPDATE lặp lại điều kiện (chưa đánh dấu / chưa khoá / chưa xoá / trạng thái còn tính quá hạn) - Task vừa Hoàn thành hoặc vừa khoá tay giữa SELECT và UPDATE không bị ghi đè', async () => {
    const { service, updateQbs } = setup([
      { id: 1, periodEndDate: '2026-09-10', overdueMarkedAt: null, isLocked: false },
    ]);
    await service.runSweep();

    const markQb = updateQbs.find((q) => 'overdueMarkedAt' in q.set.mock.calls[0][0]);
    const markConds = (markQb.andWhere.mock.calls as any[][]).map((c) => String(c[0]));
    expect(markConds).toContain('overdue_marked_at IS NULL');
    expect(markConds).toContain('deleted_at IS NULL');
    expect(markConds.some((c) => c.includes('periodic_task_statuses') && c.includes('is_done_state = 0') && c.includes('is_overdue_tracked = 1'))).toBe(true);
    const markPeriod = (markQb.andWhere.mock.calls as any[][]).find((c) => String(c[0]).includes('period_end_date <='));
    expect(markPeriod?.[1]).toEqual({ overdueCutoff: '2026-09-25' });

    const lockQb = updateQbs.find((q) => 'isLocked' in q.set.mock.calls[0][0]);
    const lockConds = (lockQb.andWhere.mock.calls as any[][]).map((c) => String(c[0]));
    // Khoá tay đặt giữa chừng (is_locked = 1) -> KHÔNG ghi đè locked_by_id / lock_note bằng khoá tự động.
    expect(lockConds).toContain('is_locked = :notLocked');
    expect(lockConds).toContain('deleted_at IS NULL');
    // Task được gia hạn giữa chừng -> không còn quá ân hạn -> không khoá.
    const lockPeriod = (lockQb.andWhere.mock.calls as any[][]).find((c) => String(c[0]).includes('period_end_date <'));
    expect(lockPeriod?.[1]).toEqual({ cutoff: '2026-09-21' });
    const statusCond = (lockQb.andWhere.mock.calls as any[][]).find((c) => String(c[0]).includes('periodic_task_statuses'));
    expect(statusCond?.[1]).toEqual({ doneCodes: ['in_review', 'done', 'completed'] });
  });
});
