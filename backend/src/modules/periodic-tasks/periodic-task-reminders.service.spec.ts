import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { PeriodicTaskRemindersService } from './periodic-task-reminders.service';
import { PeriodicTask } from '../../database/entities/periodic-task.entity';
import { PeriodicTaskSecondaryAssignee } from '../../database/entities/periodic-task-secondary-assignee.entity';
import { NotificationsService } from '../notifications/notifications.service';
import { PeriodType } from '../../common/enums/period-type.enum';
import * as dateVnUtil from '../../common/utils/date-vn.util';

function makeFakeQueryBuilder(rawRows: any[]) {
  return {
    innerJoin: jest.fn().mockReturnThis(),
    where: jest.fn().mockReturnThis(),
    andWhere: jest.fn().mockReturnThis(),
    select: jest.fn().mockReturnThis(),
    getRawMany: jest.fn().mockResolvedValue(rawRows),
  };
}

describe('PeriodicTaskRemindersService', () => {
  let service: PeriodicTaskRemindersService;
  let mockTaskRepo: { createQueryBuilder: jest.Mock };
  let mockSecondaryAssigneeRepo: { find: jest.Mock };
  let mockNotificationsService: { emitNow: jest.Mock; findEmittedEntityIds: jest.Mock };

  beforeEach(async () => {
    mockTaskRepo = { createQueryBuilder: jest.fn() };
    mockSecondaryAssigneeRepo = { find: jest.fn().mockResolvedValue([]) };
    mockNotificationsService = {
      emitNow: jest.fn().mockResolvedValue(undefined),
      findEmittedEntityIds: jest.fn().mockResolvedValue(new Set<number>()),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        PeriodicTaskRemindersService,
        { provide: getRepositoryToken(PeriodicTask), useValue: mockTaskRepo },
        { provide: getRepositoryToken(PeriodicTaskSecondaryAssignee), useValue: mockSecondaryAssigneeRepo },
        { provide: NotificationsService, useValue: mockNotificationsService },
      ],
    }).compile();

    service = module.get<PeriodicTaskRemindersService>(PeriodicTaskRemindersService);
  });

  afterEach(() => jest.restoreAllMocks());

  it('trước 18:00 giờ VN -> thoát sớm, KHÔNG query DB', async () => {
    jest.spyOn(dateVnUtil, 'getNowVn').mockReturnValue(new Date('2026-09-24T10:00:00'));
    jest.spyOn(dateVnUtil, 'todayVnStr').mockReturnValue('2026-09-24');

    const result = await service.runDueReminders();

    expect(result).toEqual({
      nowVnHour: 10,
      todayVn: '2026-09-24',
      pastCutoff: false,
      candidatesChecked: 0,
      remindersSent: 0,
      remindedTaskIds: [],
    });
    expect(mockTaskRepo.createQueryBuilder).not.toHaveBeenCalled();
  });

  it('sau 18:00, Task Daily 1 ngày đúng hạn hôm nay -> gửi nhắc, dedupeSuffix = hôm nay', async () => {
    jest.spyOn(dateVnUtil, 'getNowVn').mockReturnValue(new Date('2026-09-24T18:05:00'));
    jest.spyOn(dateVnUtil, 'todayVnStr').mockReturnValue('2026-09-24');

    const qb = makeFakeQueryBuilder([
      {
        id: 1,
        title: 'Việc Daily hôm nay',
        period_type: PeriodType.DAILY,
        period_start_date: '2026-09-24',
        period_end_date: '2026-09-24',
        primary_assignee_id: 7,
      },
      {
        id: 2,
        title: 'Việc Weekly chưa tới ngày nhắc',
        period_type: PeriodType.WEEKLY,
        period_start_date: '2026-09-21',
        period_end_date: '2026-09-27',
        primary_assignee_id: 8,
      },
    ]);
    mockTaskRepo.createQueryBuilder.mockReturnValue(qb);

    const result = await service.runDueReminders();

    expect(result.candidatesChecked).toBe(2);
    expect(result.remindersSent).toBe(1);
    expect(result.remindedTaskIds).toEqual([1]);
    expect(mockNotificationsService.emitNow).toHaveBeenCalledTimes(1);
    expect(mockNotificationsService.emitNow).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'task.deadline_reminder',
        actorId: null,
        entity: { type: 'periodic_task', id: 1 },
        dedupeSuffix: '2026-09-24',
        recipients: { task: { primaryAssigneeId: 7, secondaryAssigneeIds: [] } },
      }),
    );
  });

  it('không có Task nào đúng ngày nhắc -> remindersSent=0, không gọi emitNow', async () => {
    jest.spyOn(dateVnUtil, 'getNowVn').mockReturnValue(new Date('2026-09-24T19:00:00'));
    jest.spyOn(dateVnUtil, 'todayVnStr').mockReturnValue('2026-09-24');

    const qb = makeFakeQueryBuilder([
      {
        id: 3,
        title: 'Việc Weekly còn xa',
        period_type: PeriodType.WEEKLY,
        period_start_date: '2026-09-21',
        period_end_date: '2026-09-27',
        primary_assignee_id: 9,
      },
    ]);
    mockTaskRepo.createQueryBuilder.mockReturnValue(qb);

    const result = await service.runDueReminders();

    expect(result.remindersSent).toBe(0);
    expect(mockNotificationsService.emitNow).not.toHaveBeenCalled();
  });

  it('Task ĐÃ nhắc hôm nay (có dedupe_key) -> bỏ qua, không gọi emitNow/secondary query', async () => {
    jest.spyOn(dateVnUtil, 'getNowVn').mockReturnValue(new Date('2026-09-24T21:00:00'));
    jest.spyOn(dateVnUtil, 'todayVnStr').mockReturnValue('2026-09-24');

    const mk = (id: number) => ({
      id,
      title: `Daily ${id}`,
      period_type: PeriodType.DAILY,
      period_start_date: '2026-09-24',
      period_end_date: '2026-09-24',
      primary_assignee_id: 7,
    });
    mockTaskRepo.createQueryBuilder.mockReturnValue(makeFakeQueryBuilder([mk(1), mk(2)]));
    mockNotificationsService.findEmittedEntityIds.mockResolvedValue(new Set([1]));

    const result = await service.runDueReminders();

    expect(mockNotificationsService.findEmittedEntityIds).toHaveBeenCalledWith(
      'task.deadline_reminder',
      'periodic_task',
      [1, 2],
      '2026-09-24',
    );
    expect(result.remindersSent).toBe(1);
    expect(result.remindedTaskIds).toEqual([2]);
    expect(mockNotificationsService.emitNow).toHaveBeenCalledTimes(1);
    expect(mockSecondaryAssigneeRepo.find).toHaveBeenCalledTimes(1);
  });

  it('TẤT CẢ Task đã nhắc -> thoát sớm, không query secondary, không emitNow', async () => {
    jest.spyOn(dateVnUtil, 'getNowVn').mockReturnValue(new Date('2026-09-24T22:00:00'));
    jest.spyOn(dateVnUtil, 'todayVnStr').mockReturnValue('2026-09-24');

    mockTaskRepo.createQueryBuilder.mockReturnValue(
      makeFakeQueryBuilder([
        {
          id: 1,
          title: 'Daily 1',
          period_type: PeriodType.DAILY,
          period_start_date: '2026-09-24',
          period_end_date: '2026-09-24',
          primary_assignee_id: 7,
        },
      ]),
    );
    mockNotificationsService.findEmittedEntityIds.mockResolvedValue(new Set([1]));

    const result = await service.runDueReminders();

    expect(result.remindersSent).toBe(0);
    expect(result.remindedTaskIds).toEqual([]);
    expect(mockSecondaryAssigneeRepo.find).not.toHaveBeenCalled();
    expect(mockNotificationsService.emitNow).not.toHaveBeenCalled();
  });

  describe('nhắc đúng ngày cho từng Task (2026-12-07)', () => {
    const row = (id: number, period_type: PeriodType, period_start_date: string, period_end_date: string) => ({
      id,
      title: `Task ${id}`,
      period_type,
      period_start_date,
      period_end_date,
      primary_assignee_id: 9,
    });
    const run = async (today: string, rows: ReturnType<typeof row>[]) => {
      jest.spyOn(dateVnUtil, 'getNowVn').mockReturnValue(new Date(`${today}T18:30:00`));
      jest.spyOn(dateVnUtil, 'todayVnStr').mockReturnValue(today);
      mockTaskRepo.createQueryBuilder.mockReturnValue(makeFakeQueryBuilder(rows));
      return service.runDueReminders();
    };
    const suffixOf = (id: number) => mockNotificationsService.emitNow.mock.calls.find((c) => c[0].entity.id === id)?.[0].dedupeSuffix;

    it('Task Tuần T2-CN: nhắc vào THỨ 6 (trước đây rơi vào T7 - ngày cron nghỉ - nên không bao giờ được nhắc)', async () => {
      const r = await run('2026-09-25', [row(1, PeriodType.WEEKLY, '2026-09-21', '2026-09-27')]);
      expect(r.remindedTaskIds).toEqual([1]);
      expect(suffixOf(1)).toBe('2026-09-25');
    });

    it('lỡ ngày nhắc (cron lỗi hôm qua) -> hôm nay NHẮC BÙ, khoá chống trùng vẫn theo ngày nhắc gốc', async () => {
      // Task Ngày 21-23/09 -> nhắc ngày giữa 22/09; hôm nay 23/09 mới chạy được
      const r = await run('2026-09-23', [row(2, PeriodType.DAILY, '2026-09-21', '2026-09-23')]);
      expect(r.remindedTaskIds).toEqual([2]);
      expect(suffixOf(2)).toBe('2026-09-22');
      expect(mockNotificationsService.findEmittedEntityIds).toHaveBeenCalledWith('task.deadline_reminder', 'periodic_task', [2], '2026-09-22');
    });

    it('Task Tháng / Năm: nhắc trước 3 / 7 ngày; chưa tới ngày thì chưa nhắc', async () => {
      const r = await run('2026-10-27', [
        row(3, PeriodType.MONTHLY, '2026-10-01', '2026-10-30'),
        row(4, PeriodType.YEARLY, '2026-01-01', '2026-12-31'),
      ]);
      expect(r.remindedTaskIds).toEqual([3]);
      expect(suffixOf(3)).toBe('2026-10-27');
    });

    it('đã nhắc kỳ này rồi -> không nhắc lại dù chạy lại ngày sau', async () => {
      mockNotificationsService.findEmittedEntityIds.mockResolvedValue(new Set([2]));
      const r = await run('2026-09-23', [row(2, PeriodType.DAILY, '2026-09-21', '2026-09-23')]);
      expect(r.remindersSent).toBe(0);
      expect(mockNotificationsService.emitNow).not.toHaveBeenCalled();
    });
  });
});
