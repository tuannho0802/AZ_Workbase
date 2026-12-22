/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-argument -- mock repository/QueryBuilder kiểu any trong test */
/**
 * [B1] Rà soát module Khách hàng / Nạp - Rút: các case thao tác nhanh (double-click), thao tác đồng thời của
 * 2 người, dữ liệu đã vào Thùng rác giữa chừng, phân quyền theo id (IDOR) và dữ liệu đầu vào vượt giới hạn cột.
 * Mỗi `describe` ứng với 1 mã lỗi B1-xx trong báo cáo; các test này FAIL trên code trước khi sửa.
 */
import 'reflect-metadata';
import { BadRequestException } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { CustomersService } from './customers.service';
import { CustomersWithdrawalsService } from './customers-withdrawals.service';
import { CustomersBulkService } from './customers-bulk.service';
import { CustomersController } from './customers.controller';
import { CustomerAccessHelper } from './helpers/customer-access.helper';
import { CustomerNotFoundException } from './exceptions/customer.exceptions';
import { CreateDepositDto } from './dto/create-deposit.dto';
import { BulkAssignDto } from './dto/bulk-assign.dto';
import { UpdateAssignmentDto } from './dto/update-assignment.dto';
import {
  CustomerAssignment,
  AssignmentStatus,
} from '../../database/entities/customer-assignment.entity';
import { Deposit } from '../../database/entities/deposit.entity';
import { Withdrawal } from '../../database/entities/withdrawal.entity';
import { Role } from '../../common/enums/role.enum';
import { PermissionScope } from '../../database/entities/role-permission.entity';
import { BULK_TYPE_CUSTOMER_STATUS } from '../bulk-operations/bulk-operations.constants';

/** QueryBuilder giả: mọi method trả chính nó, ghi lại lời gọi. */
function chainQb(result: unknown = null) {
  const qb: Record<string, jest.Mock> = {};
  for (const m of [
    'select',
    'addSelect',
    'where',
    'andWhere',
    'orWhere',
    'leftJoin',
    'leftJoinAndSelect',
    'innerJoin',
    'orderBy',
    'addOrderBy',
    'offset',
    'limit',
    'skip',
    'take',
    'withDeleted',
    'update',
    'set',
    'whereInIds',
    'groupBy',
    'having',
    'setParameters',
  ]) {
    qb[m] = jest.fn(() => qb);
  }
  qb.getOne = jest.fn().mockResolvedValue(result);
  qb.getMany = jest.fn().mockResolvedValue(result ?? []);
  qb.getManyAndCount = jest.fn().mockResolvedValue([[], 0]);
  qb.execute = jest.fn().mockResolvedValue({});
  return qb;
}

describe('[B1] Customers / Deposits - race, double-submit, IDOR, trash', () => {
  let service: CustomersService;
  let customerRepo: any;
  let depositRepo: any;
  let assignmentRepo: any;
  let em: any;
  let userRepo: any;
  let audit: any;
  let notifications: any;
  let bulkOps: any;
  let updateQbs: Array<Record<string, jest.Mock>>;

  beforeEach(() => {
    updateQbs = [];
    userRepo = { find: jest.fn(), findOneBy: jest.fn() };
    assignmentRepo = {
      findOne: jest.fn(),
      find: jest.fn().mockResolvedValue([]),
      save: jest.fn((a: unknown) => Promise.resolve(a)),
      insert: jest.fn().mockResolvedValue({}),
    };
    depositRepo = {
      findOne: jest.fn(),
      remove: jest.fn((d: unknown) => Promise.resolve(d)),
      create: jest.fn((x: any) => ({ ...x })),
      save: jest.fn((x: any) => Promise.resolve({ id: 555, ...x })),
      createQueryBuilder: jest.fn(() => chainQb(null)),
    };
    customerRepo = {
      find: jest.fn(),
      save: jest.fn((c: unknown) => Promise.resolve(c)),
      createQueryBuilder: jest.fn(() => {
        const qb = chainQb({ id: 100 });
        updateQbs.push(qb);
        return qb;
      }),
      manager: {
        getRepository: jest.fn(() => userRepo),
        transaction: jest.fn((cb: (e: unknown) => unknown) =>
          Promise.resolve(cb(em)),
        ),
      },
    };
    em = {
      query: jest.fn().mockResolvedValue([]),
      getRepository: jest.fn((entity: unknown) => {
        if (entity === CustomerAssignment) return assignmentRepo;
        if (entity === Deposit) return depositRepo;
        return customerRepo;
      }),
      createQueryBuilder: jest.fn((...a: unknown[]) =>
        customerRepo.createQueryBuilder(...a),
      ),
    };
    depositRepo.manager = customerRepo.manager;
    audit = {
      logActionAsync: jest.fn(),
      findLastActorsForEntities: jest.fn().mockResolvedValue(new Map()),
    };
    notifications = {
      isEnabled: jest.fn().mockReturnValue(false),
      emit: jest.fn(),
    };
    bulkOps = {
      record: jest
        .fn()
        .mockResolvedValue({ operationId: 1, undoExpiresInSeconds: 300 }),
      readCustomerStamps: jest.fn().mockResolvedValue(new Map()),
      registerHandler: jest.fn(),
    };
    service = new CustomersService(
      customerRepo,
      {} as never, // notes
      depositRepo,
      {} as never, // withdrawals
      assignmentRepo,
      { createQueryBuilder: jest.fn(() => chainQb([])) } as never, // group memberships
      { findOne: jest.fn().mockResolvedValue({ id: 1 }) } as never, // statuses
      audit,
      {} as never, // permissions
      {} as never, // ui visibility
      notifications,
      {} as never, // utms
      bulkOps,
    );
  });

  // ───────────────────────── B1-01 ─────────────────────────
  describe('B1-01 IDOR: xoá phiếu nạp không kiểm phạm vi khách', () => {
    it('Manager (scope department) xoá phiếu nạp của khách NGOÀI phạm vi -> 404, KHÔNG xoá', async () => {
      depositRepo.findOne.mockResolvedValue({
        id: 9,
        customerId: 100,
        amount: 500,
      });
      customerRepo.createQueryBuilder.mockReturnValue(chainQb(null)); // ngoài phạm vi xem
      await expect(
        service.deleteDeposit(9, 3, Role.MANAGER, PermissionScope.DEPARTMENT),
      ).rejects.toBeInstanceOf(CustomerNotFoundException);
      expect(depositRepo.remove).not.toHaveBeenCalled();
      expect(audit.logActionAsync).not.toHaveBeenCalled();
    });

    it('khách TRONG phạm vi -> xoá bình thường + audit', async () => {
      depositRepo.findOne.mockResolvedValue({
        id: 9,
        customerId: 100,
        amount: 500,
      });
      await service.deleteDeposit(
        9,
        3,
        Role.MANAGER,
        PermissionScope.DEPARTMENT,
      );
      expect(depositRepo.remove).toHaveBeenCalled();
      expect(audit.logActionAsync).toHaveBeenCalledWith(
        3,
        'DELETE_DEPOSIT',
        'deposit',
        9,
        expect.anything(),
        null,
        undefined,
        undefined,
        { customerId: 100 },
      );
    });

    it('controller truyền role + scope xuống service', async () => {
      const svc = { deleteDeposit: jest.fn().mockResolvedValue({}) };
      const ctrl = new CustomersController(
        svc as never,
        {} as never,
        {} as never,
        {} as never,
        {} as never,
        {} as never,
        {} as never,
        {} as never,
      );
      await ctrl.deleteDeposit(
        9,
        { id: 3, role: Role.MANAGER },
        PermissionScope.DEPARTMENT,
      );
      expect(svc.deleteDeposit).toHaveBeenCalledWith(
        9,
        3,
        Role.MANAGER,
        PermissionScope.DEPARTMENT,
      );
    });
  });

  // ───────────────────────── B1-02 ─────────────────────────
  describe('B1-02 bulkAssign: id trùng trong payload', () => {
    beforeEach(() => {
      userRepo.find.mockResolvedValue([{ id: 5, name: 'S5', isActive: true }]);
      customerRepo.find.mockResolvedValue([
        { id: 100, departmentId: null, salesUserId: null, createdById: 1 },
      ]);
    });

    it('customerIds [100, 100] -> chỉ 1 lượt gán, đếm thành công = 1', async () => {
      const res = await service.bulkAssign(
        [100, 100],
        [5],
        1,
        Role.ADMIN,
        undefined,
        PermissionScope.ALL,
      );
      expect(assignmentRepo.insert).toHaveBeenCalledTimes(1);
      expect(assignmentRepo.insert.mock.calls[0][0]).toHaveLength(1);
      expect(res.success).toBe(1);
      expect(res.failed).toBe(0);
    });

    it('salesUserIds [5, 5] -> KHÔNG ném 400 "không tồn tại hoặc bị khóa: " (danh sách rỗng)', async () => {
      const res = await service.bulkAssign(
        [100],
        [5, 5],
        1,
        Role.ADMIN,
        undefined,
        PermissionScope.ALL,
      );
      expect(res.success).toBe(1);
      expect(assignmentRepo.insert.mock.calls[0][0]).toHaveLength(1);
    });
  });

  // ───────────────────────── B1-03 ─────────────────────────
  describe('B1-03 bulkAssign: 2 request chia cùng khách song song (double-click / 2 quản lý)', () => {
    beforeEach(() => {
      userRepo.find.mockResolvedValue([{ id: 5, name: 'S5', isActive: true }]);
    });

    it('đọc lại khách với khoá FOR UPDATE trong transaction; khách vừa được request khác đặt Sales chính -> KHÔNG ghi đè', async () => {
      customerRepo.find
        // đọc lần đầu (ngoài transaction): chưa có Sales chính
        .mockResolvedValueOnce([
          {
            id: 100,
            departmentId: null,
            salesUserId: null,
            assignedDate: null,
            createdById: 1,
          },
        ])
        // đọc lại sau khi khoá: request song song đã đặt Sales chính = 8
        .mockResolvedValueOnce([
          {
            id: 100,
            departmentId: null,
            salesUserId: 8,
            assignedDate: '2026-12-22',
            createdById: 1,
          },
        ]);

      const res = await service.bulkAssign(
        [100],
        [5],
        1,
        Role.ADMIN,
        undefined,
        PermissionScope.ALL,
      );

      expect(customerRepo.find).toHaveBeenLastCalledWith(
        expect.objectContaining({ lock: { mode: 'pessimistic_write' } }),
      );
      // không có câu UPDATE customers nào đặt salesUserId = 5 (lost update)
      const setCalls = updateQbs.flatMap((qb) =>
        qb.set.mock.calls.map((c) => c[0]),
      );
      expect(setCalls.find((v: any) => v.salesUserId === 5)).toBeUndefined();
      expect(
        bulkOps.record.mock.calls[0][1].payloadBefore.items[0],
      ).toMatchObject({ salesUserId: 8, touched: false });
      expect(res.success).toBe(1);
    });

    it('lượt gán ACTIVE cùng cặp vừa được request kia chèn -> đọc trong transaction, KHÔNG chèn trùng', async () => {
      customerRepo.find.mockResolvedValue([
        { id: 100, departmentId: null, salesUserId: 5, createdById: 1 },
      ]);
      // Chỉ lần đọc TRONG transaction mới thấy dòng do request song song vừa commit.
      assignmentRepo.find.mockImplementation(() =>
        Promise.resolve(
          customerRepo.manager.transaction.mock.calls.length > 0
            ? [
                {
                  customerId: 100,
                  assignedToId: 5,
                  status: AssignmentStatus.ACTIVE,
                },
              ]
            : [],
        ),
      );
      await service.bulkAssign(
        [100],
        [5],
        1,
        Role.ADMIN,
        undefined,
        PermissionScope.ALL,
      );
      expect(assignmentRepo.insert).not.toHaveBeenCalled();
    });

    it('Employee: khách đổi chủ giữa lúc đọc và lúc khoá -> bị từ chối, KHÔNG chèn', async () => {
      customerRepo.find
        .mockResolvedValueOnce([
          { id: 100, departmentId: null, salesUserId: null, createdById: 7 },
        ])
        .mockResolvedValueOnce([
          { id: 100, departmentId: null, salesUserId: 99, createdById: 7 },
        ]);
      const res = await service.bulkAssign(
        [100],
        [5],
        7,
        Role.EMPLOYEE,
        undefined,
        PermissionScope.OWN,
      );
      expect(res.success).toBe(0);
      expect(res.failed).toBe(1);
      expect(assignmentRepo.insert).not.toHaveBeenCalled();
      expect(bulkOps.record).not.toHaveBeenCalled();
      expect(audit.logActionAsync).not.toHaveBeenCalled();
    });

    it('khách bị xoá mềm giữa lúc đọc và lúc khoá -> thất bại "không tồn tại", KHÔNG chia', async () => {
      customerRepo.find
        .mockResolvedValueOnce([
          { id: 100, departmentId: null, salesUserId: null, createdById: 1 },
        ])
        .mockResolvedValueOnce([]);
      const res = await service.bulkAssign(
        [100],
        [5],
        1,
        Role.ADMIN,
        undefined,
        PermissionScope.ALL,
      );
      expect(res).toMatchObject({ success: 0, failed: 1, operationId: null });
      expect(res.errors[0]).toContain('không tồn tại');
      expect(assignmentRepo.insert).not.toHaveBeenCalled();
    });
  });

  // ───────────────────────── B1-04 ─────────────────────────
  describe('B1-04 reclaimAssignment: double-click / 2 lượt thu hồi song song / khách trong thùng rác', () => {
    const makeAssignment = (over: Record<string, unknown> = {}) => ({
      id: 10,
      customerId: 100,
      assignedById: 2,
      assignedToId: 7,
      status: AssignmentStatus.ACTIVE,
      customer: { id: 100, name: 'K', salesUserId: 5 },
      ...over,
    });

    it('bấm Thu hồi 2 lần: lần 2 đọc lại trong transaction thấy RECLAIMED -> 400, KHÔNG ghi/audit lần 2', async () => {
      assignmentRepo.findOne
        .mockResolvedValueOnce(makeAssignment())
        .mockResolvedValueOnce(
          makeAssignment({ status: AssignmentStatus.RECLAIMED }),
        );
      await expect(
        service.reclaimAssignment(10, 1, Role.ADMIN, PermissionScope.ALL),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(em.query).toHaveBeenCalledWith(
        expect.stringContaining('FOR UPDATE'),
        [100],
      );
      expect(assignmentRepo.save).not.toHaveBeenCalled();
      expect(audit.logActionAsync).not.toHaveBeenCalled();
    });

    it('thu hồi B trong lúc request khác vừa chuyển Sales chính sang B -> dùng dữ liệu ĐÃ khoá, Sales chính không kẹt ở người đã bị thu hồi', async () => {
      // Đọc đầu (cũ): Sales chính = 5 (A). Đọc lại sau khi khoá: A vừa bị thu hồi, Sales chính đã chuyển sang 7 (B).
      assignmentRepo.findOne
        .mockResolvedValueOnce(makeAssignment())
        .mockResolvedValueOnce(
          makeAssignment({ customer: { id: 100, name: 'K', salesUserId: 7 } }),
        );
      assignmentRepo.find.mockResolvedValue([]); // không còn lượt gán ACTIVE nào khác
      await service.reclaimAssignment(10, 1, Role.ADMIN, PermissionScope.ALL);
      expect(customerRepo.save).toHaveBeenCalledWith(
        expect.objectContaining({ id: 100, salesUserId: null }),
      );
    });

    it('chọn Sales chính kế tiếp: sắp theo assignedAt rồi id (tie-breaker, bulk insert cùng thời điểm)', async () => {
      assignmentRepo.findOne.mockResolvedValue(
        makeAssignment({ assignedToId: 5 }),
      );
      assignmentRepo.find.mockResolvedValue([{ assignedToId: 8 }]);
      await service.reclaimAssignment(10, 1, Role.ADMIN, PermissionScope.ALL);
      expect(assignmentRepo.find).toHaveBeenCalledWith(
        expect.objectContaining({ order: { assignedAt: 'ASC', id: 'ASC' } }),
      );
    });

    it('khách đã vào Thùng rác (relation customer = null) -> 404 rõ ràng thay vì TypeError 500', async () => {
      assignmentRepo.findOne.mockResolvedValue(
        makeAssignment({ customer: null }),
      );
      await expect(
        service.reclaimAssignment(10, 1, Role.ADMIN, PermissionScope.ALL),
      ).rejects.toBeInstanceOf(CustomerNotFoundException);
      expect(assignmentRepo.save).not.toHaveBeenCalled();
    });
  });

  // ───────────────────────── B1-05 ─────────────────────────
  describe('B1-05 updateAssignment: sửa đè lượt gán vừa bị thu hồi / khách trong thùng rác', () => {
    const base = () => ({
      id: 10,
      customerId: 100,
      assignedById: 2,
      assignedToId: 5,
      status: AssignmentStatus.ACTIVE,
      reason: 'cũ',
      customer: { id: 100, name: 'K', salesUserId: 5 },
    });

    it('lượt gán bị người khác thu hồi trong lúc đang sửa -> 400, KHÔNG save() đè status RECLAIMED về ACTIVE', async () => {
      assignmentRepo.findOne
        .mockResolvedValueOnce(base())
        .mockResolvedValueOnce({
          ...base(),
          status: AssignmentStatus.RECLAIMED,
        });
      await expect(
        service.updateAssignment(
          10,
          { reason: 'mới' },
          1,
          Role.ADMIN,
          PermissionScope.ALL,
        ),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(em.query).toHaveBeenCalledWith(
        expect.stringContaining('FOR UPDATE'),
        [100],
      );
      expect(assignmentRepo.save).not.toHaveBeenCalled();
      expect(customerRepo.save).not.toHaveBeenCalled();
    });

    it('kiểm trùng (đã có lượt gán ACTIVE cho người mới) chạy TRONG transaction đã khoá khách', async () => {
      userRepo.findOneBy.mockResolvedValue({ id: 7, isActive: true });
      assignmentRepo.findOne
        .mockResolvedValueOnce(base())
        .mockResolvedValueOnce(base())
        .mockResolvedValueOnce({ id: 20 }); // trùng
      await expect(
        service.updateAssignment(
          10,
          { assignedToId: 7 },
          1,
          Role.ADMIN,
          PermissionScope.ALL,
        ),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(em.query).toHaveBeenCalledWith(
        expect.stringContaining('FOR UPDATE'),
        [100],
      );
      expect(assignmentRepo.save).not.toHaveBeenCalled();
    });

    it('khách đã vào Thùng rác -> 404 thay vì TypeError 500 khi đổi người', async () => {
      userRepo.findOneBy.mockResolvedValue({ id: 7, isActive: true });
      assignmentRepo.findOne.mockResolvedValue({ ...base(), customer: null });
      await expect(
        service.updateAssignment(
          10,
          { assignedToId: 7 },
          1,
          Role.ADMIN,
          PermissionScope.ALL,
        ),
      ).rejects.toBeInstanceOf(CustomerNotFoundException);
    });
  });

  // ───────────────────────── B1-06 ─────────────────────────
  describe('B1-06 nạp/rút: bấm Lưu 2 lần tạo 2 phiếu y hệt', () => {
    it('createDeposit: đã có phiếu GIỐNG HỆT vừa tạo -> trả lại phiếu đó, KHÔNG lưu thêm, KHÔNG audit lần 2', async () => {
      const existing = {
        id: 41,
        customerId: 100,
        amount: 100,
        depositDate: '2026-12-22',
      };
      depositRepo.createQueryBuilder.mockReturnValue(chainQb(existing));
      const res = await service.createDeposit(
        100,
        { amount: 100, depositDate: '2026-12-22' },
        3,
        Role.ADMIN,
      );
      expect(res).toBe(existing);
      expect(depositRepo.save).not.toHaveBeenCalled();
      expect(audit.logActionAsync).not.toHaveBeenCalled();
      expect(em.query).toHaveBeenCalledWith(
        expect.stringContaining('FOR UPDATE'),
        [100],
      );
    });

    it('createDeposit: không trùng -> lưu, ngày cắt YYYY-MM-DD (giống phiếu rút)', async () => {
      const dupQb = chainQb(null);
      depositRepo.createQueryBuilder.mockReturnValue(dupQb);
      await service.createDeposit(
        100,
        { amount: 100, depositDate: '2026-12-22T17:00:00.000Z' },
        3,
        Role.ADMIN,
      );
      expect(depositRepo.save).toHaveBeenCalledWith(
        expect.objectContaining({ depositDate: '2026-12-22', createdById: 3 }),
      );
      expect(dupQb.andWhere).toHaveBeenCalledWith(
        expect.stringContaining('INTERVAL'),
      );
      expect(audit.logActionAsync).toHaveBeenCalledTimes(1);
    });

    it('createWithdrawal: đã có phiếu rút GIỐNG HỆT vừa tạo -> KHÔNG lưu thêm, KHÔNG audit', async () => {
      const wRepo: any = {
        create: jest.fn((x: any) => ({ ...x })),
        save: jest.fn(),
        createQueryBuilder: jest.fn(() => chainQb({ id: 77 })),
      };
      const wEm = {
        query: jest.fn().mockResolvedValue([]),
        getRepository: jest.fn(() => wRepo),
      };
      wRepo.manager = {
        transaction: jest.fn((cb: (e: unknown) => unknown) =>
          Promise.resolve(cb(wEm)),
        ),
      };
      const spy = jest
        .spyOn(CustomerAccessHelper, 'applyViewFilter')
        .mockImplementation((q) => q);
      const wService = new CustomersWithdrawalsService(
        wRepo,
        customerRepo,
        audit,
        {} as never,
      );
      const res = await wService.create(
        100,
        { amount: 50, withdrawalDate: '2026-12-22' },
        3,
        Role.ADMIN,
        PermissionScope.ALL,
      );
      expect(res).toEqual({ id: 77 });
      expect(wEm.getRepository).toHaveBeenCalledWith(Withdrawal);
      expect(wRepo.save).not.toHaveBeenCalled();
      expect(audit.logActionAsync).not.toHaveBeenCalled();
      spy.mockRestore();
    });
  });

  // ───────────────────────── B1-07 ─────────────────────────
  describe('B1-07 DTO: giá trị vượt giới hạn cột -> 400 thay vì 500 từ MySQL', () => {
    const errorsOf = async (
      cls: new () => object,
      plain: Record<string, unknown>,
    ) => (await validate(plainToInstance(cls, plain))).map((e) => e.property);

    it('CreateDepositDto: >2 số lẻ, quá lớn, broker > 100 ký tự', async () => {
      expect(
        await errorsOf(CreateDepositDto, {
          amount: 10.555,
          depositDate: '2026-12-22',
        }),
      ).toContain('amount');
      expect(
        await errorsOf(CreateDepositDto, {
          amount: 1e13,
          depositDate: '2026-12-22',
        }),
      ).toContain('amount');
      expect(
        await errorsOf(CreateDepositDto, {
          amount: 10,
          depositDate: '2026-12-22',
          broker: 'x'.repeat(101),
        }),
      ).toContain('broker');
      expect(
        await errorsOf(CreateDepositDto, {
          amount: 10.5,
          depositDate: '2026-12-22',
          broker: 'XM',
        }),
      ).toEqual([]);
    });

    it('BulkAssignDto: reason > 500 ký tự, id <= 0', async () => {
      expect(
        await errorsOf(BulkAssignDto, {
          customerIds: [1],
          salesUserIds: [2],
          reason: 'x'.repeat(501),
        }),
      ).toContain('reason');
      expect(
        await errorsOf(BulkAssignDto, { customerIds: [0], salesUserIds: [2] }),
      ).toContain('customerIds');
      expect(
        await errorsOf(BulkAssignDto, { customerIds: [1], salesUserIds: [-3] }),
      ).toContain('salesUserIds');
      expect(
        await errorsOf(BulkAssignDto, {
          customerIds: [1, 2],
          salesUserIds: [3],
          reason: 'ok',
        }),
      ).toEqual([]);
    });

    it('UpdateAssignmentDto: reason > 500 ký tự', async () => {
      expect(
        await errorsOf(UpdateAssignmentDto, { reason: 'x'.repeat(501) }),
      ).toContain('reason');
      expect(
        await errorsOf(UpdateAssignmentDto, { assignedToId: 0 }),
      ).toContain('assignedToId');
    });
  });

  // ───────────────────────── B1-08 ─────────────────────────
  describe('B1-08 phân trang ổn định: có tie-breaker customer.id', () => {
    it('getAssigned (sort updatedAt - bulk update cả lô cùng updated_at)', async () => {
      const qb = chainQb();
      customerRepo.createQueryBuilder.mockReturnValue(qb);
      await service.getAssigned({
        page: 2,
        limit: 20,
        userId: 1,
        userRole: Role.ADMIN,
        scope: PermissionScope.ALL,
      });
      expect(qb.orderBy).toHaveBeenCalledWith('customer.updatedAt', 'DESC');
      expect(qb.addOrderBy).toHaveBeenCalledWith('customer.id', 'DESC');
    });

    it('getUnassigned (sort createdAt - import cả lô cùng created_at)', async () => {
      const qb = chainQb();
      customerRepo.createQueryBuilder.mockReturnValue(qb);
      await service.getUnassigned(
        { page: 2, limit: 20 },
        1,
        Role.ADMIN,
        PermissionScope.ALL,
      );
      expect(qb.addOrderBy).toHaveBeenCalledWith('customer.id', 'DESC');
    });

    it('getTrash (sort deletedAt)', async () => {
      const qb = chainQb();
      customerRepo.createQueryBuilder.mockReturnValue(qb);
      await service.getTrash({ page: 2, limit: 20 });
      expect(qb.addOrderBy).toHaveBeenCalledWith('customer.id', 'DESC');
    });
  });

  // ───────────────────────── B1-09 ─────────────────────────
  describe('B1-09 hoàn tác hàng loạt: đọc trạng thái hiện tại phải khoá hàng', () => {
    it('undo status đọc customers bằng SELECT ... FOR UPDATE', async () => {
      const bulkEm = {
        query: jest
          .fn()
          .mockResolvedValue([{ id: 1, deleted_at: null, ut: '111' }]),
        createQueryBuilder: jest.fn(() => chainQb()),
      };
      const registered: Record<
        string,
        (e: unknown, c: unknown) => Promise<unknown>
      > = {};
      const ops = {
        registerHandler: jest.fn((t: string, h: any) => (registered[t] = h)),
      };
      const bulk = new CustomersBulkService(
        {} as never,
        {} as never,
        audit,
        ops as never,
      );
      bulk.onModuleInit();
      await registered[BULK_TYPE_CUSTOMER_STATUS](bulkEm, {
        undoneBy: 9,
        before: {
          items: [{ id: 1, status: 'new', closedDate: null, updatedById: 4 }],
        },
        after: { status: 'closed', stamps: [{ id: 1, ut: '111' }] },
      });
      expect(bulkEm.query.mock.calls[0][0]).toMatch(/FOR UPDATE\s*$/);
    });
  });
});
