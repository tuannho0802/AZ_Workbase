import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { NotFoundException, ConflictException, BadRequestException } from '@nestjs/common';
import { PeriodicTaskStatusesService } from './periodic-task-statuses.service';
import { PeriodicTaskStatus } from '../../database/entities/periodic-task-status.entity';
import { PeriodicTask } from '../../database/entities/periodic-task.entity';
import { AuditService } from '../audit/audit.service';

describe('PeriodicTaskStatusesService', () => {
  let service: PeriodicTaskStatusesService;

  const mockTransactionManager = {
    update: jest.fn(),
    remove: jest.fn(),
  };

  const mockStatusRepo = {
    find: jest.fn(),
    findOne: jest.fn(),
    create: jest.fn(),
    save: jest.fn(),
    manager: {
      query: jest.fn(),
      transaction: jest.fn(async (cb: (manager: typeof mockTransactionManager) => Promise<void>) => {
        await cb(mockTransactionManager);
      }),
    },
  };
  const mockTaskRepo = {
    count: jest.fn(),
    createQueryBuilder: jest.fn(),
  };
  const mockAuditService = {
    logAction: jest.fn(),
    logActionAsync: jest.fn(),
  };

  beforeEach(async () => {
    jest.clearAllMocks();

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        PeriodicTaskStatusesService,
        { provide: getRepositoryToken(PeriodicTaskStatus), useValue: mockStatusRepo },
        { provide: getRepositoryToken(PeriodicTask), useValue: mockTaskRepo },
        { provide: AuditService, useValue: mockAuditService },
      ],
    }).compile();

    service = module.get<PeriodicTaskStatusesService>(PeriodicTaskStatusesService);
  });

  describe('findAll', () => {
    it('trả về [] ngay, không query đếm nếu chưa có trạng thái nào', async () => {
      mockStatusRepo.find.mockResolvedValue([]);

      const result = await service.findAll();

      expect(result).toEqual([]);
      expect(mockTaskRepo.createQueryBuilder).not.toHaveBeenCalled();
    });

    it('lấy tất cả trạng thái kèm inUseCount (đếm theo statusId, không phải code)', async () => {
      mockStatusRepo.find.mockResolvedValue([
        { id: 1, code: 'not_started' },
        { id: 2, code: 'completed' },
      ]);
      const qb = {
        select: jest.fn().mockReturnThis(),
        addSelect: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        groupBy: jest.fn().mockReturnThis(),
        getRawMany: jest.fn().mockResolvedValue([{ statusId: 1, count: '4' }]),
      };
      mockTaskRepo.createQueryBuilder.mockReturnValue(qb);

      const result = await service.findAll();

      expect(result).toEqual([
        { id: 1, code: 'not_started', inUseCount: 4 },
        { id: 2, code: 'completed', inUseCount: 0 },
      ]);
    });
  });

  describe('findOne', () => {
    it('ném NotFoundException nếu id không tồn tại', async () => {
      mockStatusRepo.findOne.mockResolvedValue(null);

      await expect(service.findOne(999)).rejects.toThrow(NotFoundException);
    });

    it('trả về trạng thái nếu tìm thấy', async () => {
      const status = { id: 1, code: 'not_started' };
      mockStatusRepo.findOne.mockResolvedValue(status);

      const result = await service.findOne(1);

      expect(result).toEqual(status);
    });
  });

  describe('create', () => {
    it('tạo trạng thái mới thành công khi code chưa tồn tại', async () => {
      mockStatusRepo.findOne.mockResolvedValue(null);
      mockStatusRepo.create.mockReturnValue({ code: 'in_review', name: 'Đang xem xét' });
      mockStatusRepo.save.mockResolvedValue({ id: 4, code: 'in_review', name: 'Đang xem xét' });

      const result = await service.create({ code: 'in_review', name: 'Đang xem xét' });

      expect(mockStatusRepo.create).toHaveBeenCalledWith({
        code: 'in_review',
        name: 'Đang xem xét',
        description: null,
        isSystem: false,
        color: '#1890ff',
        sortOrder: 0,
        isDoneState: false,
        isExcludedFromRollup: false,
        isTimeTracked: false,
        isOverdueTracked: false,
        stateLabel: null,
        stateColor: null,
      });
      expect(result).toEqual({ id: 4, code: 'in_review', name: 'Đang xem xét' });
    });

    it('isOverdueTracked mặc định false, bật được khi tạo', async () => {
      mockStatusRepo.findOne.mockResolvedValue(null);
      mockStatusRepo.create.mockImplementation((v) => v);
      mockStatusRepo.save.mockImplementation((v) => Promise.resolve({ id: 9, ...v }));

      const r = await service.create({ code: 'doing', name: 'Đang làm', isOverdueTracked: true });

      expect(r.isOverdueTracked).toBe(true);
    });

    it('ném ConflictException nếu code đã tồn tại', async () => {
      mockStatusRepo.findOne.mockResolvedValue({ id: 1, code: 'not_started' });

      await expect(service.create({ code: 'not_started', name: 'X' })).rejects.toThrow(ConflictException);
      expect(mockStatusRepo.save).not.toHaveBeenCalled();
    });
  });

  describe('update', () => {
    it('bật/tắt toggle isOverdueTracked (Tính là hết hạn nếu quá Deadline)', async () => {
      const status = { id: 2, code: 'in_progress', name: 'Đang làm', isOverdueTracked: true, isTimeTracked: false, isDoneState: false };
      mockStatusRepo.findOne.mockResolvedValue(status);
      mockStatusRepo.save.mockImplementation((s) => Promise.resolve(s));

      await expect(service.update(2, { isOverdueTracked: false })).resolves.toMatchObject({ isOverdueTracked: false });
      // Không gửi trường -> giữ nguyên
      await expect(service.update(2, { name: 'Đang thực hiện' })).resolves.toMatchObject({ isOverdueTracked: false });
    });

    it('ném NotFoundException nếu trạng thái không tồn tại', async () => {
      mockStatusRepo.findOne.mockResolvedValue(null);

      await expect(service.update(999, { name: 'X' })).rejects.toThrow(NotFoundException);
    });

    it('cho phép đổi tên/màu/isDoneState mà không đổi code', async () => {
      const status = {
        id: 1,
        code: 'not_started',
        name: 'Chưa hoàn thành',
        color: '#faad14',
        isDoneState: false,
        isExcludedFromRollup: false,
        sortOrder: 1,
      };
      mockStatusRepo.findOne.mockResolvedValue(status);
      mockStatusRepo.save.mockImplementation((s) => Promise.resolve(s));

      const result = await service.update(1, { name: 'Chưa xong', color: '#000000', isDoneState: true });

      expect(result.name).toBe('Chưa xong');
      expect(result.color).toBe('#000000');
      expect(result.isDoneState).toBe(true);
      expect(result.code).toBe('not_started');
    });

    it('vừa BẬT ghi log giờ -> tự điền log từ lịch sử audit (status_changed + created) của đúng trạng thái đó', async () => {
      const status: any = { id: 3, code: 'in_review', name: 'Xem xét', isTimeTracked: false, isDoneState: false };
      mockStatusRepo.findOne.mockResolvedValue(status);
      mockStatusRepo.save.mockImplementation((s) => Promise.resolve(s));
      mockStatusRepo.manager.query.mockResolvedValueOnce({ affectedRows: 5 }).mockResolvedValueOnce({ affectedRows: 1 });

      const r = await service.update(3, { isTimeTracked: true });

      expect(mockStatusRepo.manager.query).toHaveBeenCalledTimes(2);
      const [sql1, params1] = mockStatusRepo.manager.query.mock.calls[0];
      expect(sql1).toContain("a.action = 'status_changed'");
      expect(sql1).toContain('NOT EXISTS');
      expect(params1).toEqual([[3]]);
      expect(mockStatusRepo.manager.query.mock.calls[1][0]).toContain("a.action = 'created'");
      expect(r.backfilledLogs).toBe(6);
    });

    it('đã bật sẵn / đổi field khác -> KHÔNG chạy lại backfill; lỗi backfill không làm hỏng việc lưu', async () => {
      mockStatusRepo.save.mockImplementation((s) => Promise.resolve(s));
      mockStatusRepo.findOne.mockResolvedValue({ id: 3, isTimeTracked: true, isDoneState: false });
      await service.update(3, { name: 'Review' });
      expect(mockStatusRepo.manager.query).not.toHaveBeenCalled();

      mockStatusRepo.findOne.mockResolvedValue({ id: 4, isTimeTracked: false, isDoneState: false });
      mockStatusRepo.manager.query.mockRejectedValueOnce(new Error('db down'));
      await expect(service.update(4, { isTimeTracked: true })).resolves.toMatchObject({ id: 4, isTimeTracked: true });
    });

    it('cấu hình Tình trạng: lưu nhãn + màu; nhãn rỗng/khoảng trắng -> NULL (tự động theo deadline)', async () => {
      const status: any = { id: 4, code: 'in_review', name: 'Xem xét', stateLabel: null, stateColor: null };
      mockStatusRepo.findOne.mockResolvedValue(status);
      mockStatusRepo.save.mockImplementation((s) => Promise.resolve(s));

      const r1 = await service.update(4, { stateLabel: '  Đang xem xét ', stateColor: '#722ed1' });
      expect(r1.stateLabel).toBe('Đang xem xét');
      expect(r1.stateColor).toBe('#722ed1');

      const r2 = await service.update(4, { stateLabel: '   ', stateColor: null });
      expect(r2.stateLabel).toBeNull();
      expect(r2.stateColor).toBeNull();
    });
  });

  describe('remove', () => {
    it('ném NotFoundException nếu id không tồn tại', async () => {
      mockStatusRepo.findOne.mockResolvedValue(null);

      await expect(service.remove(999)).rejects.toThrow(NotFoundException);
    });

    it('ném BadRequestException nếu là trạng thái hệ thống', async () => {
      mockStatusRepo.findOne.mockResolvedValue({ id: 1, code: 'not_started', name: 'Chưa hoàn thành', isSystem: true });

      await expect(service.remove(1)).rejects.toThrow(BadRequestException);
      expect(mockTransactionManager.remove).not.toHaveBeenCalled();
    });

    it('ném BadRequestException nếu đang có Task dùng mà KHÔNG truyền fallbackStatusId', async () => {
      mockStatusRepo.findOne.mockResolvedValue({ id: 2, code: 'in_review', name: 'Đang xem xét', isSystem: false });
      mockTaskRepo.count.mockResolvedValue(3);

      await expect(service.remove(2)).rejects.toThrow(BadRequestException);
      expect(mockTransactionManager.remove).not.toHaveBeenCalled();
    });

    it('ném BadRequestException nếu fallbackStatusId trùng với id đang xoá', async () => {
      mockStatusRepo.findOne.mockResolvedValue({ id: 2, code: 'in_review', name: 'Đang xem xét', isSystem: false });
      mockTaskRepo.count.mockResolvedValue(3);

      await expect(service.remove(2, 2)).rejects.toThrow(BadRequestException);
      expect(mockTransactionManager.remove).not.toHaveBeenCalled();
    });

    it('ném BadRequestException nếu fallbackStatusId không tồn tại', async () => {
      mockStatusRepo.findOne
        .mockResolvedValueOnce({ id: 2, code: 'in_review', name: 'Đang xem xét', isSystem: false }) // findOne(id)
        .mockResolvedValueOnce(null); // tìm fallback theo id
      mockTaskRepo.count.mockResolvedValue(3);

      await expect(service.remove(2, 999)).rejects.toThrow(BadRequestException);
      expect(mockTransactionManager.remove).not.toHaveBeenCalled();
    });

    it('xoá thành công khi trạng thái tuỳ chỉnh KHÔNG có Task nào dùng (không cần fallback)', async () => {
      const status = { id: 2, code: 'in_review', name: 'Đang xem xét', isSystem: false };
      mockStatusRepo.findOne.mockResolvedValue(status);
      mockTaskRepo.count.mockResolvedValue(0);

      const result = await service.remove(2);

      expect(mockTaskRepo.count).toHaveBeenCalledWith({ where: { statusId: 2 }, withDeleted: true });
      expect(mockTransactionManager.update).not.toHaveBeenCalled();
      expect(mockTransactionManager.remove).toHaveBeenCalledWith(PeriodicTaskStatus, status);
      expect(result).toEqual({ deleted: true, reassignedCount: 0 });
    });

    it('[ST-1] Task trong Thùng rác vẫn tính là đang dùng (FK RESTRICT): bắt chọn fallback, báo rõ số trong Thùng rác', async () => {
      mockStatusRepo.findOne.mockResolvedValue({ id: 2, code: 'in_review', name: 'Đang xem xét', isSystem: false });
      mockTaskRepo.count.mockResolvedValueOnce(1).mockResolvedValueOnce(1); // tổng (gồm xoá mềm) / trong Thùng rác

      await expect(service.remove(2)).rejects.toThrow(/gồm 1 Công việc trong Thùng rác/);
      expect(mockTaskRepo.count).toHaveBeenNthCalledWith(1, { where: { statusId: 2 }, withDeleted: true });
      expect(mockTransactionManager.remove).not.toHaveBeenCalled();
    });

    it('[ST-1] có fallback: chuyển cả Task trong Thùng rác (UPDATE không lọc deleted_at) rồi mới xoá', async () => {
      const status = { id: 2, code: 'in_review', name: 'Đang xem xét', isSystem: false };
      mockStatusRepo.findOne.mockResolvedValueOnce(status).mockResolvedValueOnce({ id: 1, code: 'not_started', name: 'Chưa', isSystem: true });
      mockTaskRepo.count.mockResolvedValueOnce(1).mockResolvedValueOnce(1);

      const result = await service.remove(2, 1);

      expect(mockTransactionManager.update).toHaveBeenCalledWith(PeriodicTask, { statusId: 2 }, { statusId: 1 });
      expect(mockTransactionManager.update.mock.invocationCallOrder[0]).toBeLessThan(mockTransactionManager.remove.mock.invocationCallOrder[0]);
      expect(result).toEqual({ deleted: true, reassignedCount: 1 });
    });

    it('chuyển Task sang fallbackStatusId rồi xoá khi đang có Task dùng', async () => {
      const status = { id: 2, code: 'in_review', name: 'Đang xem xét', isSystem: false };
      const fallbackStatus = { id: 1, code: 'not_started', name: 'Chưa hoàn thành', isSystem: true };
      mockStatusRepo.findOne
        .mockResolvedValueOnce(status) // findOne(id)
        .mockResolvedValueOnce(fallbackStatus); // tìm fallback theo id
      mockTaskRepo.count.mockResolvedValue(5);

      const result = await service.remove(2, 1);

      expect(mockTransactionManager.update).toHaveBeenCalledWith(
        PeriodicTask,
        { statusId: 2 },
        { statusId: 1 },
      );
      expect(mockTransactionManager.remove).toHaveBeenCalledWith(PeriodicTaskStatus, status);
      expect(result).toEqual({ deleted: true, reassignedCount: 5 });
    });

    it('C-TASK-8: đếm thấy 0 Task nhưng NGAY SAU đó có Task chuyển sang trạng thái này -> FK chặn DELETE -> 409 rõ ràng (không 500)', async () => {
      const status = { id: 2, code: 'custom', name: 'Tạm dừng', isSystem: false };
      mockStatusRepo.findOne.mockResolvedValue(status);
      mockTaskRepo.count.mockResolvedValue(0);
      mockTransactionManager.remove.mockRejectedValueOnce(
        Object.assign(new Error('Cannot delete or update a parent row: a foreign key constraint fails'), { code: 'ER_ROW_IS_REFERENCED_2', errno: 1451 }),
      );

      await expect(service.remove(2)).rejects.toThrow(ConflictException);
      expect(mockAuditService.logActionAsync).not.toHaveBeenCalled();
    });

    it('C-TASK-8: có gửi fallback mà lúc đếm thấy 0 -> vẫn chuyển (theo dữ liệu lúc xoá) và trả đúng số Task đã chuyển', async () => {
      const status = { id: 2, code: 'custom', name: 'Tạm dừng', isSystem: false };
      mockStatusRepo.findOne.mockResolvedValueOnce(status).mockResolvedValueOnce({ id: 1, code: 'not_started', name: 'Chưa', isSystem: true });
      mockTaskRepo.count.mockResolvedValue(0);
      mockTransactionManager.update.mockResolvedValueOnce({ affected: 2 });

      const result = await service.remove(2, 1, 9);

      expect(mockTransactionManager.update).toHaveBeenCalledWith(PeriodicTask, { statusId: 2 }, { statusId: 1 });
      expect(result).toEqual({ deleted: true, reassignedCount: 2 });
      expect(mockAuditService.logActionAsync).toHaveBeenCalledWith(9, 'DELETE_PERIODIC_TASK_STATUS', 'periodic_task_status', 2, status, { reassignedCount: 2 });
    });
  });
});
