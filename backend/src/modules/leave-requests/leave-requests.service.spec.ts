import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import {
  ConflictException,
  ForbiddenException,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import { Brackets, In, MoreThanOrEqual, Not } from 'typeorm';
import { LeaveRequestsService } from './leave-requests.service';
import {
  LeaveRequest,
  LeaveStatus,
  LeaveType,
} from '../../database/entities/leave-request.entity';
import { LeaveRequestAttachment } from '../../database/entities/leave-request-attachment.entity';
import { User } from '../../database/entities/user.entity';
import { Department } from '../../database/entities/department.entity';
import { DepartmentManager } from '../../database/entities/department-manager.entity';
import { Role } from '../../common/enums/role.enum';
import { PermissionScope } from '../../database/entities/role-permission.entity';
import { UploadsService } from '../uploads/uploads.service';
import { LeaveTypesService } from '../leave-types/leave-types.service';
import { AuditService } from '../audit/audit.service';
import { paginateByWeek } from '../../common/utils/week-window.util';

// Chỉ mock paginateByWeek (SQL GROUP BY thật nằm ngoài phạm vi unit test, đã có
// ở week-window.util) - giữ nguyên các export còn lại.
jest.mock('../../common/utils/week-window.util', () => ({
  ...jest.requireActual('../../common/utils/week-window.util'),
  paginateByWeek: jest.fn(),
}));

describe('LeaveRequestsService - Phan quyen duyet (PERMISSIONS.md muc 2.6)', () => {
  let service: LeaveRequestsService;

  // approve() chốt trạng thái + trừ phép trong 1 transaction (C-LEAVE-3) -
  // EntityManager giả trả về đúng các repo mock bên dưới để mọi assert cũ
  // trên mockLeaveRepo.update / mockUserRepo.decrement vẫn giữ nguyên.
  const mockTxManager: { getRepository: jest.Mock } = {
    getRepository: jest.fn((entity: unknown): any => (entity === User ? mockUserRepo : mockLeaveRepo)),
  };
  const mockLeaveRepo = {
    findOne: jest.fn(),
    create: jest.fn((x: any) => x),
    save: jest.fn(),
    createQueryBuilder: jest.fn(),
    count: jest.fn(),
    update: jest.fn(),
    delete: jest.fn(),
    manager: {
      transaction: jest.fn(async (cb: (em: any) => Promise<unknown>) => cb(mockTxManager)),
    },
  };
  const mockUserRepo = {
    decrement: jest.fn(),
    increment: jest.fn(),
  };
  // ⚠️ MỚI: isEligibleApprover()/getManagedDepartmentIds() giờ lấy
  // DepartmentManagerRepository qua `departmentRepo.manager.getRepository
  // (DepartmentManager)` (bảng nhiều-nhiều department_managers, thay cho
  // `departmentRepo.findOne/find({where:{managerUserId}})` cũ) - xem
  // leave-requests.service.ts.
  const mockDepartmentManagerRepo = {
    findOne: jest.fn(),
    find: jest.fn(),
  };
  const mockDepartmentRepo = {
    manager: {
      getRepository: jest.fn(() => mockDepartmentManagerRepo),
    },
  };
  const mockAttachmentRepo = {
    create: jest.fn(),
    save: jest.fn(),
    find: jest.fn(),
    remove: jest.fn(),
  };
  const mockUploadsService = {
    getLimits: jest.fn().mockResolvedValue({
      avatarMaxSizeKb: 1024,
      leaveAttachmentMaxSizeKb: 1536,
      leaveAttachmentMaxCount: 5,
    }),
    assertUploadedSizeWithinLimit: jest.fn().mockResolvedValue(undefined),
    signAttachmentGetUrl: jest
      .fn()
      .mockResolvedValue('https://signed.example/att'),
    deleteObject: jest.fn().mockResolvedValue(undefined),
    leaveAttachmentsBucket: 'az-imgs-leave-request-workbase',
  };
  // pendingRequest() dùng leaveType='annual' - mock luôn trả deductsAnnualBalance
  // true (khớp seed CreateLeaveTypes1781500000000), đúng hành vi cũ (ANNUAL
  // trừ annualLeaveBalance khi duyệt). Không test nào ở file này assert số
  // lần gọi decrement() cụ thể, chỉ cần getByCode() không throw.
  const mockLeaveTypesService = {
    getByCode: jest
      .fn()
      .mockResolvedValue({ code: 'annual', deductsAnnualBalance: true }),
    assertExists: jest.fn().mockResolvedValue({
      code: 'annual',
      deductsAnnualBalance: true,
      isPaid: true,
    }),
  };
  // ⚠️ MỚI: LeaveRequestsService giờ inject AuditService (ghi log tạo/duyệt/
  // từ chối/huỷ đơn) - mock rỗng, không có test nào ở file này assert lời
  // gọi audit cụ thể, chỉ cần constructor resolve được.
  const mockAuditService = {
    logActionAsync: jest.fn(),
    logAction: jest.fn(),
  };

  const buildQueryBuilderMock = (result: any[]) => {
    const qb: any = {
      leftJoinAndSelect: jest.fn().mockReturnThis(),
      withDeleted: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      orderBy: jest.fn().mockReturnThis(),
      take: jest.fn().mockReturnThis(),
      // Đếm attachmentCount ở findAll()/findPending()/findHistory() (xem
      // LeaveRequest.attachmentCount) - mock chain, không cần test giá trị
      // COUNT thật (đã có SQL thật chạy trong `nest build`/E2E ngoài phạm
      // vi unit test này).
      loadRelationCountAndMap: jest.fn().mockReturnThis(),
      getMany: jest.fn().mockResolvedValue(result),
    };
    return qb;
  };

  beforeEach(async () => {
    jest.clearAllMocks();
    // Chuyển trạng thái/sửa đơn giờ dùng UPDATE có điều kiện (LR-RACE-01..05)
    // - mặc định coi như request này "thắng" (affected = 1).
    mockLeaveRepo.update.mockResolvedValue({ affected: 1 });
    // Trừ phép có điều kiện (balance >= totalDays) - mặc định đủ phép.
    mockUserRepo.decrement.mockResolvedValue({ affected: 1 });
    // Mặc định không có đơn KHÁC dùng chung object ảnh (C-LEAVE-1b).
    mockAttachmentRepo.find.mockResolvedValue([]);

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        LeaveRequestsService,
        { provide: getRepositoryToken(LeaveRequest), useValue: mockLeaveRepo },
        { provide: getRepositoryToken(User), useValue: mockUserRepo },
        {
          provide: getRepositoryToken(Department),
          useValue: mockDepartmentRepo,
        },
        {
          provide: getRepositoryToken(LeaveRequestAttachment),
          useValue: mockAttachmentRepo,
        },
        { provide: UploadsService, useValue: mockUploadsService },
        { provide: LeaveTypesService, useValue: mockLeaveTypesService },
        { provide: AuditService, useValue: mockAuditService },
      ],
    }).compile();

    service = module.get<LeaveRequestsService>(LeaveRequestsService);
  });

  it('nen khoi tao thanh cong service', () => {
    expect(service).toBeDefined();
  });

  const pendingRequest = (
    requesterRole: string,
    requesterDepartmentId: number | null,
    requesterLeaveApproverId: number | null = null,
  ) => ({
    id: 1,
    status: LeaveStatus.PENDING,
    leaveType: LeaveType.ANNUAL,
    totalDays: 1,
    requesterId: 100,
    requester: {
      id: 100,
      role: requesterRole,
      departmentId: requesterDepartmentId,
      leaveApproverId: requesterLeaveApproverId,
    },
  });

  // ⚠️ CẬP NHẬT (22/9): create() KHÔNG còn conflict/overlap check nữa (bypass
  // theo yêu cầu chủ dự án - xem comment "BYPASS" trong create()). Test cũ ở
  // đây từng khoá hành vi "vẫn conflict" cho vài case - nay đảo ngược lại
  // thành "không còn chặn nữa" để khoá đúng hành vi MỚI, tránh regression vô
  // tình bật lại chặn trong tương lai.
  describe('create() - KHONG con chan trung lich (bypass 22/9)', () => {
    const meetClientType = {
      code: 'meet_client',
      deductsAnnualBalance: false,
      name: 'Gặp khách',
    };

    beforeEach(() => {
      mockLeaveTypesService.assertExists.mockResolvedValue(meetClientType);
      mockAttachmentRepo.create.mockImplementation((x: any) => x);
      mockAttachmentRepo.save.mockResolvedValue([]);
      mockLeaveRepo.save.mockResolvedValue({
        id: 20,
        totalDays: 0.5,
        startDate: '2026-09-18',
        endDate: '2026-09-18',
      });
    });

    it('da co don Nua ngay (Sang) CUNG NGAY, tao them Nua ngay (Sang) TRUNG BUOI -> KHONG con bi chan', async () => {
      await expect(
        service.create(
          {
            leaveType: 'meet_client',
            startDate: '2026-09-18',
            endDate: '2026-09-18',
            duration: 'half_day_am',
            reason: 'gap khach ten: tuyen',
          },
          100,
        ),
      ).resolves.toBeDefined();

      // createQueryBuilder KHÔNG còn được gọi ở create() nữa (đã bỏ hẳn bước
      // query overlap, không chỉ bỏ bước chặn) - khoá luôn để bắt regression
      // nếu ai đó lỡ thêm lại logic đọc overlapping mà quên bỏ query.
      expect(mockLeaveRepo.createQueryBuilder).not.toHaveBeenCalled();
      expect(mockLeaveRepo.save).toHaveBeenCalled();
    });

    it('da co don FULL DAY cung ngay (kieu KHAC han), tao them Nua ngay (Chieu) -> KHONG con bi chan', async () => {
      await expect(
        service.create(
          {
            leaveType: 'meet_client',
            startDate: '2026-09-18',
            endDate: '2026-09-18',
            duration: 'half_day_pm',
            reason: 'gap khach ten: tuyen',
          },
          100,
        ),
      ).resolves.toBeDefined();
    });

    it('khong co don nao trung ngay -> tao binh thuong nhu truoc gio', async () => {
      await expect(
        service.create(
          {
            leaveType: 'meet_client',
            startDate: '2026-09-19',
            endDate: '2026-09-19',
            duration: 'half_day_pm',
            reason: 'gap khach ten: tuyen',
          },
          100,
        ),
      ).resolves.toBeDefined();
    });
  });

  describe('update() - sua don (User bao lo set sai ngay, PERMISSIONS.md muc 2.6)', () => {
    const annualType = { code: 'annual', deductsAnnualBalance: true };
    const unpaidType = { code: 'unpaid', deductsAnnualBalance: false };

    beforeEach(() => {
      mockLeaveTypesService.getByCode.mockResolvedValue(annualType);
      mockLeaveTypesService.assertExists.mockResolvedValue(unpaidType);
      (mockUserRepo as any).increment = jest.fn();
      (mockUserRepo as any).findOne = jest.fn();
    });

    it('khong tim thay don -> NotFoundException', async () => {
      mockLeaveRepo.findOne.mockResolvedValue(null);
      await expect(
        service.update(999, { startDate: '2026-09-01' }, 1, Role.ADMIN, 'all'),
      ).rejects.toThrow(NotFoundException);
    });

    it('don da CANCELLED -> khong cho sua (BadRequestException)', async () => {
      mockLeaveRepo.findOne.mockResolvedValue({
        id: 1,
        status: LeaveStatus.CANCELLED,
        requester: { departmentId: 1, leaveApproverId: null },
      });
      await expect(
        service.update(1, { startDate: '2026-09-01' }, 1, Role.ADMIN, 'all'),
      ).rejects.toThrow(BadRequestException);
    });

    it('editor khong du quyen (khong phai admin, scope khong khop) -> ForbiddenException', async () => {
      mockLeaveRepo.findOne.mockResolvedValue({
        id: 1,
        status: LeaveStatus.PENDING,
        requesterId: 100,
        leaveType: 'annual',
        totalDays: 1,
        duration: 'full_day',
        requester: { departmentId: 1, leaveApproverId: null },
      });
      mockDepartmentManagerRepo.find.mockResolvedValue([]);
      await expect(
        service.update(
          1,
          { startDate: '2026-09-01' },
          200,
          Role.MANAGER,
          PermissionScope.DEPARTMENT,
        ),
      ).rejects.toThrow(ForbiddenException);
    });

    it('admin sua ngay 1 don PENDING - khong dung den balance (chua tung approve)', async () => {
      const request = {
        id: 1,
        status: LeaveStatus.PENDING,
        requesterId: 100,
        leaveType: 'annual',
        startDate: '2026-09-01',
        endDate: '2026-09-01',
        duration: 'full_day',
        totalDays: 1,
        reason: 'ly do cu',
        requester: { departmentId: 1, leaveApproverId: null },
      };
      mockLeaveRepo.findOne.mockResolvedValue(request);
      mockLeaveRepo.save.mockImplementation((x: any) => x);

      const result = await service.update(
        1,
        { startDate: '2026-09-05', endDate: '2026-09-05' },
        1,
        Role.ADMIN,
        'all',
      );

      expect(result.startDate.getTime()).toBe(new Date('2026-09-05').getTime());
      expect(mockUserRepo.decrement).not.toHaveBeenCalled();
      expect((mockUserRepo as any).increment).not.toHaveBeenCalled();
    });

    it('admin sua ngay 1 don APPROVED (van cung loai phep tru phep nam) -> hoan cu, tru lai moi', async () => {
      const request = {
        id: 1,
        status: LeaveStatus.APPROVED,
        requesterId: 100,
        leaveType: 'annual',
        startDate: '2026-09-01',
        endDate: '2026-09-01',
        duration: 'full_day',
        totalDays: 1,
        reason: 'ly do cu',
        requester: { departmentId: 1, leaveApproverId: null },
      };
      mockLeaveRepo.findOne.mockResolvedValue(request);
      mockLeaveRepo.save.mockImplementation((x: any) => x);
      (mockUserRepo as any).findOne.mockResolvedValue({
        id: 100,
        annualLeaveBalance: 10,
      });

      // Doi sang 2 ngay (2026-09-05 -> 2026-09-06) -> totalDays moi = 2.
      const result = await service.update(
        1,
        { startDate: '2026-09-05', endDate: '2026-09-06' },
        1,
        Role.ADMIN,
        'all',
      );

      expect((mockUserRepo as any).increment).toHaveBeenCalledWith(
        { id: 100 },
        'annualLeaveBalance',
        1, // hoan lai totalDays CU
      );
      expect(mockUserRepo.decrement).toHaveBeenCalledWith(
        { id: 100 },
        'annualLeaveBalance',
        2, // tru lai totalDays MOI
      );
      expect(result.totalDays).toBe(2);
    });

    it('admin sua APPROVED khong du phep nam moi -> BadRequestException, KHONG dung toi balance/don (LR-RACE-04)', async () => {
      const request = {
        id: 1,
        status: LeaveStatus.APPROVED,
        requesterId: 100,
        leaveType: 'annual',
        startDate: '2026-09-01',
        endDate: '2026-09-01',
        duration: 'full_day',
        totalDays: 1,
        reason: 'ly do cu',
        requester: { departmentId: 1, leaveApproverId: null },
      };
      mockLeaveRepo.findOne.mockResolvedValue(request);
      (mockUserRepo as any).findOne.mockResolvedValue({
        id: 100,
        annualLeaveBalance: 0, // + 1 ngay se duoc hoan = 1 < 5 ngay moi
      });

      await expect(
        service.update(
          1,
          { startDate: '2026-09-05', endDate: '2026-09-09' }, // 5 ngay
          1,
          Role.ADMIN,
          'all',
        ),
      ).rejects.toThrow(/Còn lại: 1 ngày, cần: 5 ngày/);

      // Kiem tra du phep TRUOC khi ghi -> khong hoan/tru tam roi tra lai nua.
      expect((mockUserRepo as any).increment).not.toHaveBeenCalled();
      expect(mockUserRepo.decrement).not.toHaveBeenCalled();
      expect(mockLeaveRepo.update).not.toHaveBeenCalled();
    });

    it('LR-RACE-04: 2 lan sua cung luc - lan thua (affected=0) nhan 409, KHONG hoan/tru phep', async () => {
      mockLeaveRepo.findOne.mockResolvedValue({
        id: 1,
        status: LeaveStatus.APPROVED,
        requesterId: 100,
        leaveType: 'annual',
        startDate: '2026-09-01',
        endDate: '2026-09-01',
        duration: 'full_day',
        totalDays: 1,
        requester: { departmentId: 1, leaveApproverId: null },
      });
      (mockUserRepo as any).findOne.mockResolvedValue({ id: 100, annualLeaveBalance: 10 });
      mockLeaveRepo.update.mockResolvedValue({ affected: 0 });

      await expect(
        service.update(1, { startDate: '2026-09-05', endDate: '2026-09-06' }, 1, Role.ADMIN, 'all'),
      ).rejects.toThrow(ConflictException);
      expect(mockLeaveRepo.update).toHaveBeenCalledWith(
        expect.objectContaining({ id: 1, status: LeaveStatus.APPROVED, leaveType: 'annual', totalDays: 1 }),
        expect.objectContaining({ totalDays: 2 }),
      );
      expect((mockUserRepo as any).increment).not.toHaveBeenCalled();
      expect(mockUserRepo.decrement).not.toHaveBeenCalled();
    });

    it('admin doi loai phep APPROVED tu annual (tru phep) sang unpaid (khong tru) -> chi hoan, khong tru lai', async () => {
      const request = {
        id: 1,
        status: LeaveStatus.APPROVED,
        requesterId: 100,
        leaveType: 'annual',
        startDate: '2026-09-01',
        endDate: '2026-09-01',
        duration: 'full_day',
        totalDays: 1,
        reason: 'ly do cu',
        requester: { departmentId: 1, leaveApproverId: null },
      };
      mockLeaveRepo.findOne.mockResolvedValue(request);
      mockLeaveRepo.save.mockImplementation((x: any) => x);

      const result = await service.update(
        1,
        { leaveType: 'unpaid' },
        1,
        Role.ADMIN,
        'all',
      );

      expect((mockUserRepo as any).increment).toHaveBeenCalledWith(
        { id: 100 },
        'annualLeaveBalance',
        1,
      );
      expect(mockUserRepo.decrement).not.toHaveBeenCalled();
      expect(result.leaveType).toBe('unpaid');
    });

    it('ngay bat dau sau ngay ket thuc -> BadRequestException', async () => {
      mockLeaveRepo.findOne.mockResolvedValue({
        id: 1,
        status: LeaveStatus.PENDING,
        requesterId: 100,
        leaveType: 'annual',
        startDate: '2026-09-01',
        endDate: '2026-09-01',
        duration: 'full_day',
        totalDays: 1,
        requester: { departmentId: 1, leaveApproverId: null },
      });
      await expect(
        service.update(
          1,
          { startDate: '2026-09-10', endDate: '2026-09-05' },
          1,
          Role.ADMIN,
          'all',
        ),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe('approve() - dung bang role-cap da chot', () => {
    it('nem NotFoundException neu khong tim thay don', async () => {
      mockLeaveRepo.findOne.mockResolvedValue(null);
      await expect(service.approve(999, 1, Role.ADMIN, 'all')).rejects.toThrow(
        NotFoundException,
      );
    });

    it('nem BadRequestException neu don khong o trang thai PENDING', async () => {
      mockLeaveRepo.findOne.mockResolvedValue({
        ...pendingRequest(Role.EMPLOYEE, 1),
        status: LeaveStatus.APPROVED,
      });
      await expect(service.approve(1, 1, Role.ADMIN, 'all')).rejects.toThrow(
        BadRequestException,
      );
    });

    it('nguoi gui da bi XOA CUNG (requesterId NULL) -> khong duyet duoc, khong dung balance', async () => {
      mockLeaveRepo.findOne.mockResolvedValue({
        ...pendingRequest(Role.EMPLOYEE, 1),
        requesterId: null,
        requester: null,
        requesterSnapshotId: 7,
        requesterSnapshotName: 'Nhan vien cu',
      });
      await expect(service.approve(1, 1, Role.ADMIN, 'all')).rejects.toThrow(/xoá vĩnh viễn/);
      expect(mockLeaveRepo.save).not.toHaveBeenCalled();
    });

    it('nguoi xin nghi la ADMIN: admin khac duyet duoc', async () => {
      mockLeaveRepo.findOne.mockResolvedValue(pendingRequest(Role.ADMIN, null));
      mockLeaveRepo.save.mockImplementation((r: any) => Promise.resolve(r));
      await expect(
        service.approve(1, 2, Role.ADMIN, 'all'),
      ).resolves.toBeDefined();
    });

    it('nguoi xin nghi la MANAGER: employee KHONG duoc duyet', async () => {
      mockLeaveRepo.findOne.mockResolvedValue(pendingRequest(Role.MANAGER, 1));
      await expect(service.approve(1, 9, Role.EMPLOYEE)).rejects.toThrow(
        ForbiddenException,
      );
    });

    it('nguoi xin nghi la EMPLOYEE: manager DUNG phong ban quan ly -> duyet duoc', async () => {
      mockLeaveRepo.findOne.mockResolvedValue(pendingRequest(Role.EMPLOYEE, 3));
      mockDepartmentManagerRepo.findOne.mockResolvedValue({
        departmentId: 3,
        userId: 7,
      });
      mockLeaveRepo.save.mockImplementation((r: any) => Promise.resolve(r));

      await expect(
        service.approve(1, 7, Role.MANAGER, 'department'),
      ).resolves.toBeDefined();
      expect(mockDepartmentManagerRepo.findOne).toHaveBeenCalledWith(
        expect.objectContaining({ where: { departmentId: 3, userId: 7 } }),
      );
    });

    it('nguoi xin nghi la EMPLOYEE: manager KHAC phong ban quan ly -> ForbiddenException', async () => {
      mockLeaveRepo.findOne.mockResolvedValue(pendingRequest(Role.EMPLOYEE, 3));
      mockDepartmentManagerRepo.findOne.mockResolvedValue(null);

      await expect(
        service.approve(1, 7, Role.MANAGER, 'department'),
      ).rejects.toThrow(ForbiddenException);
      expect(mockLeaveRepo.save).not.toHaveBeenCalled();
    });

    it('nguoi xin nghi la EMPLOYEE chua co departmentId: manager KHONG duyet duoc', async () => {
      mockLeaveRepo.findOne.mockResolvedValue(
        pendingRequest(Role.EMPLOYEE, null),
      );
      await expect(
        service.approve(1, 7, Role.MANAGER, 'department'),
      ).rejects.toThrow(ForbiddenException);
      expect(mockDepartmentManagerRepo.findOne).not.toHaveBeenCalled();
    });

    it('nguoi xin nghi la EMPLOYEE: assistant duyet duoc bat ky phong ban nao', async () => {
      mockLeaveRepo.findOne.mockResolvedValue(pendingRequest(Role.EMPLOYEE, 3));
      mockLeaveRepo.save.mockImplementation((r: any) => Promise.resolve(r));

      await expect(
        service.approve(1, 9, Role.ASSISTANT, 'all'),
      ).resolves.toBeDefined();
      expect(mockDepartmentManagerRepo.findOne).not.toHaveBeenCalled();
    });
    it('custom role + PermissionScope.DEPARTMENT -> kiểm tra theo department (chuẩn mới)', async () => {
      mockLeaveRepo.findOne.mockResolvedValue(pendingRequest(Role.EMPLOYEE, 3));
      mockDepartmentManagerRepo.findOne.mockResolvedValue({
        departmentId: 3,
        userId: 7,
      });
      mockLeaveRepo.save.mockImplementation((r: any) => Promise.resolve(r));

      await expect(
        service.approve(1, 7, 'custom_approver', PermissionScope.DEPARTMENT),
      ).resolves.toBeDefined();
      expect(mockDepartmentManagerRepo.findOne).toHaveBeenCalledWith(
        expect.objectContaining({ where: { departmentId: 3, userId: 7 } }),
      );
    });

    it('custom role + không có scope -> từ chối (không có fallback)', async () => {
      mockLeaveRepo.findOne.mockResolvedValue(pendingRequest(Role.EMPLOYEE, 3));

      await expect(
        service.approve(1, 7, 'custom_approver', null),
      ).rejects.toThrow(ForbiddenException);
      expect(mockDepartmentManagerRepo.findOne).not.toHaveBeenCalled();
    });

    // ── Ngoại lệ leave_approver_id (migration AddLeaveApproverOverrideToUsers) ──
    it('ngoai le leaveApproverId: requester KHAC phong ban Manager nhung duoc gan rieng -> duyet duoc, KHONG can query department', async () => {
      mockLeaveRepo.findOne.mockResolvedValue(
        pendingRequest(Role.ASSISTANT, 99, 7),
      );
      mockLeaveRepo.save.mockImplementation((r: any) => Promise.resolve(r));

      await expect(
        service.approve(1, 7, Role.MANAGER, 'department'),
      ).resolves.toBeDefined();
      // Uu tien check leaveApproverId TRUOC - khong can query department khi da khop
      expect(mockDepartmentManagerRepo.findOne).not.toHaveBeenCalled();
    });

    it('ngoai le leaveApproverId: gan cho Manager KHAC (khong phai nguoi dang duyet) -> van fallback ve rule phong ban, khong khop -> ForbiddenException', async () => {
      mockLeaveRepo.findOne.mockResolvedValue(
        pendingRequest(Role.ASSISTANT, 99, 999),
      );
      mockDepartmentManagerRepo.findOne.mockResolvedValue(null);

      await expect(
        service.approve(1, 7, Role.MANAGER, 'department'),
      ).rejects.toThrow(ForbiddenException);
    });
  });

  describe('reject() - cung rule role-cap voi approve()', () => {
    it('nem BadRequestException neu khong co ly do', async () => {
      mockLeaveRepo.findOne.mockResolvedValue(pendingRequest(Role.EMPLOYEE, 3));
      mockDepartmentManagerRepo.findOne.mockResolvedValue({
        departmentId: 3,
        userId: 7,
      });

      await expect(
        service.reject(1, 7, '   ', Role.MANAGER, 'department'),
      ).rejects.toThrow(BadRequestException);
    });

    it('manager KHAC phong ban -> ForbiddenException du co ly do hop le', async () => {
      mockLeaveRepo.findOne.mockResolvedValue(pendingRequest(Role.EMPLOYEE, 3));
      mockDepartmentManagerRepo.findOne.mockResolvedValue(null);

      await expect(
        service.reject(1, 7, 'Khong du nhan su', Role.MANAGER, 'department'),
      ).rejects.toThrow(ForbiddenException);
    });
  });

  describe('findPending()/findHistory() - loc theo VIEWER_SEES_REQUESTER_ROLES + phong ban Manager', () => {
    it('EMPLOYEE goi findPending -> tra ve [] ngay, khong query DB', async () => {
      const result = await service.findPending(1, Role.EMPLOYEE);
      expect(result).toEqual([]);
      expect(mockLeaveRepo.createQueryBuilder).not.toHaveBeenCalled();
    });

    it('MANAGER goi findPending: ap them filter (phong ban dang quan ly HOAC ngoai le leaveApproverId)', async () => {
      const qb = buildQueryBuilderMock([]);
      mockLeaveRepo.createQueryBuilder.mockReturnValue(qb);
      mockDepartmentManagerRepo.find.mockResolvedValue([{ departmentId: 3 }]);

      await service.findPending(7, Role.MANAGER, 'department');

      // Khi CÓ phòng ban đang quản lý, filter gộp bằng Brackets (department
      // IN (...) OR leaveApproverId = viewerId) - không còn là 1 chuỗi
      // andWhere đơn thuần như trước, nên chỉ assert được đã áp thêm đúng 1
      // lớp filter (nội dung cụ thể bên trong Brackets được test riêng ở
      // các case approve()/reject() vì đó mới là nơi thực thi logic quyền).
      expect(qb.andWhere).toHaveBeenCalledTimes(1);
      expect(qb.andWhere.mock.calls[0][0]).toBeInstanceOf(Brackets);
    });

    it('MANAGER chua quan ly phong ban nao NHUNG co nguoi gan ngoai le -> van query theo leaveApproverId, khong tra ve [] som', async () => {
      const qb = buildQueryBuilderMock([]);
      mockLeaveRepo.createQueryBuilder.mockReturnValue(qb);
      mockDepartmentManagerRepo.find.mockResolvedValue([]);

      const result = await service.findPending(7, Role.MANAGER, 'department');

      expect(result).toEqual([]);
      expect(qb.andWhere).toHaveBeenCalledWith(
        'requester.leaveApproverId = :viewerId',
        { viewerId: 7 },
      );
      expect(qb.getMany).toHaveBeenCalled();
    });

    it('ADMIN goi findPending: thay moi role, khong filter phong ban', async () => {
      const qb = buildQueryBuilderMock([]);
      mockLeaveRepo.createQueryBuilder.mockReturnValue(qb);

      await service.findPending(1, Role.ADMIN, 'all');

      expect(qb.andWhere).not.toHaveBeenCalledWith(
        expect.stringContaining('requester.role IN'),
      );
      expect(mockDepartmentManagerRepo.find).not.toHaveBeenCalled();
    });
  });

  describe('attachmentCount - dem so anh dinh kem trong list (khong can bam vao tung don)', () => {
    it('findAll() goi loadRelationCountAndMap dung field leave.attachments -> leave.attachmentCount', async () => {
      const qb = buildQueryBuilderMock([]);
      mockLeaveRepo.createQueryBuilder.mockReturnValue(qb);

      await service.findAll(5);

      expect(qb.loadRelationCountAndMap).toHaveBeenCalledWith(
        'leave.attachmentCount',
        'leave.attachments',
      );
      expect(qb.where).toHaveBeenCalledWith(
        'leave.requesterId = :userId',
        { userId: 5 },
      );
    });

    it('findPending() goi loadRelationCountAndMap dung field', async () => {
      const qb = buildQueryBuilderMock([]);
      mockLeaveRepo.createQueryBuilder.mockReturnValue(qb);

      await service.findPending(1, Role.ADMIN, 'all');

      expect(qb.loadRelationCountAndMap).toHaveBeenCalledWith(
        'leave.attachmentCount',
        'leave.attachments',
      );
    });

    it('findHistory() goi loadRelationCountAndMap dung field', async () => {
      const qb = buildQueryBuilderMock([]);
      mockLeaveRepo.createQueryBuilder.mockReturnValue(qb);

      await service.findHistory(1, Role.ADMIN, 'all');

      expect(qb.loadRelationCountAndMap).toHaveBeenCalledWith(
        'leave.attachmentCount',
        'leave.attachments',
      );
    });
  });

  describe('getAttachmentViewUrls() - ai duoc xem anh dinh kem', () => {
    const withAttachments = () => ({
      ...pendingRequest(Role.EMPLOYEE, 3),
      attachments: [{ id: 11, objectKey: 'leave-attachments/100/a.jpg' }],
    });

    it('chu don xem duoc du scope null', async () => {
      mockLeaveRepo.findOne.mockResolvedValue(withAttachments());
      const res = await service.getAttachmentViewUrls(1, 100, Role.EMPLOYEE, null);
      expect(res).toEqual([
        { id: 11, key: 'leave-attachments/100/a.jpg', url: 'https://signed.example/att' },
      ]);
    });

    it('manager DUNG phong ban (scope=department) xem duoc', async () => {
      mockLeaveRepo.findOne.mockResolvedValue(withAttachments());
      mockDepartmentManagerRepo.findOne.mockResolvedValue({ departmentId: 3, userId: 7 });
      const res = await service.getAttachmentViewUrls(1, 7, Role.MANAGER, PermissionScope.DEPARTMENT);
      expect(res).toHaveLength(1);
    });

    it('manager KHAC phong ban -> ForbiddenException', async () => {
      mockLeaveRepo.findOne.mockResolvedValue(withAttachments());
      mockDepartmentManagerRepo.findOne.mockResolvedValue(null);
      await expect(
        service.getAttachmentViewUrls(1, 7, Role.MANAGER, PermissionScope.DEPARTMENT),
      ).rejects.toThrow(ForbiddenException);
    });

    it('scope=null (nguyen nhan bug cu: scope cua quyen request) -> nguoi khong phai chu bi chan', async () => {
      mockLeaveRepo.findOne.mockResolvedValue(withAttachments());
      await expect(
        service.getAttachmentViewUrls(1, 7, Role.MANAGER, null),
      ).rejects.toThrow(ForbiddenException);
    });

    it('scope=all xem duoc moi don', async () => {
      mockLeaveRepo.findOne.mockResolvedValue(withAttachments());
      const res = await service.getAttachmentViewUrls(1, 7, Role.ASSISTANT, PermissionScope.ALL);
      expect(res).toHaveLength(1);
    });
  });

  describe('cancel() - huy don TU DONG don anh dinh kem (theo yeu cau moi)', () => {
    it('nem NotFoundException neu khong tim thay don cua chinh requester', async () => {
      mockLeaveRepo.findOne.mockResolvedValue(null);
      await expect(service.cancel(1, 100)).rejects.toThrow(NotFoundException);
    });

    it('nem BadRequestException neu don khong o trang thai PENDING', async () => {
      mockLeaveRepo.findOne.mockResolvedValue({
        ...pendingRequest(Role.EMPLOYEE, 1),
        status: LeaveStatus.APPROVED,
      });
      await expect(service.cancel(1, 100)).rejects.toThrow(BadRequestException);
    });

    it('don KHONG co anh dinh kem: huy binh thuong, khong goi deleteObject/remove', async () => {
      mockLeaveRepo.findOne.mockResolvedValue({
        ...pendingRequest(Role.EMPLOYEE, 1),
        attachments: [],
      });
      mockLeaveRepo.save.mockImplementation((r: any) => Promise.resolve(r));

      const result = await service.cancel(1, 100);

      expect(result.status).toBe(LeaveStatus.CANCELLED);
      expect(mockUploadsService.deleteObject).not.toHaveBeenCalled();
      expect(mockAttachmentRepo.remove).not.toHaveBeenCalled();
    });

    it('don CO anh dinh kem: xoa het object tren B2 + xoa dong DB, khong chan huy don neu B2 loi', async () => {
      const attachments = [
        { id: 1, objectKey: 'leave-attachments/100/A_1_1-1-26.png' },
        { id: 2, objectKey: 'leave-attachments/100/A_2_1-1-26.png' },
      ];
      mockLeaveRepo.findOne.mockResolvedValue({
        ...pendingRequest(Role.EMPLOYEE, 1),
        attachments,
      });
      mockLeaveRepo.save.mockImplementation((r: any) => Promise.resolve(r));
      mockUploadsService.deleteObject
        .mockRejectedValueOnce(new Error('B2 down'))
        .mockResolvedValueOnce(undefined);

      const result = await service.cancel(1, 100);

      expect(result.status).toBe(LeaveStatus.CANCELLED);
      expect(mockUploadsService.deleteObject).toHaveBeenCalledTimes(2);
      expect(mockUploadsService.deleteObject).toHaveBeenCalledWith(
        'az-imgs-leave-request-workbase',
        'leave-attachments/100/A_1_1-1-26.png',
      );
      expect(mockAttachmentRepo.remove).toHaveBeenCalledWith(attachments);
    });
  });

  describe('discardOrphanAttachments() - xoa anh upload dang do (chua gan don nao)', () => {
    it('key KHONG dung namespace userId -> tu choi xoa (khong goi deleteObject)', async () => {
      mockAttachmentRepo.find.mockResolvedValue([]);

      const result = await service.discardOrphanAttachments(100, [
        'leave-attachments/999/hack.png',
      ]);

      expect(result).toEqual([
        {
          key: 'leave-attachments/999/hack.png',
          deleted: false,
          reason: 'not_owner',
        },
      ]);
      expect(mockUploadsService.deleteObject).not.toHaveBeenCalled();
    });

    it('key DA gan vao 1 don that trong DB -> tu choi xoa qua duong nay', async () => {
      const key = 'leave-attachments/100/A_1_1-1-26.png';
      mockAttachmentRepo.find.mockResolvedValue([{ id: 1, objectKey: key }]);

      const result = await service.discardOrphanAttachments(100, [key]);

      expect(result).toEqual([
        { key, deleted: false, reason: 'already_linked' },
      ]);
      expect(mockUploadsService.deleteObject).not.toHaveBeenCalled();
    });

    it('key dung namespace + CHUA gan don nao -> xoa that tren B2', async () => {
      const key = 'leave-attachments/100/A_1_1-1-26.png';
      mockAttachmentRepo.find.mockResolvedValue([]);
      mockUploadsService.deleteObject.mockResolvedValue(undefined);

      const result = await service.discardOrphanAttachments(100, [key]);

      expect(result).toEqual([{ key, deleted: true }]);
      expect(mockUploadsService.deleteObject).toHaveBeenCalledWith(
        'az-imgs-leave-request-workbase',
        key,
      );
    });

    it('B2 xoa loi -> tra ve deleted:false reason:error, khong throw', async () => {
      const key = 'leave-attachments/100/A_1_1-1-26.png';
      mockAttachmentRepo.find.mockResolvedValue([]);
      mockUploadsService.deleteObject.mockRejectedValue(new Error('B2 down'));

      const result = await service.discardOrphanAttachments(100, [key]);

      expect(result).toEqual([{ key, deleted: false, reason: 'error' }]);
    });
  });

  describe('Lich thang: findMineCalendar/findScopedCalendar', () => {
    const range = { fromDate: '2026-09-27', toDate: '2026-11-07' };
    const row = (over: any = {}) => ({
      id: 1, leaveType: 'annual', status: LeaveStatus.APPROVED, startDate: '2026-10-05', endDate: '2026-10-06',
      duration: 'full_day', totalDays: 2, periodStartTime: null, periodEndTime: null, reason: 'x', isSupplementary: false,
      requester: { id: 9, name: 'A', email: 'secret@x.com', department: { id: 2, name: 'Sales', color: '#fff', extra: 1 } },
      ...over,
    });
    const buildCalQb = (rows: any[]) => {
      const qb: any = {
        leftJoinAndSelect: jest.fn().mockReturnThis(),
        withDeleted: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        orderBy: jest.fn().mockReturnThis(),
        addOrderBy: jest.fn().mockReturnThis(),
        take: jest.fn().mockReturnThis(),
        getMany: jest.fn().mockResolvedValue(rows),
      };
      mockLeaveRepo.createQueryBuilder.mockReturnValue(qb);
      return qb;
    };

    it('khoang ngay dao nguoc hoac > 45 ngay -> BadRequest, khong query DB', async () => {
      await expect(service.findMineCalendar(1, { fromDate: '2026-10-10', toDate: '2026-10-01' })).rejects.toThrow(BadRequestException);
      await expect(service.findMineCalendar(1, { fromDate: '2026-01-01', toDate: '2026-03-01' })).rejects.toThrow(BadRequestException);
      expect(mockLeaveRepo.createQueryBuilder).not.toHaveBeenCalled();
    });

    it('findMineCalendar: chi don cua minh, bo don da huy, giao khoang ngay, KHONG ro ri email', async () => {
      const qb = buildCalQb([row()]);
      const r: any = await service.findMineCalendar(9, range);
      expect(qb.where).toHaveBeenCalledWith('leave.requesterId = :userId', { userId: 9 });
      expect(qb.andWhere).toHaveBeenCalledWith('leave.cancelledAt IS NULL');
      expect(qb.andWhere).toHaveBeenCalledWith('leave.startDate <= :calTo', { calTo: range.toDate });
      expect(qb.andWhere).toHaveBeenCalledWith('leave.endDate >= :calFrom', { calFrom: range.fromDate });
      expect(r[0].requester).toEqual({ id: 9, name: 'A', department: { id: 2, name: 'Sales', color: '#fff' } });
      expect(JSON.stringify(r)).not.toContain('secret@x.com');
    });

    it('findScopedCalendar: role KHONG co scope -> [] ngay, khong query DB', async () => {
      const r = await service.findScopedCalendar(5, Role.EMPLOYEE, null, range, true);
      expect(r).toEqual([]);
      expect(mockLeaveRepo.createQueryBuilder).not.toHaveBeenCalled();
    });

    it('findScopedCalendar: includePending=false -> chi approved + rejected (khong lo don cho duyet)', async () => {
      const qb = buildCalQb([]);
      await service.findScopedCalendar(1, Role.ADMIN, 'all', range, false);
      expect(qb.where).toHaveBeenCalledWith('leave.status IN (:...statuses)', {
        statuses: [LeaveStatus.APPROVED, LeaveStatus.REJECTED],
      });
    });

    it('findScopedCalendar: includePending=true + loc phong ban/loai phep', async () => {
      const qb = buildCalQb([]);
      await service.findScopedCalendar(1, Role.ADMIN, 'all', { ...range, departmentId: 3, leaveType: 'sick' }, true);
      expect(qb.where).toHaveBeenCalledWith('leave.status IN (:...statuses)', {
        statuses: [LeaveStatus.PENDING, LeaveStatus.APPROVED, LeaveStatus.REJECTED],
      });
      expect(qb.andWhere).toHaveBeenCalledWith('COALESCE(requester.departmentId, leave.requesterSnapshotDepartmentId) = :calDeptId', { calDeptId: 3 });
      expect(qb.andWhere).toHaveBeenCalledWith('leave.leaveType = :calLeaveType', { calLeaveType: 'sick' });
    });

    it('findScopedCalendar: MANAGER scope department -> ap scope phong ban dang quan ly', async () => {
      const qb = buildCalQb([]);
      mockDepartmentManagerRepo.find.mockResolvedValue([{ departmentId: 3 }]);
      await service.findScopedCalendar(7, Role.MANAGER, 'department', range, true);
      expect(qb.andWhere.mock.calls.some((c: any[]) => c[0] instanceof Brackets)).toBe(true);
    });
  });

  describe('Week-mode: findMinePaged/findPendingPaged/findHistoryPaged/count*', () => {
    const weekResult = {
      data: [{ id: 1 }],
      total: 7,
      totalPages: 2,
      weeks: [{ weekStart: '2026-09-21', count: 3 }],
      weekTotal: 3,
      meta: { totalWeeks: 5, weeksPerPage: 4 },
    };

    const buildPagedQb = () => {
      const qb: any = {
        leftJoin: jest.fn().mockReturnThis(),
        leftJoinAndSelect: jest.fn().mockReturnThis(),
        withDeleted: jest.fn().mockReturnThis(),
        loadRelationCountAndMap: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        orderBy: jest.fn().mockReturnThis(),
        addOrderBy: jest.fn().mockReturnThis(),
        getCount: jest.fn().mockResolvedValue(9),
      };
      mockLeaveRepo.createQueryBuilder.mockReturnValue(qb);
      return qb;
    };

    beforeEach(() => {
      (paginateByWeek as jest.Mock).mockReset();
      (paginateByWeek as jest.Mock).mockResolvedValue(weekResult);
    });

    it('findPendingPaged: role KHONG co scope -> tra rong ngay, khong query DB', async () => {
      const r = await service.findPendingPaged(5, Role.EMPLOYEE, null, {});
      expect(r.data).toEqual([]);
      expect(r.weeks).toEqual([]);
      expect(mockLeaveRepo.createQueryBuilder).not.toHaveBeenCalled();
      expect(paginateByWeek).not.toHaveBeenCalled();
    });

    it('findPendingPaged ADMIN: goi paginateByWeek voi week_start + mac dinh 4 tuan/trang, sort createdAt DESC', async () => {
      const qb = buildPagedQb();
      const r = await service.findPendingPaged(1, Role.ADMIN, null, { weekStart: '2026-09-21', weekPage: 2, weekLimit: 10 });

      expect(qb.where).toHaveBeenCalledWith('leave.status = :status', { status: LeaveStatus.PENDING });
      expect(qb.orderBy).toHaveBeenCalledWith('leave.createdAt', 'DESC');
      expect(paginateByWeek).toHaveBeenCalledWith(
        qb,
        expect.objectContaining({ weekExpr: '`leave`.`week_start`', page: 1, weeksPerPage: 4, weekStart: '2026-09-21', weekPage: 2, weekLimit: 10 }),
      );
      expect(r).toEqual(expect.objectContaining({ total: 7, totalPages: 2, totalWeeks: 5, weeksPerPage: 4, weekTotal: 3, limit: 4 }));
      expect(r.weeks).toEqual(weekResult.weeks);
    });

    it('findPendingPaged MANAGER scope=department: van ap filter phong ban/ngoai le nhu findPending()', async () => {
      const qb = buildPagedQb();
      mockDepartmentManagerRepo.find.mockResolvedValue([{ departmentId: 3 }]);
      await service.findPendingPaged(20, Role.MANAGER, PermissionScope.DEPARTMENT, {});
      expect(qb.andWhere.mock.calls.some((c: any[]) => c[0] instanceof Brackets)).toBe(true);
    });

    it('findPendingPaged: loc search/phong ban/loai phep o SERVER; bo qua `status` (tab luon pending)', async () => {
      const qb = buildPagedQb();
      await service.findPendingPaged(1, Role.ADMIN, null, { search: 'an', departmentId: 3, leaveType: 'sick', status: 'approved' });
      const sqls = qb.andWhere.mock.calls.map((c: any[]) => (typeof c[0] === 'string' ? c[0] : 'BRACKETS'));
      expect(sqls).toEqual(expect.arrayContaining(['BRACKETS', 'COALESCE(requester.departmentId, leave.requesterSnapshotDepartmentId) = :filterDeptId', 'leave.leaveType = :filterLeaveType']));
      expect(sqls).not.toContain('leave.status = :filterStatus');
    });

    it('findHistoryPaged: status chi nhan approved/rejected (cancelled bi bo qua), loc khoang ngay theo giao', async () => {
      const qb = buildPagedQb();
      await service.findHistoryPaged(1, Role.ADMIN, null, { status: 'cancelled', fromDate: '2026-09-01', toDate: '2026-09-30' });
      const sqls = qb.andWhere.mock.calls.map((c: any[]) => c[0]);
      expect(sqls).not.toContain('leave.status = :filterStatus');
      expect(sqls).toEqual(expect.arrayContaining(['leave.startDate <= :filterTo', 'leave.endDate >= :filterFrom']));

      const qb2 = buildPagedQb();
      await service.findHistoryPaged(1, Role.ADMIN, null, { status: 'rejected' });
      expect(qb2.andWhere).toHaveBeenCalledWith('leave.status = :filterStatus', { filterStatus: 'rejected' });
    });

    it('danh sach don giu nguoi gui / nguoi duyet da bi XOA MEM (withDeleted) - tranh requester = null lam FE crash', async () => {
      for (const run of [
        () => service.findHistoryPaged(1, Role.ADMIN, null, {}),
        () => service.findPendingPaged(1, Role.ADMIN, null, {}),
        () => service.findTrashPaged(1, Role.ADMIN, null, {}),
        () => service.findMinePaged(1, {}),
      ]) {
        const qb = buildPagedQb();
        await run();
        expect(qb.withDeleted).toHaveBeenCalled();
      }
    });

    it('findMinePaged: chi don cua chinh minh, search CHI tren ly do (khong lo ten/email), escape % _ trong LIKE', async () => {
      const qb = buildPagedQb();
      await service.findMinePaged(42, { search: '50%_', status: 'cancelled' });
      expect(qb.where).toHaveBeenCalledWith('leave.requesterId = :userId', { userId: 42 });
      expect(qb.andWhere).toHaveBeenCalledWith('leave.reason LIKE :like', { like: '%50\\%\\_%' });
      // mine cho phep loc moi trang thai (ke ca cancelled)
      expect(qb.andWhere).toHaveBeenCalledWith('leave.status = :filterStatus', { filterStatus: 'cancelled' });
    });

    it('countPending: khong co scope -> 0 khong query; ADMIN -> getCount()', async () => {
      expect(await service.countPending(5, Role.EMPLOYEE, null)).toEqual({ count: 0 });
      expect(mockLeaveRepo.createQueryBuilder).not.toHaveBeenCalled();

      const qb = buildPagedQb();
      expect(await service.countPending(1, Role.ADMIN, null)).toEqual({ count: 9 });
      expect(qb.getCount).toHaveBeenCalled();
    });

    it('countMyPending: dem don pending cua chinh requester', async () => {
      mockLeaveRepo.count.mockResolvedValue(2);
      expect(await service.countMyPending(42)).toEqual({ count: 2 });
      expect(mockLeaveRepo.count).toHaveBeenCalledWith({ where: { requesterId: 42, status: LeaveStatus.PENDING } });
    });
  });
  describe('Thung rac: trash()/hardDelete()/bulk*/findTrashPaged()', () => {
    const processed = (status: LeaveStatus, extra: any = {}) => ({
      ...pendingRequest(Role.EMPLOYEE, 1),
      status,
      cancelledAt: null,
      attachments: [],
      ...extra,
    });

    beforeEach(() => {
      mockLeaveRepo.update.mockResolvedValue({ affected: 1 });
      mockLeaveRepo.delete.mockResolvedValue({ affected: 1 });
    });

    describe('trash() - xoa mem don DA XU LY tu tab Lich su', () => {
      it('don PENDING bi chan voi MOI role (ke ca Admin) - chi chu don duoc huy qua cancel()', async () => {
        mockLeaveRepo.findOne.mockResolvedValue(processed(LeaveStatus.PENDING));
        await expect(service.trash(1, 1, Role.ADMIN, PermissionScope.ALL)).rejects.toThrow(ForbiddenException);
        expect(mockLeaveRepo.update).not.toHaveBeenCalled();
      });

      it('khong du scope (department khac) -> 403, khong cap nhat', async () => {
        mockLeaveRepo.findOne.mockResolvedValue(processed(LeaveStatus.APPROVED));
        mockDepartmentManagerRepo.findOne.mockResolvedValue(null);
        await expect(service.trash(1, 20, Role.MANAGER, PermissionScope.DEPARTMENT)).rejects.toThrow(ForbiddenException);
        expect(mockLeaveRepo.update).not.toHaveBeenCalled();
      });

      it('scope null (khong co quyen) -> 403', async () => {
        mockLeaveRepo.findOne.mockResolvedValue(processed(LeaveStatus.APPROVED));
        await expect(service.trash(1, 5, Role.EMPLOYEE, null)).rejects.toThrow(ForbiddenException);
      });

      it('don da o thung rac -> 400', async () => {
        mockLeaveRepo.findOne.mockResolvedValue(
          processed(LeaveStatus.CANCELLED, { cancelledAt: new Date() }),
        );
        await expect(service.trash(1, 1, Role.ADMIN, PermissionScope.ALL)).rejects.toThrow(BadRequestException);
      });

      it('don khong ton tai -> 404', async () => {
        mockLeaveRepo.findOne.mockResolvedValue(null);
        await expect(service.trash(9, 1, Role.ADMIN, PermissionScope.ALL)).rejects.toThrow(NotFoundException);
      });

      it('APPROVED: chuyen cancelled + cancelledAt bang UPDATE co dieu kien, HOAN phep nam (loai phep tru phep)', async () => {
        mockLeaveRepo.findOne.mockResolvedValue(processed(LeaveStatus.APPROVED, { totalDays: 2 }));
        const r = await service.trash(1, 1, Role.ADMIN, PermissionScope.ALL);

        expect(mockLeaveRepo.update).toHaveBeenCalledWith(
          expect.objectContaining({ id: 1, status: LeaveStatus.APPROVED }),
          expect.objectContaining({ status: LeaveStatus.CANCELLED, cancelledAt: expect.any(Date) }),
        );
        expect(mockUserRepo.increment).toHaveBeenCalledWith({ id: 100 }, 'annualLeaveBalance', 2);
        expect(r).toEqual({ id: 1, status: LeaveStatus.CANCELLED, refundedDays: 2 });
        expect(mockAuditService.logActionAsync).toHaveBeenCalledWith(
          1, 'TRASH_LEAVE_REQUEST', 'leave_request', 1, expect.anything(), expect.anything(),
        );
      });

      it('APPROVED nhung loai phep KHONG tru phep nam -> khong hoan', async () => {
        mockLeaveRepo.findOne.mockResolvedValue(processed(LeaveStatus.APPROVED));
        mockLeaveTypesService.getByCode.mockResolvedValueOnce({ code: 'unpaid', deductsAnnualBalance: false });
        const r = await service.trash(1, 1, Role.ADMIN, PermissionScope.ALL);
        expect(mockUserRepo.increment).not.toHaveBeenCalled();
        expect(r.refundedDays).toBe(0);
      });

      it('REJECTED: vao thung rac, KHONG hoan phep (chua tung tru)', async () => {
        mockLeaveRepo.findOne.mockResolvedValue(processed(LeaveStatus.REJECTED));
        await service.trash(1, 1, Role.ADMIN, PermissionScope.ALL);
        expect(mockLeaveRepo.update).toHaveBeenCalled();
        expect(mockUserRepo.increment).not.toHaveBeenCalled();
      });

      it('UPDATE co dieu kien khong khop (race) -> 400 va KHONG hoan phep 2 lan', async () => {
        mockLeaveRepo.findOne.mockResolvedValue(processed(LeaveStatus.APPROVED));
        mockLeaveRepo.update.mockResolvedValue({ affected: 0 });
        await expect(service.trash(1, 1, Role.ADMIN, PermissionScope.ALL)).rejects.toThrow(BadRequestException);
        expect(mockUserRepo.increment).not.toHaveBeenCalled();
      });

      it('MANAGER scope=department dung phong ban -> duoc phep', async () => {
        mockLeaveRepo.findOne.mockResolvedValue(processed(LeaveStatus.REJECTED));
        mockDepartmentManagerRepo.findOne.mockResolvedValue({ departmentId: 1, userId: 20 });
        await expect(service.trash(1, 20, Role.MANAGER, PermissionScope.DEPARTMENT)).resolves.toBeDefined();
      });
    });

    describe('hardDelete() - chi xoa vinh vien don DA o thung rac', () => {
      it('don chua co cancelledAt (approved/pending/rejected) -> 400, khong xoa gi', async () => {
        for (const st of [LeaveStatus.PENDING, LeaveStatus.APPROVED, LeaveStatus.REJECTED]) {
          mockLeaveRepo.findOne.mockResolvedValue(processed(st));
          await expect(service.hardDelete(1, 1, Role.ADMIN, PermissionScope.ALL)).rejects.toThrow(BadRequestException);
        }
        expect(mockLeaveRepo.delete).not.toHaveBeenCalled();
        expect(mockUploadsService.deleteObject).not.toHaveBeenCalled();
      });

      it('khong du scope -> 403 (kiem tra TRUOC khi lo trang thai don)', async () => {
        mockLeaveRepo.findOne.mockResolvedValue(processed(LeaveStatus.CANCELLED, { cancelledAt: new Date() }));
        await expect(service.hardDelete(1, 5, Role.EMPLOYEE, null)).rejects.toThrow(ForbiddenException);
        expect(mockLeaveRepo.delete).not.toHaveBeenCalled();
      });

      it('don PENDING da bi chu don huy (cancelledAt co gia tri) -> XOA DUOC du status goc la pending', async () => {
        mockLeaveRepo.findOne.mockResolvedValue(
          processed(LeaveStatus.CANCELLED, { cancelledAt: new Date() }),
        );
        await expect(service.hardDelete(1, 1, Role.ADMIN, PermissionScope.ALL)).resolves.toEqual({ id: 1 });
        expect(mockLeaveRepo.delete).toHaveBeenCalledWith(1);
        expect(mockAuditService.logActionAsync).toHaveBeenCalledWith(
          1, 'DELETE_LEAVE_REQUEST', 'leave_request', 1, expect.anything(), null,
        );
      });

      it('don co anh: xoa object B2 (best-effort, B2 loi khong chan) + dong attachments + dong don', async () => {
        const attachments = [
          { id: 1, objectKey: 'leave-attachments/100/a.png' },
          { id: 2, objectKey: 'leave-attachments/100/b.png' },
        ];
        mockLeaveRepo.findOne.mockResolvedValue(
          processed(LeaveStatus.CANCELLED, { cancelledAt: new Date(), attachments }),
        );
        mockUploadsService.deleteObject.mockRejectedValueOnce(new Error('B2 down')).mockResolvedValueOnce(undefined);

        await service.hardDelete(1, 1, Role.ADMIN, PermissionScope.ALL);

        expect(mockUploadsService.deleteObject).toHaveBeenCalledTimes(2);
        expect(mockAttachmentRepo.remove).toHaveBeenCalledWith(attachments);
        expect(mockLeaveRepo.delete).toHaveBeenCalledWith(1);
      });
    });

    describe('bulkTrash()/bulkHardDelete() - partial success', () => {
      it('bulkTrash: don loi (pending/khong ton tai) vao failed, don hop le van xu ly', async () => {
        mockLeaveRepo.findOne
          .mockResolvedValueOnce(processed(LeaveStatus.APPROVED, { id: 1 }))
          .mockResolvedValueOnce(processed(LeaveStatus.PENDING, { id: 2 }))
          .mockResolvedValueOnce(null);

        const r = await service.bulkTrash([1, 2, 3], 1, Role.ADMIN, PermissionScope.ALL);

        expect(r.succeeded).toEqual([1]);
        expect(r.failed.map((f) => f.id)).toEqual([2, 3]);
        expect(r.failed.every((f) => typeof f.reason === 'string' && f.reason.length > 0)).toBe(true);
      });

      it('bulkHardDelete: chi xoa don trong thung rac, don chua huy nam trong failed', async () => {
        mockLeaveRepo.findOne
          .mockResolvedValueOnce(processed(LeaveStatus.CANCELLED, { cancelledAt: new Date() }))
          .mockResolvedValueOnce(processed(LeaveStatus.APPROVED));

        const r = await service.bulkHardDelete([10, 11], 1, Role.ADMIN, PermissionScope.ALL);

        expect(r.succeeded).toEqual([10]);
        expect(r.failed).toEqual([expect.objectContaining({ id: 11 })]);
        expect(mockLeaveRepo.delete).toHaveBeenCalledTimes(1);
      });

      it('loi bat ngo (khong phai HttpException) -> reason chung, khong lo message noi bo', async () => {
        mockLeaveRepo.findOne.mockRejectedValueOnce(new Error('ER_LOCK_DEADLOCK secret detail'));
        const r = await service.bulkTrash([1], 1, Role.ADMIN, PermissionScope.ALL);
        expect(r.failed).toEqual([{ id: 1, reason: 'Lỗi hệ thống' }]);
      });
    });

    describe('findTrashPaged()', () => {
      const buildQb = () => {
        const qb: any = {
          leftJoin: jest.fn().mockReturnThis(),
          leftJoinAndSelect: jest.fn().mockReturnThis(),
          withDeleted: jest.fn().mockReturnThis(),
          loadRelationCountAndMap: jest.fn().mockReturnThis(),
          where: jest.fn().mockReturnThis(),
          andWhere: jest.fn().mockReturnThis(),
          orderBy: jest.fn().mockReturnThis(),
          addOrderBy: jest.fn().mockReturnThis(),
        };
        mockLeaveRepo.createQueryBuilder.mockReturnValue(qb);
        return qb;
      };

      beforeEach(() => {
        (paginateByWeek as jest.Mock).mockReset();
        (paginateByWeek as jest.Mock).mockResolvedValue({
          data: [], total: 0, totalPages: 0, weeks: [], weekTotal: 0, meta: { totalWeeks: 0, weeksPerPage: 4 },
        });
      });

      it('khong co scope -> rong, khong query DB', async () => {
        const r = await service.findTrashPaged(5, Role.EMPLOYEE, null, {});
        expect(r.data).toEqual([]);
        expect(mockLeaveRepo.createQueryBuilder).not.toHaveBeenCalled();
      });

      it('loc theo cancelledAt IS NOT NULL, bo qua `status` tu client, dung week_start', async () => {
        const qb = buildQb();
        await service.findTrashPaged(1, Role.ADMIN, null, { status: 'approved', leaveType: 'sick' });

        expect(qb.where).toHaveBeenCalledWith('leave.cancelledAt IS NOT NULL');
        const sqls = qb.andWhere.mock.calls.map((c: any[]) => c[0]);
        expect(sqls).not.toContain('leave.status = :filterStatus');
        expect(sqls).toContain('leave.leaveType = :filterLeaveType');
        expect(paginateByWeek).toHaveBeenCalledWith(qb, expect.objectContaining({ weekExpr: '`leave`.`week_start`' }));
      });

      it('MANAGER scope=department: ap filter phong ban nhu lich su', async () => {
        const qb = buildQb();
        mockDepartmentManagerRepo.find.mockResolvedValue([{ departmentId: 3 }]);
        await service.findTrashPaged(20, Role.MANAGER, PermissionScope.DEPARTMENT, {});
        expect(qb.andWhere.mock.calls.some((c: any[]) => c[0] instanceof Brackets)).toBe(true);
      });
    });
  });

  // ── Audit 14/12/2026: duyệt/từ chối/huỷ chạy song song (bấm đúp, 2 quản
  // lý cùng xử lý 1 đơn). Đo thực tế trước khi sửa: 3 lệnh duyệt song song
  // đơn 3 ngày -> cả 3 đều 200, quỹ phép 8.5 về -0.5. Xem
  // AZ-Workbase Skills/SYSTEM_AUDIT_CASES.md.
  describe('LR-RACE - chuyen trang thai don nguyen tu', () => {
    it('LR-RACE-01: approve chot trang thai bang UPDATE ... WHERE status=pending TRUOC khi tru phep', async () => {
      mockLeaveRepo.findOne.mockResolvedValue(pendingRequest(Role.EMPLOYEE, 1));
      const order: string[] = [];
      mockLeaveRepo.update.mockImplementation(async () => {
        order.push('claim');
        return { affected: 1 };
      });
      mockUserRepo.decrement.mockImplementation(async () => {
        order.push('decrement');
        return { affected: 1 };
      });

      const result = await service.approve(1, 2, Role.ADMIN, 'all');

      expect(mockLeaveRepo.update).toHaveBeenCalledWith(
        { id: 1, status: LeaveStatus.PENDING },
        expect.objectContaining({ status: LeaveStatus.APPROVED, approverId: 2 }),
      );
      expect(order).toEqual(['claim', 'decrement']);
      expect(result.status).toBe(LeaveStatus.APPROVED);
    });

    it('LR-RACE-01: lenh duyet thu 2 (affected=0) -> 409 va KHONG tru phep lan nua', async () => {
      mockLeaveRepo.findOne.mockResolvedValue(pendingRequest(Role.EMPLOYEE, 1));
      mockLeaveRepo.update.mockResolvedValue({ affected: 0 });

      await expect(service.approve(1, 2, Role.ADMIN, 'all')).rejects.toThrow(ConflictException);
      expect(mockUserRepo.decrement).not.toHaveBeenCalled();
      expect(mockAuditService.logActionAsync).not.toHaveBeenCalled();
    });

    it('LR-RACE-01: 3 lenh duyet song song -> chi 1 lan tru phep', async () => {
      mockLeaveRepo.findOne.mockImplementation(async () => pendingRequest(Role.EMPLOYEE, 1));
      let claimed = false;
      mockLeaveRepo.update.mockImplementation(async () => {
        if (claimed) return { affected: 0 };
        claimed = true;
        return { affected: 1 };
      });

      const results = await Promise.allSettled([
        service.approve(1, 2, Role.ADMIN, 'all'),
        service.approve(1, 2, Role.ADMIN, 'all'),
        service.approve(1, 2, Role.ADMIN, 'all'),
      ]);

      expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
      expect(results.filter((r) => r.status === 'rejected')).toHaveLength(2);
      expect(mockUserRepo.decrement).toHaveBeenCalledTimes(1);
    });

    it('LR-RACE-02: reject khi don vua duoc duyet (affected=0) -> 409, khong ghi de thanh REJECTED', async () => {
      mockLeaveRepo.findOne.mockResolvedValue(pendingRequest(Role.EMPLOYEE, 1));
      mockLeaveRepo.update.mockResolvedValue({ affected: 0 });

      await expect(service.reject(1, 2, 'ly do', Role.ADMIN, 'all')).rejects.toThrow(ConflictException);
      expect(mockLeaveRepo.save).not.toHaveBeenCalled();
    });

    it('LR-RACE-03: chu don huy dung luc quan ly duyet (affected=0) -> 409, giu anh dinh kem', async () => {
      mockLeaveRepo.findOne.mockResolvedValue({
        ...pendingRequest(Role.EMPLOYEE, 1),
        attachments: [{ id: 1, objectKey: 'leave-attachments/100/a.png' }],
      });
      mockLeaveRepo.update.mockResolvedValue({ affected: 0 });

      await expect(service.cancel(1, 100)).rejects.toThrow(ConflictException);
      expect(mockUploadsService.deleteObject).not.toHaveBeenCalled();
      expect(mockAttachmentRepo.remove).not.toHaveBeenCalled();
    });

    it('LR-RACE-05: trash khop ca loai phep/so ngay da doc - don vua bi sua thi khong hoan theo so cu', async () => {
      mockLeaveRepo.findOne.mockResolvedValue({
        ...pendingRequest(Role.EMPLOYEE, 1),
        status: LeaveStatus.APPROVED,
        totalDays: 3,
      });
      mockLeaveRepo.update.mockResolvedValue({ affected: 0 });

      await expect(service.trash(1, 2, Role.ADMIN, 'all')).rejects.toThrow(BadRequestException);
      expect(mockLeaveRepo.update).toHaveBeenCalledWith(
        expect.objectContaining({ id: 1, status: LeaveStatus.APPROVED, totalDays: 3, leaveType: LeaveType.ANNUAL }),
        expect.anything(),
      );
      expect(mockUserRepo.increment).not.toHaveBeenCalled();
    });
  });

  // ── Audit 22/12/2026 (C-LEAVE-*): các case thao tác thường mâu thuẫn nhau /
  // IDOR / dữ liệu đầu vào lệch. Mỗi test tái hiện đúng bug trước khi sửa.
  describe('Audit 22/12/2026 - C-LEAVE', () => {
    const sickType = { code: 'sick', name: 'Nghỉ ốm', deductsAnnualBalance: false };
    const baseDto = (over: any = {}) => ({
      leaveType: 'sick',
      startDate: '2026-12-22',
      endDate: '2026-12-22',
      duration: 'full_day',
      reason: 'om',
      ...over,
    });

    beforeEach(() => {
      mockLeaveTypesService.assertExists.mockResolvedValue(sickType);
      mockLeaveTypesService.getByCode.mockResolvedValue({ code: 'annual', deductsAnnualBalance: true });
      mockAttachmentRepo.create.mockImplementation((x: any) => x);
      mockAttachmentRepo.save.mockResolvedValue([]);
      mockLeaveRepo.save.mockImplementation(async (x: any) => ({ id: 30, ...x }));
    });

    describe('C-LEAVE-1: anh dinh kem cua nguoi khac (IDOR) + object dung chung', () => {
      it('create() voi key thuoc namespace user KHAC -> 400, khong HEAD/xoa object tren B2, khong tao don', async () => {
        const victimKey = 'leave-attachments/200/NguyenVanB_Employee_NghiOm_1_22-12-26.png';
        await expect(
          service.create(baseDto({ attachmentKeys: [victimKey] }), 100),
        ).rejects.toThrow(BadRequestException);
        // assertUploadedSizeWithinLimit() tự XOÁ object quá khổ -> tuyệt đối không được chạm key người khác.
        expect(mockUploadsService.assertUploadedSizeWithinLimit).not.toHaveBeenCalled();
        expect(mockLeaveRepo.save).not.toHaveBeenCalled();
        expect(mockAttachmentRepo.save).not.toHaveBeenCalled();
      });

      it('create() voi key co ".." (thoat namespace) -> 400', async () => {
        await expect(
          service.create(baseDto({ attachmentKeys: ['leave-attachments/100/../200/x.png'] }), 100),
        ).rejects.toThrow(BadRequestException);
        expect(mockLeaveRepo.save).not.toHaveBeenCalled();
      });

      it('create() key cua chinh minh (gui trung 2 lan) -> chi gan 1 dong attachment', async () => {
        const own = 'leave-attachments/100/NguyenVanA_Employee_NghiOm_1_22-12-26.png';
        await service.create(baseDto({ attachmentKeys: [own, own] }), 100);
        expect(mockUploadsService.assertUploadedSizeWithinLimit).toHaveBeenCalledTimes(1);
        expect(mockAttachmentRepo.save).toHaveBeenCalledWith([{ leaveRequestId: 30, objectKey: own }]);
      });

      it('cancel() KHONG xoa object B2 dang duoc don KHAC dung chung (key trung ten theo ngay/loai phep)', async () => {
        const shared = 'leave-attachments/100/A_Employee_NghiOm_1_22-12-26.png';
        const own = 'leave-attachments/100/A_Employee_NghiOm_2_22-12-26.png';
        const attachments = [
          { id: 1, leaveRequestId: 1, objectKey: shared },
          { id: 2, leaveRequestId: 1, objectKey: own },
        ];
        mockLeaveRepo.findOne.mockResolvedValue({ ...pendingRequest(Role.EMPLOYEE, 1), attachments });
        mockAttachmentRepo.find.mockResolvedValue([{ id: 9, leaveRequestId: 2, objectKey: shared }]);

        await service.cancel(1, 100);

        expect(mockAttachmentRepo.find).toHaveBeenCalledWith({
          where: { objectKey: In([shared, own]), leaveRequestId: Not(1) },
        });
        expect(mockUploadsService.deleteObject).toHaveBeenCalledTimes(1);
        expect(mockUploadsService.deleteObject).toHaveBeenCalledWith('az-imgs-leave-request-workbase', own);
        // Dòng attachment CỦA ĐƠN NÀY vẫn bị xoá (đơn #2 giữ dòng của nó).
        expect(mockAttachmentRepo.remove).toHaveBeenCalledWith(attachments);
      });

      it('hardDelete() cung bo qua object dang duoc don khac dung', async () => {
        const shared = 'leave-attachments/100/a.png';
        mockLeaveRepo.findOne.mockResolvedValue({
          ...pendingRequest(Role.EMPLOYEE, 1),
          status: LeaveStatus.CANCELLED,
          cancelledAt: new Date(),
          attachments: [{ id: 1, leaveRequestId: 1, objectKey: shared }],
        });
        mockLeaveRepo.delete.mockResolvedValue({ affected: 1 });
        mockAttachmentRepo.find.mockResolvedValue([{ id: 5, leaveRequestId: 3, objectKey: shared }]);

        await service.hardDelete(1, 1, Role.ADMIN, PermissionScope.ALL);

        expect(mockUploadsService.deleteObject).not.toHaveBeenCalled();
        expect(mockLeaveRepo.delete).toHaveBeenCalledWith(1);
      });
    });

    describe('C-LEAVE-2: nguoi duyet tu xu ly don cua CHINH MINH', () => {
      const ownRequest = (over: any = {}) => ({
        ...pendingRequest(Role.MANAGER, 3),
        requesterId: 7,
        requester: { id: 7, role: Role.MANAGER, departmentId: 3, leaveApproverId: null },
        ...over,
      });

      it('Manager quan ly chinh phong ban minh tu duyet don phep nam -> 403, khong chot trang thai, khong tru phep', async () => {
        mockLeaveRepo.findOne.mockResolvedValue(ownRequest());
        mockDepartmentManagerRepo.findOne.mockResolvedValue({ departmentId: 3, userId: 7 });

        await expect(service.approve(1, 7, Role.MANAGER, PermissionScope.DEPARTMENT)).rejects.toThrow(
          ForbiddenException,
        );
        expect(mockLeaveRepo.update).not.toHaveBeenCalled();
        expect(mockUserRepo.decrement).not.toHaveBeenCalled();
      });

      it('role scope=all (vd Assistant) tu duyet don cua minh -> 403', async () => {
        mockLeaveRepo.findOne.mockResolvedValue(ownRequest({ requester: { id: 7, departmentId: 3 } }));
        await expect(service.approve(1, 7, Role.ASSISTANT, PermissionScope.ALL)).rejects.toThrow(ForbiddenException);
        expect(mockLeaveRepo.update).not.toHaveBeenCalled();
      });

      it('Admin van duyet duoc don cua chinh minh (loi thoat hiem)', async () => {
        mockLeaveRepo.findOne.mockResolvedValue(ownRequest());
        await expect(service.approve(1, 7, Role.ADMIN, PermissionScope.ALL)).resolves.toMatchObject({
          status: LeaveStatus.APPROVED,
        });
      });

      it('tu "sua ho" don DA DUYET cua chinh minh (keo dai ngay nghi) -> 403, khong ghi don', async () => {
        mockLeaveRepo.findOne.mockResolvedValue(
          ownRequest({
            status: LeaveStatus.APPROVED,
            startDate: '2026-12-22',
            endDate: '2026-12-22',
            duration: 'full_day',
          }),
        );
        mockDepartmentManagerRepo.findOne.mockResolvedValue({ departmentId: 3, userId: 7 });

        await expect(
          service.update(1, { endDate: '2026-12-26' }, 7, Role.MANAGER, PermissionScope.DEPARTMENT),
        ).rejects.toThrow(ForbiddenException);
        expect(mockLeaveRepo.update).not.toHaveBeenCalled();
      });

      it('tu dua don DA DUYET cua minh vao thung rac (tu hoan phep) -> 403', async () => {
        mockLeaveRepo.findOne.mockResolvedValue(ownRequest({ status: LeaveStatus.APPROVED, cancelledAt: null }));
        await expect(service.trash(1, 7, Role.ASSISTANT, PermissionScope.ALL)).rejects.toThrow(ForbiddenException);
        expect(mockLeaveRepo.update).not.toHaveBeenCalled();
      });
    });

    describe('C-LEAVE-3: duyet nhieu don phep nam lam so du AM', () => {
      it('tru phep bang UPDATE co dieu kien balance >= totalDays, trong transaction', async () => {
        mockLeaveRepo.findOne.mockResolvedValue({ ...pendingRequest(Role.EMPLOYEE, 1), totalDays: 2 });

        await service.approve(1, 2, Role.ADMIN, PermissionScope.ALL);

        expect(mockLeaveRepo.manager.transaction).toHaveBeenCalledTimes(1);
        expect(mockUserRepo.decrement).toHaveBeenCalledWith(
          { id: 100, annualLeaveBalance: MoreThanOrEqual(2) },
          'annualLeaveBalance',
          2,
        );
      });

      it('2 don 3 ngay cung cho duyet, so du 3 -> duyet don 1 OK, don 2 bi 400 (khong am), loi nem TRONG transaction de rollback', async () => {
        let balance = 3;
        mockUserRepo.decrement.mockImplementation(async (where: any, _prop: string, by: number) => {
          if (balance >= where.annualLeaveBalance.value) {
            balance -= by;
            return { affected: 1 };
          }
          return { affected: 0 };
        });
        mockLeaveRepo.findOne
          .mockResolvedValueOnce({ ...pendingRequest(Role.EMPLOYEE, 1), id: 1, totalDays: 3 })
          .mockResolvedValueOnce({ ...pendingRequest(Role.EMPLOYEE, 1), id: 2, totalDays: 3 });

        await expect(service.approve(1, 2, Role.ADMIN, PermissionScope.ALL)).resolves.toBeDefined();
        const second = service.approve(2, 2, Role.ADMIN, PermissionScope.ALL);
        await expect(second).rejects.toThrow(BadRequestException);
        await expect(second).rejects.toThrow(/Không đủ phép năm/);

        expect(balance).toBe(0);
        // Lỗi phát sinh bên trong callback transaction -> DB rollback lệnh chốt APPROVED của đơn 2.
        expect(mockLeaveRepo.manager.transaction).toHaveBeenCalledTimes(2);
        await expect(mockLeaveRepo.manager.transaction.mock.results[1].value).rejects.toThrow(BadRequestException);
        // Không ghi audit "đã duyệt" cho đơn bị chặn.
        expect(mockAuditService.logActionAsync).toHaveBeenCalledTimes(1);
      });

      it('loai phep KHONG tru phep nam -> khong goi decrement, van duyet', async () => {
        mockLeaveTypesService.getByCode.mockResolvedValue({ code: 'unpaid', deductsAnnualBalance: false });
        mockLeaveRepo.findOne.mockResolvedValue({ ...pendingRequest(Role.EMPLOYEE, 1), leaveType: 'unpaid' });
        await expect(service.approve(1, 2, Role.ADMIN, PermissionScope.ALL)).resolves.toBeDefined();
        expect(mockUserRepo.decrement).not.toHaveBeenCalled();
      });
    });

    describe('C-LEAVE-4: du lieu ngay/thoi luong khong hop le', () => {
      it('khoang 3 ngay + "Nua ngay (Sang)" -> 400 (truoc day tru 3 ngay ca ngay nhung cham cong danh X/2)', async () => {
        await expect(
          service.create(baseDto({ endDate: '2026-12-24', duration: 'half_day_am' }), 100),
        ).rejects.toThrow(/Nghỉ nửa ngày chỉ áp dụng/);
        expect(mockLeaveRepo.save).not.toHaveBeenCalled();
      });

      it.each([
        ['2026-02-30', 'ngay khong ton tai (JS tu doi sang 02/03)'],
        ['abc', 'chuoi rac (Invalid Date -> totalDays NaN -> 500)'],
        ['2026-12-22T17:00:00.000Z', 'ISO kem gio (lech ngay theo mui gio may chu)'],
      ])('startDate=%s (%s) -> 400', async (startDate) => {
        await expect(service.create(baseDto({ startDate, endDate: '2026-12-31' }), 100)).rejects.toThrow(
          BadRequestException,
        );
        expect(mockLeaveRepo.save).not.toHaveBeenCalled();
      });

      it('duration la gia tri la -> 400', async () => {
        await expect(service.create(baseDto({ duration: 'two_hours' }), 100)).rejects.toThrow(
          /Thời lượng nghỉ không hợp lệ/,
        );
      });

      it('khoang > 366 ngay (tran cot DECIMAL(4,1)) -> 400', async () => {
        await expect(
          service.create(baseDto({ startDate: '2026-01-01', endDate: '2029-01-01' }), 100),
        ).rejects.toThrow(BadRequestException);
      });

      it('khong gui duration, don 1 ngay -> tinh 1 ngay ca ngay (truoc day 0.5 ngay nhung luu full_day)', async () => {
        await service.create(baseDto({ duration: undefined }), 100);
        expect(mockLeaveRepo.create).toHaveBeenCalledWith(
          expect.objectContaining({ duration: 'full_day', totalDays: 1 }),
        );
      });

      it('update(): keo don Nua ngay thanh nhieu ngay ma khong doi duration -> 400, khong ghi don', async () => {
        mockLeaveRepo.findOne.mockResolvedValue({
          ...pendingRequest(Role.EMPLOYEE, 1),
          startDate: '2026-12-22',
          endDate: '2026-12-22',
          duration: 'half_day_pm',
          totalDays: 0.5,
        });
        await expect(
          service.update(1, { endDate: '2026-12-23' }, 1, Role.ADMIN, PermissionScope.ALL),
        ).rejects.toThrow(/Nghỉ nửa ngày chỉ áp dụng/);
        expect(mockLeaveRepo.update).not.toHaveBeenCalled();
      });
    });

    describe('C-LEAVE-6: GET /approved-range khong gioi han khoang', () => {
      it('1900-01-01 -> 2100-12-31 -> 400, khong query DB', async () => {
        await expect(service.findApprovedInRange('1900-01-01', '2100-12-31')).rejects.toThrow(BadRequestException);
        expect(mockLeaveRepo.createQueryBuilder).not.toHaveBeenCalled();
      });

      it('to truoc from -> 400', async () => {
        await expect(service.findApprovedInRange('2026-12-31', '2026-12-01')).rejects.toThrow(BadRequestException);
      });

      it('1 thang (bang cham cong) -> van query binh thuong', async () => {
        const qb = buildQueryBuilderMock([]);
        mockLeaveRepo.createQueryBuilder.mockReturnValue(qb);
        await expect(service.findApprovedInRange('2026-12-01', '2026-12-31')).resolves.toEqual([]);
        expect(qb.where).toHaveBeenCalledWith('leave.status = :status', { status: LeaveStatus.APPROVED });
      });
    });

    it('reject(): reason khong phai chuoi (vd so) -> 400 thay vi TypeError 500', async () => {
      mockLeaveRepo.findOne.mockResolvedValue(pendingRequest(Role.EMPLOYEE, 1));
      await expect(service.reject(1, 2, 123 as any, Role.ADMIN, PermissionScope.ALL)).rejects.toThrow(
        BadRequestException,
      );
      expect(mockLeaveRepo.update).not.toHaveBeenCalled();
    });
  });

  describe('[BUG-FIX S9] create() - chặn IDOR attachmentKeys', () => {
    const base = {
      leaveType: 'meet_client',
      startDate: '2026-09-18',
      endDate: '2026-09-18',
      duration: 'full_day',
      reason: 'gap khach',
    };

    beforeEach(() => {
      mockLeaveTypesService.assertExists.mockResolvedValue({
        code: 'meet_client',
        deductsAnnualBalance: false,
        name: 'Gặp khách',
      });
      mockAttachmentRepo.create.mockImplementation((x: any) => x);
      mockAttachmentRepo.save.mockResolvedValue([]);
      mockAttachmentRepo.find.mockResolvedValue([]);
      mockLeaveRepo.save.mockResolvedValue({ id: 30, totalDays: 1 });
    });

    it.each([
      'leave-attachments/999/GiayKham_B.png',
      'leave-attachments/100/../999/GiayKham_B.png',
      'avatars/100/a.png',
    ])('key %s của người khác/sai namespace -> 400, KHÔNG tạo đơn', async (key) => {
      await expect(
        service.create({ ...base, attachmentKeys: [key] }, 100),
      ).rejects.toThrow(BadRequestException);
      expect(mockLeaveRepo.save).not.toHaveBeenCalled();
      expect(mockAttachmentRepo.save).not.toHaveBeenCalled();
    });

    it('key đã gắn với đơn khác -> 400, KHÔNG tạo đơn', async () => {
      const key = 'leave-attachments/100/A_1_18-9-26_aa11bb22.png';
      mockAttachmentRepo.find.mockResolvedValue([{ id: 7, objectKey: key }]);
      await expect(
        service.create({ ...base, attachmentKeys: [key] }, 100),
      ).rejects.toThrow(BadRequestException);
      expect(mockLeaveRepo.save).not.toHaveBeenCalled();
    });

    it('key trùng lặp trong 1 request -> chỉ lưu 1 dòng đính kèm', async () => {
      const key = 'leave-attachments/100/A_1_18-9-26_aa11bb22.png';
      await service.create({ ...base, attachmentKeys: [key, key] }, 100);
      expect(mockAttachmentRepo.save).toHaveBeenCalledWith([
        { leaveRequestId: 30, objectKey: key },
      ]);
    });
  });
});
