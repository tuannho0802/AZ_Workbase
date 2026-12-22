/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return, @typescript-eslint/require-await -- mock repository/DataSource kiểu any trong test */
import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import {
  NotFoundException,
  ConflictException,
  BadRequestException,
} from '@nestjs/common';
import { AssignmentGroupsService } from './assignment-groups.service';
import { AssignmentGroupConfig } from '../../database/entities/assignment-group-config.entity';
import { AssignmentGroupConfigDepartment } from '../../database/entities/assignment-group-config-department.entity';
import { AssignmentGroupConfigPosition } from '../../database/entities/assignment-group-config-position.entity';
import { User } from '../../database/entities/user.entity';
import { Department } from '../../database/entities/department.entity';
import { Position } from '../../database/entities/position.entity';
import { ApprovalStatus } from '../../common/enums/approval-status.enum';
import { AuditService } from '../audit/audit.service';

describe('AssignmentGroupsService', () => {
  let service: AssignmentGroupsService;

  // EntityManager trong transaction: ghi lại thứ tự lời gọi để kiểm tra "mọi bước nằm trong 1 transaction".
  const em = {
    findOne: jest.fn(),
    find: jest.fn(),
    create: jest.fn((_entity: unknown, v: unknown) => v),
    save: jest.fn(),
    update: jest.fn(),
    delete: jest.fn(),
    insert: jest.fn(),
  };
  const mockConfigRepo = {
    find: jest.fn(),
    findOne: jest.fn(),
    create: jest.fn((v) => v),
    save: jest.fn(),
    delete: jest.fn(),
    manager: {
      transaction: jest.fn(async (cb: (m: typeof em) => unknown) => cb(em)),
    },
  };
  const mockDeptRepo = {
    find: jest.fn(),
    create: jest.fn((v) => v),
    save: jest.fn(),
    delete: jest.fn(),
  };
  const mockPosRepo = {
    find: jest.fn(),
    create: jest.fn((v) => v),
    save: jest.fn(),
    delete: jest.fn(),
  };
  const mockUserRepo = {
    find: jest.fn(),
  };
  const mockAuditService = {
    logAction: jest.fn(),
    logActionAsync: jest.fn(),
  };

  beforeEach(async () => {
    jest.clearAllMocks();
    mockConfigRepo.findOne.mockReset();
    Object.values(em).forEach((fn) => fn.mockReset());
    em.create.mockImplementation((_entity: unknown, v: unknown) => v);
    // Mặc định: mọi department/position được hỏi đều tồn tại.
    em.find.mockImplementation(
      async (_entity: unknown, opts: { where: { id: { value: number[] } } }) =>
        (opts?.where?.id?.value ?? []).map((id: number) => ({ id })),
    );
    em.findOne.mockResolvedValue({
      id: 5,
      key: 'content_staff',
      isSystem: false,
    });

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AssignmentGroupsService,
        {
          provide: getRepositoryToken(AssignmentGroupConfig),
          useValue: mockConfigRepo,
        },
        {
          provide: getRepositoryToken(AssignmentGroupConfigDepartment),
          useValue: mockDeptRepo,
        },
        {
          provide: getRepositoryToken(AssignmentGroupConfigPosition),
          useValue: mockPosRepo,
        },
        { provide: getRepositoryToken(User), useValue: mockUserRepo },
        { provide: AuditService, useValue: mockAuditService },
      ],
    }).compile();

    service = module.get<AssignmentGroupsService>(AssignmentGroupsService);
  });

  describe('findOne', () => {
    it('báo lỗi NotFoundException nếu không tìm thấy config', async () => {
      mockConfigRepo.findOne.mockResolvedValue(null);
      await expect(service.findOne(999)).rejects.toThrow(NotFoundException);
    });
  });

  describe('create', () => {
    it('báo lỗi ConflictException nếu key đã tồn tại', async () => {
      mockConfigRepo.findOne.mockResolvedValue({ id: 1, key: 'sales' });
      await expect(
        service.create({ key: 'sales', name: 'Sales', departmentIds: [1] }),
      ).rejects.toThrow(ConflictException);
    });

    it('tạo config mới + replace departments/positions', async () => {
      mockConfigRepo.findOne
        .mockResolvedValueOnce(null) // check trùng key
        .mockResolvedValueOnce({ id: 5, key: 'content_staff' }); // findOne() cuối cùng để trả về
      em.save.mockResolvedValue({ id: 5, key: 'content_staff' });

      await service.create({
        key: 'content_staff',
        name: 'Content',
        departmentIds: [2],
        positionIds: [3],
      });

      expect(mockConfigRepo.manager.transaction).toHaveBeenCalledTimes(1);
      expect(em.delete).toHaveBeenCalledWith(AssignmentGroupConfigDepartment, {
        configId: 5,
      });
      expect(em.insert).toHaveBeenCalledWith(AssignmentGroupConfigDepartment, [
        { configId: 5, departmentId: 2 },
      ]);
      expect(em.delete).toHaveBeenCalledWith(AssignmentGroupConfigPosition, {
        configId: 5,
      });
      expect(em.insert).toHaveBeenCalledWith(AssignmentGroupConfigPosition, [
        { configId: 5, positionId: 3 },
      ]);
    });

    it('[B2-07] departmentId không tồn tại -> 400 TRƯỚC khi lưu config (không để lại config mồ côi chiếm key)', async () => {
      mockConfigRepo.findOne.mockResolvedValueOnce(null);
      em.find.mockImplementation(async (entity: unknown) =>
        entity === Department ? [] : [],
      );

      await expect(
        service.create({
          key: 'content_staff',
          name: 'Content',
          departmentIds: [999],
        }),
      ).rejects.toThrow(BadRequestException);
      expect(em.save).not.toHaveBeenCalled();
      expect(mockConfigRepo.save).not.toHaveBeenCalled();
      expect(em.insert).not.toHaveBeenCalled();
    });

    it('[B2-07] id lặp trong mảng ([2,2]) được khử trùng, không đụng UNIQUE(config_id, department_id)', async () => {
      mockConfigRepo.findOne
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce({ id: 5, key: 'k' });
      em.save.mockResolvedValue({ id: 5, key: 'k' });

      await service.create({
        key: 'k',
        name: 'K',
        departmentIds: [2, 2],
        positionIds: [3, 3],
      });

      expect(em.insert).toHaveBeenCalledWith(AssignmentGroupConfigDepartment, [
        { configId: 5, departmentId: 2 },
      ]);
      expect(em.insert).toHaveBeenCalledWith(AssignmentGroupConfigPosition, [
        { configId: 5, positionId: 3 },
      ]);
    });

    it('[B2-08] double click "Tạo": request sau đụng UNIQUE(key) -> 409 thay vì 500', async () => {
      mockConfigRepo.findOne.mockResolvedValue(null);
      em.save.mockRejectedValue(
        Object.assign(new Error('Duplicate entry'), {
          code: 'ER_DUP_ENTRY',
          errno: 1062,
        }),
      );

      await expect(
        service.create({ key: 'k', name: 'K', departmentIds: [1] }),
      ).rejects.toThrow(ConflictException);
    });
  });

  describe('update', () => {
    it('[B2-07] khoá dòng config FOR UPDATE + xoá/chèn phòng ban trong CÙNG transaction (2 PATCH song song chạy tuần tự)', async () => {
      mockConfigRepo.findOne.mockResolvedValue({
        id: 5,
        key: 'sales',
        name: 'Sales',
        isSystem: true,
      });

      await service.update(5, { departmentIds: [1, 2], positionIds: [] });

      expect(mockConfigRepo.manager.transaction).toHaveBeenCalledTimes(1);
      expect(em.findOne).toHaveBeenCalledWith(AssignmentGroupConfig, {
        where: { id: 5 },
        lock: { mode: 'pessimistic_write' },
      });
      const lockOrder = em.findOne.mock.invocationCallOrder[0];
      expect(em.delete.mock.invocationCallOrder[0]).toBeGreaterThan(lockOrder);
      expect(em.insert).toHaveBeenCalledWith(AssignmentGroupConfigDepartment, [
        { configId: 5, departmentId: 1 },
        { configId: 5, departmentId: 2 },
      ]);
      expect(mockDeptRepo.delete).not.toHaveBeenCalled();
    });

    it('[B2-07] phòng ban không tồn tại -> 400 và KHÔNG xoá danh sách phòng ban cũ (config không bị "trống trơn")', async () => {
      mockConfigRepo.findOne.mockResolvedValue({
        id: 5,
        key: 'sales',
        name: 'Sales',
      });
      em.find.mockImplementation(async (entity: unknown) =>
        entity === Department ? [{ id: 1 }] : [],
      );

      await expect(
        service.update(5, { departmentIds: [1, 404] }),
      ).rejects.toThrow(/404/);
      expect(em.delete).not.toHaveBeenCalled();
      expect(em.insert).not.toHaveBeenCalled();
    });

    it('[B2-07] position không tồn tại -> 400', async () => {
      mockConfigRepo.findOne.mockResolvedValue({
        id: 5,
        key: 'sales',
        name: 'Sales',
      });
      em.find.mockImplementation(
        async (
          entity: unknown,
          opts: { where: { id: { value: number[] } } },
        ) =>
          entity === Position ? [] : opts.where.id.value.map((id) => ({ id })),
      );

      await expect(
        service.update(5, { departmentIds: [1], positionIds: [77] }),
      ).rejects.toThrow(BadRequestException);
      expect(em.delete).not.toHaveBeenCalled();
    });

    it('chỉ UPDATE field gửi lên (không ghi đè tên/màu bằng bản đọc cũ)', async () => {
      mockConfigRepo.findOne.mockResolvedValue({
        id: 5,
        key: 'sales',
        name: 'Sales',
        color: '#111111',
      });

      await service.update(5, { color: '#222222', departmentIds: [1] });

      expect(em.update).toHaveBeenCalledWith(
        AssignmentGroupConfig,
        { id: 5 },
        { color: '#222222' },
      );
      expect(mockConfigRepo.save).not.toHaveBeenCalled();
    });
  });

  describe('remove', () => {
    it('báo lỗi BadRequestException nếu config là hệ thống (is_system=true)', async () => {
      mockConfigRepo.findOne.mockResolvedValue({
        id: 1,
        key: 'sales',
        isSystem: true,
      });
      await expect(service.remove(1)).rejects.toThrow(BadRequestException);
      expect(mockConfigRepo.delete).not.toHaveBeenCalled();
    });

    it('xoá được config không phải hệ thống', async () => {
      mockConfigRepo.findOne.mockResolvedValue({
        id: 9,
        key: 'custom',
        isSystem: false,
      });
      const result = await service.remove(9);
      expect(result).toEqual({ deleted: true });
      expect(mockConfigRepo.delete).toHaveBeenCalledWith(9);
    });
  });

  describe('resolveUsers', () => {
    it('báo lỗi NotFoundException nếu key không tồn tại', async () => {
      mockConfigRepo.findOne.mockResolvedValue(null);
      await expect(service.resolveUsers('unknown')).rejects.toThrow(
        NotFoundException,
      );
    });

    it('trả về RỖNG nếu config chưa cấu hình phòng ban nào (KHÔNG fallback all)', async () => {
      mockConfigRepo.findOne.mockResolvedValue({ id: 1, key: 'sales' });
      mockDeptRepo.find.mockResolvedValue([]);
      mockPosRepo.find.mockResolvedValue([]);

      const result = await service.resolveUsers('sales');

      expect(result).toEqual([]);
      expect(mockUserRepo.find).not.toHaveBeenCalled();
    });

    it('lọc theo department BẮT BUỘC, KHÔNG lọc position nếu config không có dòng position nào', async () => {
      mockConfigRepo.findOne.mockResolvedValue({ id: 1, key: 'sales' });
      mockDeptRepo.find.mockResolvedValue([
        { departmentId: 10 },
        { departmentId: 11 },
      ]);
      mockPosRepo.find.mockResolvedValue([]);
      mockUserRepo.find.mockResolvedValue([{ id: 1, name: 'A' }]);

      const result = await service.resolveUsers('sales');

      expect(result).toEqual([{ id: 1, name: 'A' }]);
      const whereArg = mockUserRepo.find.mock.calls[0][0].where;
      expect(whereArg.isActive).toBe(true);
      expect(whereArg.approvalStatus).toBe(ApprovalStatus.APPROVED);
      expect(whereArg.positionId).toBeUndefined();
    });

    it('lọc thêm theo position nếu config CÓ dòng position (content_staff)', async () => {
      mockConfigRepo.findOne.mockResolvedValue({ id: 3, key: 'content_staff' });
      mockDeptRepo.find.mockResolvedValue([{ departmentId: 20 }]);
      mockPosRepo.find.mockResolvedValue([{ positionId: 7 }]);
      mockUserRepo.find.mockResolvedValue([{ id: 2, name: 'Content Staff' }]);

      await service.resolveUsers('content_staff');

      const whereArg = mockUserRepo.find.mock.calls[0][0].where;
      expect(whereArg.positionId).toBeDefined();
    });
  });
});
