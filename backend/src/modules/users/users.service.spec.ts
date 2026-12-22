import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken, getDataSourceToken } from '@nestjs/typeorm';
import * as bcrypt from 'bcrypt';
import {
  NotFoundException,
  BadRequestException,
  ForbiddenException,
  ConflictException,
  UnauthorizedException,
} from '@nestjs/common';
import { UsersService } from './users.service';
import { User } from '../../database/entities/user.entity';
import { Department } from '../../database/entities/department.entity';
import { RoleEntity } from '../../database/entities/role.entity';
import { AuditService } from '../audit/audit.service';
import { PermissionsVersionService } from '../permissions/permissions-version.service';
import { DepartmentsService } from '../departments/departments.service';
import { PositionsService } from '../positions/positions.service';
import { UploadsService } from '../uploads/uploads.service';
import { Role } from '../../common/enums/role.enum';
import { ApprovalStatus } from '../../common/enums/approval-status.enum';
import { addRefreshSession, parseRefreshStore } from '../../common/utils/refresh-session-store.util';
import { clearSessionIdCache, getCachedSessionIds } from '../../common/utils/session-alive-cache.util';
import { clearPasswordPolicyCache } from '../../common/utils/password-policy-cache.util';

describe('UsersService - Approval workflow (đăng ký công khai chờ duyệt)', () => {
  let service: UsersService;

  // QueryBuilder giả DÙNG CHUNG cho MỌI method của service gọi
  // usersRepository.createQueryBuilder(...) - generateNextEmployeeCode()
  // (.select().where().getRawOne()), updateOwnEmail()/changeOwnPassword()
  // (.addSelect().where().getOne()), listTrash()
  // (.withDeleted().leftJoinAndSelect().where().orderBy().getMany()),
  // saveRefreshToken() (.update().set().where().execute()). Mọi method chain
  // trả về chính nó (mockReturnThis), chỉ các "terminal" method
  // (getRawOne/getOne/getMany/execute) là async thật - test riêng tự gán lại
  // giá trị trả về khi cần khác mặc định.
  const mockQueryBuilder = {
    select: jest.fn().mockReturnThis(),
    addSelect: jest.fn().mockReturnThis(),
    where: jest.fn().mockReturnThis(),
    andWhere: jest.fn().mockReturnThis(),
    orderBy: jest.fn().mockReturnThis(),
    leftJoinAndSelect: jest.fn().mockReturnThis(),
    withDeleted: jest.fn().mockReturnThis(),
    update: jest.fn().mockReturnThis(),
    set: jest.fn().mockReturnThis(),
    getRawOne: jest.fn().mockResolvedValue({ maxNum: null }),
    getOne: jest.fn().mockResolvedValue(null),
    getMany: jest.fn().mockResolvedValue([]),
    execute: jest.fn().mockResolvedValue(undefined),
  };

  const mockUsersRepo = {
    create: jest.fn(),
    save: jest.fn(),
    find: jest.fn(),
    findOne: jest.fn(),
    update: jest.fn(),
    query: jest.fn(),
    // MỚI (isRootAdmin) - update()/create() dùng count() để chặn gỡ Root
    // Admin cuối cùng của hệ thống, xem JSDoc UsersService.update().
    count: jest.fn(),
    createQueryBuilder: jest.fn(() => mockQueryBuilder),
  };
  const mockAuditService = {
    logAction: jest.fn(),
    logActionAsync: jest.fn(),
    logSecurityEventAsync: jest.fn(),
  };
  const mockDepartmentsService = {
    findOne: jest.fn(),
  };
  // FIX: UsersService giờ inject thêm PositionsService (dùng bởi
  // createPendingRegistration() để validate positionId tồn tại khi đăng ký
  // công khai - xem WORKFLOW_LOG.md 2026-09-10 "positions.view") - thiếu mock
  // này sẽ fail TOÀN BỘ suite ngay từ bước `Test.createTestingModule().compile()`,
  // đúng y hệt lý do đã ghi cho DepartmentsService/UploadsService ở trên.
  const mockPositionsService = {
    findOne: jest.fn(),
  };
  // FIX: UsersService giờ inject thêm DataSource (@InjectDataSource() -
  // dùng bởi hardDeleteUser() để chạy transaction) - trước đây spec này
  // thiếu mock nên TOÀN BỘ suite (29/29 test, kể cả các test không liên
  // quan gì tới xoá user) fail ngay từ bước
  // `Test.createTestingModule().compile()`: "Nest can't resolve
  // dependencies of the UsersService (... ?)... argument DataSource at
  // index [5] is available in the RootTestModule module". `transaction()`
  // giả chạy callback với 1 `manager` giả có `.query()` - đủ để test hành
  // vi gọi transaction đúng cách mà không cần DB thật.
  const mockTransactionManager = {
    // ⚠️ hardDeleteUser() giờ CÓ 2 lệnh SELECT (department_managers) đọc
    // kết quả trả về (`.length`, `.map()`) - mặc định phải là mảng rỗng,
    // KHÔNG phải `undefined` (bản cũ chỉ toàn UPDATE/DELETE không đọc kết
    // quả nên `undefined` không sao, giờ khác).
    query: jest.fn().mockResolvedValue([]),
  };
  const mockDataSource = {
    transaction: jest.fn(async (cb: any) => cb(mockTransactionManager)),
  };
  // FIX: UsersService giờ inject thêm DepartmentRepository (dùng bởi
  // UsersAccessHelper.getManagedDepartmentIds/canManageUser - PERMISSIONS.md
  // mục 2.2/2.8) - trước đây spec này thiếu mock nên toàn bộ suite fail khi
  // Nest không resolve được dependency thứ 2 của constructor.
  const mockDepartmentsRepo = {
    find: jest.fn(),
    findOne: jest.fn(),
    // ⚠️ Đã chuyển từ cột đơn departments.manager_user_id sang bảng
    // nhiều-nhiều department_managers - UsersAccessHelper.getManagedDepartmentIds/
    // canManageUser() giờ lấy DepartmentManagerRepository qua
    // `departmentRepo.manager.getRepository(DepartmentManager)` (đúng pattern
    // dùng sẵn ở customers.service.ts), KHÔNG còn tự query Department.find({managerUserId}).
    manager: { getRepository: jest.fn() },
  };
  // Repo giả cho bảng department_managers - trả về DepartmentManagerHelper
  // khi mockDepartmentsRepo.manager.getRepository(DepartmentManager) được gọi.
  const mockDepartmentManagerRepo = {
    find: jest.fn(),
    findOne: jest.fn(),
  };
  // FIX: UsersService giờ inject thêm RoleEntityRepository (dùng bởi
  // validateRoleExists() - PERMISSIONS.md "role must be one of the
  // following values" bug fix) - spec này thiếu mock nên TOÀN BỘ suite
  // (kể cả các test không liên quan gì tới role) fail ngay từ bước
  // `Test.createTestingModule().compile()`, trước khi chạy tới bất kỳ
  // `it()` nào - Nest không resolve được dependency thứ 3 của constructor.
  // Mặc định `exists` trả `true` (role hợp lệ) để các test cũ (không nhắm
  // vào hành vi validate role) không bị ảnh hưởng ngoài ý muốn; test riêng
  // cho hành vi validate role đặt `mockResolvedValueOnce(false)`.
  const mockRoleRepo = {
    exists: jest.fn().mockResolvedValue(true),
  };
  const mockPermissionsVersionService = { bumpRef: jest.fn() };

  // FIX: UsersService giờ inject thêm UploadsService (dùng bởi
  // signAvatarUrl()/signAvatarUrls()/updateOwnAvatar() - tính năng avatar
  // qua Backblaze B2, xem PLAN_AVATAR_LEAVE_ATTACHMENT_BACKBLAZE_B2.md) -
  // spec này thiếu mock nên TOÀN BỘ suite (50/50 test, kể cả test không
  // liên quan gì tới avatar) fail ngay từ bước
  // `Test.createTestingModule().compile()`: "Nest can't resolve
  // dependencies of the UsersService (...) argument UploadsService at
  // index [5]". `avatarsBucket` là getter thật trong UploadsService (đọc
  // biến môi trường B2_BUCKET_AVATARS) nên mock bằng 1 string cố định,
  // không phải jest.fn().
  const mockUploadsService = {
    signAvatarGetUrl: jest.fn().mockResolvedValue('https://signed-get-url.example/avatar.webp'),
    invalidateAvatarUrl: jest.fn(),
    getLimits: jest.fn().mockResolvedValue({
      avatarMaxSizeKb: 1024,
      leaveAttachmentMaxSizeKb: 1536,
      leaveAttachmentMaxCount: 5,
    }),
    assertUploadedSizeWithinLimit: jest.fn().mockResolvedValue(undefined),
    deleteAvatar: jest.fn().mockResolvedValue(undefined),
    avatarsBucket: 'az-imgs-avatars-workbase',
  };

  beforeEach(async () => {
    jest.clearAllMocks();
    // jest.clearAllMocks() xoá luôn implementation .mockReturnThis()/
    // .mockResolvedValue() của queryBuilder giả - phải gán lại SAU khi clear.
    mockQueryBuilder.select.mockReturnThis();
    mockQueryBuilder.addSelect.mockReturnThis();
    mockQueryBuilder.where.mockReturnThis();
    mockQueryBuilder.andWhere.mockReturnThis();
    mockQueryBuilder.orderBy.mockReturnThis();
    mockQueryBuilder.leftJoinAndSelect.mockReturnThis();
    mockQueryBuilder.withDeleted.mockReturnThis();
    mockQueryBuilder.update.mockReturnThis();
    mockQueryBuilder.set.mockReturnThis();
    mockQueryBuilder.getRawOne.mockResolvedValue({ maxNum: null });
    mockQueryBuilder.getOne.mockResolvedValue(null);
    mockQueryBuilder.getMany.mockResolvedValue([]);
    mockQueryBuilder.execute.mockResolvedValue(undefined);
    mockRoleRepo.exists.mockResolvedValue(true);
    // [A1-RACE] approveUser()/rejectUser() giờ ghi bằng UPDATE có điều kiện và đọc `affected` - mặc định 1 dòng.
    mockUsersRepo.update.mockResolvedValue({ affected: 1 });
    mockDepartmentsRepo.manager.getRepository.mockReturnValue(mockDepartmentManagerRepo);
    mockPositionsService.findOne.mockReset();
    mockUploadsService.signAvatarGetUrl.mockResolvedValue('https://signed-get-url.example/avatar.webp');
    mockUploadsService.getLimits.mockResolvedValue({
      avatarMaxSizeKb: 1024,
      leaveAttachmentMaxSizeKb: 1536,
      leaveAttachmentMaxCount: 5,
    });
    mockUploadsService.assertUploadedSizeWithinLimit.mockResolvedValue(undefined);
    mockUploadsService.deleteAvatar.mockResolvedValue(undefined);
    mockTransactionManager.query.mockResolvedValue([]);
    mockDataSource.transaction.mockImplementation(async (cb: any) => cb(mockTransactionManager));

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        UsersService,
        { provide: getRepositoryToken(User), useValue: mockUsersRepo },
        { provide: getRepositoryToken(Department), useValue: mockDepartmentsRepo },
        { provide: getRepositoryToken(RoleEntity), useValue: mockRoleRepo },
        { provide: AuditService, useValue: mockAuditService },
        { provide: DepartmentsService, useValue: mockDepartmentsService },
        { provide: PositionsService, useValue: mockPositionsService },
        { provide: UploadsService, useValue: mockUploadsService },
        { provide: getDataSourceToken(), useValue: mockDataSource },
        { provide: PermissionsVersionService, useValue: mockPermissionsVersionService },
      ],
    }).compile();

    service = module.get<UsersService>(UsersService);
  });

  it('nên khởi tạo thành công service', () => {
    expect(service).toBeDefined();
  });

  describe('createPendingRegistration - Tạo user từ luồng tự đăng ký', () => {
    it('LUÔN tạo role=EMPLOYEE và approvalStatus=PENDING, bất kể data đầu vào', async () => {
      mockUsersRepo.create.mockImplementation((input: any) => input);
      mockUsersRepo.save.mockImplementation((entity: any) =>
        Promise.resolve({ id: 99, ...entity }),
      );

      const result = await service.createPendingRegistration({
        name: 'Nguyễn Văn A',
        email: 'a@example.com',
        password: 'da-hash-san',
      });

      // ⚠️ Đây là điểm quan trọng nhất của toàn bộ tính năng - hardcode cứng
      // role/approvalStatus, KHÔNG nhận từ tham số ngoài (tránh privilege
      // escalation qua endpoint đăng ký công khai).
      expect(mockUsersRepo.create).toHaveBeenCalledWith(
        expect.objectContaining({
          role: Role.EMPLOYEE,
          approvalStatus: ApprovalStatus.PENDING,
          isActive: true,
        }),
      );
      expect(result).toEqual(expect.objectContaining({ id: 99, email: 'a@example.com' }));
    });

    it('lưu đúng phone/departmentId khi có truyền vào, null/undefined khi không', async () => {
      mockUsersRepo.create.mockImplementation((input: any) => input);
      mockUsersRepo.save.mockImplementation((entity: any) => Promise.resolve(entity));
      mockDepartmentsService.findOne.mockResolvedValue({ id: 3, name: 'Kinh doanh', isActive: true });

      await service.createPendingRegistration({
        name: 'B',
        email: 'b@example.com',
        password: 'hash',
        phone: '0912345678',
        departmentId: 3,
      });

      expect(mockUsersRepo.create).toHaveBeenCalledWith(
        expect.objectContaining({ phone: '0912345678', departmentId: 3 }),
      );
    });

    it('KHÔNG gọi kiểm tra department nếu không truyền departmentId (tránh gọi thừa)', async () => {
      mockUsersRepo.create.mockImplementation((input: any) => input);
      mockUsersRepo.save.mockImplementation((entity: any) => Promise.resolve(entity));

      await service.createPendingRegistration({
        name: 'C',
        email: 'c@example.com',
        password: 'hash',
      });

      expect(mockDepartmentsService.findOne).not.toHaveBeenCalled();
    });

    it('⚠️ KIỂM TRA TÍNH THỐNG NHẤT DỮ LIỆU: ném lỗi nếu departmentId không tồn tại (endpoint công khai, ai cũng gửi được ID bịa)', async () => {
      mockDepartmentsService.findOne.mockRejectedValue(
        new NotFoundException('Không tìm thấy phòng ban với ID 999'),
      );

      await expect(
        service.createPendingRegistration({
          name: 'D',
          email: 'd@example.com',
          password: 'hash',
          departmentId: 999,
        }),
      ).rejects.toThrow(NotFoundException);

      // Không được lưu user khi department không hợp lệ - phải fail SỚM,
      // trước khi chạm tới usersRepository.save().
      expect(mockUsersRepo.save).not.toHaveBeenCalled();
    });

    it('⚠️ ném BadRequestException nếu departmentId tồn tại nhưng đã bị vô hiệu hoá (isActive=false) - không cho "lách" qua phòng ban không hiện trong danh sách công khai', async () => {
      mockDepartmentsService.findOne.mockResolvedValue({
        id: 5,
        name: 'Phòng đã đóng',
        isActive: false,
      });

      await expect(
        service.createPendingRegistration({
          name: 'E',
          email: 'e@example.com',
          password: 'hash',
          departmentId: 5,
        }),
      ).rejects.toThrow(BadRequestException);

      expect(mockUsersRepo.save).not.toHaveBeenCalled();
    });

    // ⚠️ MỚI - mirror đúng bộ 3 test departmentId ở trên cho positionId
    // (xem WORKFLOW_LOG.md 2026-09-10 "positions.view" - luồng đăng ký công
    // khai giờ cũng nhận positionId, phải validate TỒN TẠI trước khi lưu).
    it('lưu đúng positionId khi có truyền vào', async () => {
      mockUsersRepo.create.mockImplementation((input: any) => input);
      mockUsersRepo.save.mockImplementation((entity: any) => Promise.resolve(entity));
      mockPositionsService.findOne.mockResolvedValue({ id: 4, code: 'content', name: 'Content' });

      await service.createPendingRegistration({
        name: 'F',
        email: 'f@example.com',
        password: 'hash',
        positionId: 4,
      });

      expect(mockPositionsService.findOne).toHaveBeenCalledWith(4);
      expect(mockUsersRepo.create).toHaveBeenCalledWith(
        expect.objectContaining({ positionId: 4 }),
      );
    });

    it('KHÔNG gọi kiểm tra Position nếu không truyền positionId (tránh gọi thừa)', async () => {
      mockUsersRepo.create.mockImplementation((input: any) => input);
      mockUsersRepo.save.mockImplementation((entity: any) => Promise.resolve(entity));

      await service.createPendingRegistration({
        name: 'G',
        email: 'g@example.com',
        password: 'hash',
      });

      expect(mockPositionsService.findOne).not.toHaveBeenCalled();
    });

    it('⚠️ KIỂM TRA TÍNH THỐNG NHẤT DỮ LIỆU: ném NotFoundException nếu positionId không tồn tại (endpoint công khai, ai cũng gửi được ID bịa)', async () => {
      mockPositionsService.findOne.mockRejectedValue(
        new NotFoundException('Không tìm thấy vị trí với ID 999'),
      );

      await expect(
        service.createPendingRegistration({
          name: 'H',
          email: 'h@example.com',
          password: 'hash',
          positionId: 999,
        }),
      ).rejects.toThrow(NotFoundException);

      expect(mockUsersRepo.save).not.toHaveBeenCalled();
    });
  });

  describe('findPendingApprovals - Danh sách chờ duyệt', () => {
    it('chỉ lọc theo approvalStatus=PENDING, sắp xếp cũ nhất trước (FIFO)', async () => {
      mockUsersRepo.find.mockResolvedValue([]);

      await service.findPendingApprovals(1, Role.ADMIN, 'all');

      expect(mockUsersRepo.find).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { approvalStatus: ApprovalStatus.PENDING },
          order: { createdAt: 'ASC' },
        }),
      );
    });

    // ── PERMISSIONS.md mục 2.8: Manager chỉ thấy user đăng ký vào ĐÚNG
    // phòng ban mình quản lý - khoá lại hành vi này bằng spec, trước đây
    // code đã đúng nhưng hoàn toàn chưa có test nào che phủ nhánh Manager.
    it('MANAGER: chỉ lọc user đăng ký vào phòng ban mình quản lý (departmentId IN managedIds)', async () => {
      mockDepartmentManagerRepo.find.mockResolvedValue([{ departmentId: 2 }, { departmentId: 5 }]);
      mockUsersRepo.find.mockResolvedValue([]);

      await service.findPendingApprovals(7, Role.MANAGER, 'department');

      expect(mockDepartmentManagerRepo.find).toHaveBeenCalledWith(
        expect.objectContaining({ where: { userId: 7 } }),
      );
      expect(mockUsersRepo.find).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { approvalStatus: ApprovalStatus.PENDING, departmentId: expect.anything() },
        }),
      );
    });

    it('MANAGER chưa quản lý phòng ban nào: trả về [] NGAY, không gọi usersRepository.find (tránh lộ toàn bộ danh sách)', async () => {
      mockDepartmentManagerRepo.find.mockResolvedValue([]);

      const result = await service.findPendingApprovals(7, Role.MANAGER, 'department');

      expect(result).toEqual([]);
      expect(mockUsersRepo.find).not.toHaveBeenCalled();
    });
  });

  describe('approveUser - Duyệt tài khoản', () => {
    const pendingUser = () => ({
      id: 10,
      email: 'a@example.com',
      role: Role.EMPLOYEE,
      approvalStatus: ApprovalStatus.PENDING,
      departmentId: null,
      rejectionReason: null,
    });

    it('ném NotFoundException nếu không tìm thấy user', async () => {
      mockUsersRepo.findOne.mockResolvedValue(null);

      await expect(service.approveUser(999, 1, Role.ADMIN, 'all')).rejects.toThrow(NotFoundException);
    });

    it('ném BadRequestException nếu user không ở trạng thái PENDING (vd đã approved/rejected từ trước)', async () => {
      mockUsersRepo.findOne.mockResolvedValue({
        ...pendingUser(),
        approvalStatus: ApprovalStatus.APPROVED,
      });

      await expect(service.approveUser(10, 1, Role.ADMIN, 'all')).rejects.toThrow(BadRequestException);
    });

    it('chuyển approvalStatus sang APPROVED, ghi approvedById/approvedAt, KHÔNG đổi role nếu không truyền override', async () => {
      mockUsersRepo.findOne.mockResolvedValue(pendingUser());
      mockUsersRepo.save.mockImplementation((u: any) => Promise.resolve(u));

      const result = await service.approveUser(10, 5, Role.ADMIN, 'all');

      expect(result.approvalStatus).toBe(ApprovalStatus.APPROVED);
      expect(result.role).toBe(Role.EMPLOYEE); // giữ nguyên, không override
      // [A1-RACE] ghi bằng UPDATE có điều kiện approval_status = pending (không còn save() cả entity)
      expect(mockUsersRepo.update).toHaveBeenCalledWith(
        { id: 10, approvalStatus: ApprovalStatus.PENDING },
        expect.objectContaining({ approvalStatus: ApprovalStatus.APPROVED, approvedById: 5 }),
      );
      expect(mockUsersRepo.update.mock.calls[0][1]).not.toHaveProperty('role');
      expect(mockUsersRepo.update.mock.calls[0][1].approvedAt).toBeInstanceOf(Date);
    });

    it('đổi role/departmentId theo overrides khi duyệt kèm chỉ định', async () => {
      mockUsersRepo.findOne.mockResolvedValue(pendingUser());
      mockUsersRepo.save.mockImplementation((u: any) => Promise.resolve(u));

      await service.approveUser(10, 5, Role.ADMIN, 'all', { role: Role.MANAGER, departmentId: 2 });

      expect(mockUsersRepo.update).toHaveBeenCalledWith(
        { id: 10, approvalStatus: ApprovalStatus.PENDING },
        expect.objectContaining({ role: Role.MANAGER, departmentId: 2 }),
      );
    });

    it('KHÔNG trả về password trong kết quả (dùng omitPassword)', async () => {
      mockUsersRepo.findOne.mockResolvedValue({ ...pendingUser(), password: 'hash-bi-lo' });

      const result = await service.approveUser(10, 5, Role.ADMIN, 'all');

      expect((result as any).password).toBeUndefined();
    });

    // ── PERMISSIONS.md mục 2.8: Manager chỉ duyệt được tài khoản đăng ký
    // ĐÚNG phòng ban mình quản lý - trước đây code đã đúng nhưng chưa có
    // spec nào khoá lại hành vi này (kể cả 3 case: đúng phòng ban / sai
    // phòng ban / đổi departmentId sang phòng ban không quản lý).
    it('MANAGER duyệt user đăng ký ĐÚNG phòng ban mình quản lý -> thành công', async () => {
      mockUsersRepo.findOne.mockResolvedValue({ ...pendingUser(), departmentId: 2 });
      mockDepartmentManagerRepo.find.mockResolvedValue([{ departmentId: 2 }]);
      mockUsersRepo.save.mockImplementation((u: any) => Promise.resolve(u));

      const result = await service.approveUser(10, 7, Role.MANAGER, 'department');

      expect(result.approvalStatus).toBe(ApprovalStatus.APPROVED);
    });

    it('MANAGER duyệt user đăng ký SAI phòng ban (không quản lý) -> ForbiddenException, KHÔNG được save', async () => {
      mockUsersRepo.findOne.mockResolvedValue({ ...pendingUser(), departmentId: 99 });
      mockDepartmentManagerRepo.find.mockResolvedValue([{ departmentId: 2 }]); // chỉ quản lý phòng 2, không phải 99

      await expect(service.approveUser(10, 7, Role.MANAGER, 'department')).rejects.toThrow(ForbiddenException);
      expect(mockUsersRepo.save).not.toHaveBeenCalled();
      expect(mockUsersRepo.update).not.toHaveBeenCalled();
    });

    it('MANAGER duyệt đúng phòng ban NHƯNG override sang phòng ban không quản lý -> ForbiddenException', async () => {
      mockUsersRepo.findOne.mockResolvedValue({ ...pendingUser(), departmentId: 2 });
      mockDepartmentManagerRepo.find.mockResolvedValue([{ departmentId: 2 }]); // chỉ quản lý phòng 2

      await expect(
        service.approveUser(10, 7, Role.MANAGER, 'department', { departmentId: 99 }),
      ).rejects.toThrow(ForbiddenException);
      expect(mockUsersRepo.save).not.toHaveBeenCalled();
      expect(mockUsersRepo.update).not.toHaveBeenCalled();
    });

    it('MANAGER duyệt user CHƯA có departmentId (đăng ký không chọn phòng ban) -> ForbiddenException (không có gì để đối chiếu quyền quản lý)', async () => {
      mockUsersRepo.findOne.mockResolvedValue({ ...pendingUser(), departmentId: null });
      mockDepartmentManagerRepo.find.mockResolvedValue([{ departmentId: 2 }]);

      await expect(service.approveUser(10, 7, Role.MANAGER, 'department')).rejects.toThrow(ForbiddenException);
    });
  });

  describe('rejectUser - Từ chối tài khoản', () => {
    const pendingUser = () => ({
      id: 11,
      approvalStatus: ApprovalStatus.PENDING,
      rejectionReason: null,
    });

    it('ném NotFoundException nếu không tìm thấy user', async () => {
      mockUsersRepo.findOne.mockResolvedValue(null);

      await expect(service.rejectUser(999, 1, Role.ADMIN, 'all', 'lý do')).rejects.toThrow(NotFoundException);
    });

    it('ném BadRequestException nếu user không ở trạng thái PENDING', async () => {
      mockUsersRepo.findOne.mockResolvedValue({
        ...pendingUser(),
        approvalStatus: ApprovalStatus.REJECTED,
      });

      await expect(service.rejectUser(11, 1, Role.ADMIN, 'all', 'lý do')).rejects.toThrow(BadRequestException);
    });

    it('chuyển approvalStatus sang REJECTED, lưu đúng lý do (trim khoảng trắng)', async () => {
      mockUsersRepo.findOne.mockResolvedValue(pendingUser());
      mockUsersRepo.save.mockImplementation((u: any) => Promise.resolve(u));

      const result = await service.rejectUser(11, 5, Role.ADMIN, 'all', '  Không hợp lệ  ');

      expect(result.approvalStatus).toBe(ApprovalStatus.REJECTED);
      expect(mockUsersRepo.update).toHaveBeenCalledWith(
        { id: 11, approvalStatus: ApprovalStatus.PENDING },
        expect.objectContaining({ rejectionReason: 'Không hợp lệ' }),
      );
    });

    it('từ chối = XOÁ MỀM luôn: set deletedAt + deletedById = người từ chối', async () => {
      mockUsersRepo.findOne.mockResolvedValue(pendingUser());
      mockUsersRepo.save.mockImplementation((u: any) => Promise.resolve(u));

      await service.rejectUser(11, 5, Role.ADMIN, 'all', 'Không hợp lệ');

      expect(mockUsersRepo.update).toHaveBeenCalledWith(
        { id: 11, approvalStatus: ApprovalStatus.PENDING },
        expect.objectContaining({ deletedAt: expect.any(Date), deletedById: 5 }),
      );
    });

    it('lưu rejectionReason = null nếu không truyền lý do (hoặc chuỗi rỗng)', async () => {
      mockUsersRepo.findOne.mockResolvedValue(pendingUser());
      mockUsersRepo.save.mockImplementation((u: any) => Promise.resolve(u));

      await service.rejectUser(11, 5, Role.ADMIN, 'all', '   ');

      expect(mockUsersRepo.update).toHaveBeenCalledWith(
        { id: 11, approvalStatus: ApprovalStatus.PENDING },
        expect.objectContaining({ rejectionReason: null }),
      );
    });

    // ── PERMISSIONS.md mục 2.8: cùng rule với approveUser - Manager chỉ từ
    // chối được tài khoản đăng ký đúng phòng ban mình quản lý.
    it('MANAGER từ chối user đăng ký ĐÚNG phòng ban mình quản lý -> thành công', async () => {
      mockUsersRepo.findOne.mockResolvedValue({ ...pendingUser(), departmentId: 2 });
      mockDepartmentManagerRepo.find.mockResolvedValue([{ departmentId: 2 }]);
      mockUsersRepo.save.mockImplementation((u: any) => Promise.resolve(u));

      const result = await service.rejectUser(11, 7, Role.MANAGER, 'department', 'Không đủ hồ sơ');

      expect(result.approvalStatus).toBe(ApprovalStatus.REJECTED);
    });

    it('MANAGER từ chối user đăng ký SAI phòng ban (không quản lý) -> ForbiddenException, KHÔNG được save', async () => {
      mockUsersRepo.findOne.mockResolvedValue({ ...pendingUser(), departmentId: 99 });
      mockDepartmentManagerRepo.find.mockResolvedValue([{ departmentId: 2 }]);

      await expect(service.rejectUser(11, 7, Role.MANAGER, 'department', 'lý do')).rejects.toThrow(
        ForbiddenException,
      );
      expect(mockUsersRepo.save).not.toHaveBeenCalled();
      expect(mockUsersRepo.update).not.toHaveBeenCalled();
    });
  });

  describe('Mã nhân viên (employeeCode) - tự sinh AZ+N tăng dần', () => {
    it('createPendingRegistration: tự sinh "AZ001" khi CHƯA có mã nào khớp định dạng AZ<số>', async () => {
      mockQueryBuilder.getRawOne.mockResolvedValue({ maxNum: null });
      mockUsersRepo.create.mockImplementation((input: any) => input);
      mockUsersRepo.save.mockImplementation((entity: any) => Promise.resolve({ id: 1, ...entity }));

      await service.createPendingRegistration({
        name: 'A',
        email: 'a@example.com',
        password: 'hash',
      });

      expect(mockUsersRepo.create).toHaveBeenCalledWith(
        expect.objectContaining({ employeeCode: 'AZ001' }),
      );
    });

    it('createPendingRegistration: mã lớn nhất hiện có là AZ005 -> sinh tiếp "AZ006"', async () => {
      mockQueryBuilder.getRawOne.mockResolvedValue({ maxNum: '5' });
      mockUsersRepo.create.mockImplementation((input: any) => input);
      mockUsersRepo.save.mockImplementation((entity: any) => Promise.resolve({ id: 1, ...entity }));

      await service.createPendingRegistration({
        name: 'A',
        email: 'a@example.com',
        password: 'hash',
      });

      expect(mockUsersRepo.create).toHaveBeenCalledWith(
        expect.objectContaining({ employeeCode: 'AZ006' }),
      );
    });

    it('create (admin thêm nhân viên): tự sinh mã nếu không nhập employeeCode', async () => {
      mockUsersRepo.findOne.mockResolvedValue(null); // không trùng email
      mockQueryBuilder.getRawOne.mockResolvedValue({ maxNum: '10' });
      mockUsersRepo.create.mockImplementation((input: any) => input);
      mockUsersRepo.save.mockImplementation((entity: any) => Promise.resolve({ id: 2, ...entity }));

      await service.create(
        { email: 'x@example.com', name: 'X', password: 'Password@123', role: Role.EMPLOYEE } as any,
        1,
        Role.ADMIN,
      );

      expect(mockUsersRepo.create).toHaveBeenCalledWith(
        expect.objectContaining({ employeeCode: 'AZ011' }),
      );
    });

    it('create: admin nhập tay employeeCode đã tồn tại -> ConflictException, KHÔNG gọi save', async () => {
      // Lần findOne đầu = check trùng email (null = chưa trùng), lần 2 = check trùng mã (có -> trùng).
      mockUsersRepo.findOne
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce({ id: 5, employeeCode: 'AZ005' });

      await expect(
        service.create(
          {
            email: 'y@example.com',
            name: 'Y',
            password: 'Password@123',
            role: Role.EMPLOYEE,
            employeeCode: 'AZ005',
          } as any,
          1,
          Role.ADMIN,
        ),
      ).rejects.toThrow(ConflictException);
      expect(mockUsersRepo.save).not.toHaveBeenCalled();
    });

    it('[EC-2] create: email trùng tài khoản trong Thùng rác -> 409 nói rõ Thùng rác (tìm kèm withDeleted, không để DB ném ER_DUP_ENTRY 500)', async () => {
      mockUsersRepo.findOne.mockResolvedValueOnce({ id: 9, name: 'NV cũ', email: 'y@example.com', deletedAt: new Date() });

      await expect(
        service.create({ email: 'y@example.com', name: 'Y', password: 'Password@123', role: Role.EMPLOYEE } as any, 1, Role.ADMIN),
      ).rejects.toThrow(/NV cũ" trong Thùng rác/);
      expect(mockUsersRepo.findOne).toHaveBeenNthCalledWith(1, expect.objectContaining({ where: { email: 'y@example.com' }, withDeleted: true }));
      expect(mockUsersRepo.save).not.toHaveBeenCalled();
    });

    // [CROSS-DELETE] EC-1..3 - xem "AZ-Workbase Skills/CROSS_DELETE_CASES.md"
    it('[EC-1] tự sinh mã: MAX tính CẢ Thùng rác (withDeleted) -> mã của NV đã xoá mềm (vd AZ012) không bị sinh lại', async () => {
      mockUsersRepo.findOne.mockResolvedValue(null);
      mockQueryBuilder.getRawOne.mockResolvedValueOnce({ maxNum: '12' }); // AZ012 đang nằm Thùng rác
      mockUsersRepo.create.mockImplementation((input: any) => input);
      mockUsersRepo.save.mockImplementation(async (u: any) => ({ id: 30, ...u }));

      await service.create({ email: 'moi@example.com', name: 'Mới', password: 'Password@123', role: Role.EMPLOYEE } as any, 1, Role.ADMIN);

      expect(mockQueryBuilder.withDeleted).toHaveBeenCalled();
      expect(mockUsersRepo.save).toHaveBeenCalledWith(expect.objectContaining({ employeeCode: 'AZ013' }));
    });

    it('[EC-3] mã của NV đã XOÁ CỨNG (không còn dòng nào giữ) -> NV mới dùng lại được, không xung đột', async () => {
      mockUsersRepo.findOne.mockResolvedValueOnce(null).mockResolvedValueOnce(null); // email / mã: không còn ai (kể cả Thùng rác)
      mockUsersRepo.create.mockImplementation((input: any) => input);
      mockUsersRepo.save.mockImplementation(async (u: any) => ({ id: 31, ...u }));

      await service.create({ email: 'lai@example.com', name: 'Lại', password: 'Password@123', role: Role.EMPLOYEE, employeeCode: 'AZ001' } as any, 1, Role.ADMIN);

      expect(mockUsersRepo.save).toHaveBeenCalledWith(expect.objectContaining({ employeeCode: 'AZ001' }));
    });

    it('[EC-2] create: mã NV trùng tài khoản trong Thùng rác -> 409 (tìm kèm withDeleted)', async () => {
      mockUsersRepo.findOne
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce({ id: 9, name: 'NV cũ', employeeCode: 'AZ009', deletedAt: new Date() });

      await expect(
        service.create({ email: 'z@example.com', name: 'Z', password: 'Password@123', role: Role.EMPLOYEE, employeeCode: 'AZ009' } as any, 1, Role.ADMIN),
      ).rejects.toThrow(/AZ009" đang thuộc tài khoản "NV cũ" trong Thùng rác/);
      expect(mockUsersRepo.findOne).toHaveBeenNthCalledWith(2, expect.objectContaining({ where: { employeeCode: 'AZ009' }, withDeleted: true }));
      expect(mockUsersRepo.save).not.toHaveBeenCalled();
    });

    it('create: admin nhập tay employeeCode chưa tồn tại -> dùng đúng mã đó, KHÔNG tự sinh', async () => {
      mockUsersRepo.findOne
        .mockResolvedValueOnce(null) // check trùng email
        .mockResolvedValueOnce(null); // check trùng mã -> chưa có ai dùng
      mockUsersRepo.create.mockImplementation((input: any) => input);
      mockUsersRepo.save.mockImplementation((entity: any) => Promise.resolve({ id: 3, ...entity }));

      await service.create(
        {
          email: 'z@example.com',
          name: 'Z',
          password: 'Password@123',
          role: Role.EMPLOYEE,
          employeeCode: 'AZ099',
        } as any,
        1,
        Role.ADMIN,
      );

      expect(mockUsersRepo.create).toHaveBeenCalledWith(
        expect.objectContaining({ employeeCode: 'AZ099' }),
      );
      // Không cần gọi tới generateNextEmployeeCode() (queryBuilder) khi đã có mã nhập tay hợp lệ.
      expect(mockUsersRepo.createQueryBuilder).not.toHaveBeenCalled();
    });
  });

  // ==========================================================================
  // isRootAdmin (migration AddIsRootAdminToUsers1781000000000) - CHỈ Root
  // Admin hiện tại mới được set/đổi field này cho user khác, và Root Admin
  // cuối cùng không thể bị gỡ (tránh khoá cứng hệ thống).
  // ==========================================================================
  describe('create - isRootAdmin', () => {
    it('Admin THƯỜNG (isRootAdmin=false) cố gửi isRootAdmin=true -> ForbiddenException, KHÔNG lưu', async () => {
      mockUsersRepo.findOne.mockResolvedValue(null); // không trùng email

      await expect(
        service.create(
          { email: 'x@example.com', name: 'X', password: 'Password@123', role: Role.ADMIN, isRootAdmin: true } as any,
          1,
          Role.ADMIN,
          undefined,
          false, // creatorIsRootAdmin
        ),
      ).rejects.toThrow(ForbiddenException);
      expect(mockUsersRepo.save).not.toHaveBeenCalled();
    });

    it('Root Admin gửi isRootAdmin=true nhưng role KHÁC admin -> BadRequestException', async () => {
      mockUsersRepo.findOne.mockResolvedValue(null);

      await expect(
        service.create(
          { email: 'x@example.com', name: 'X', password: 'Password@123', role: Role.EMPLOYEE, isRootAdmin: true } as any,
          1,
          Role.ADMIN,
          undefined,
          true,
        ),
      ).rejects.toThrow(BadRequestException);
      expect(mockUsersRepo.save).not.toHaveBeenCalled();
    });

    it('Root Admin gửi isRootAdmin=true + role=admin -> tạo thành công', async () => {
      mockUsersRepo.findOne.mockResolvedValue(null);
      mockQueryBuilder.getRawOne.mockResolvedValue({ maxNum: null });
      mockUsersRepo.create.mockImplementation((input: any) => input);
      mockUsersRepo.save.mockImplementation((entity: any) => Promise.resolve({ id: 9, ...entity }));

      await service.create(
        { email: 'root2@example.com', name: 'Root 2', password: 'Password@123', role: Role.ADMIN, isRootAdmin: true } as any,
        1,
        Role.ADMIN,
        undefined,
        true,
      );

      expect(mockUsersRepo.save).toHaveBeenCalled();
    });
  });

  describe('update - isRootAdmin', () => {
    it('Admin THƯỜNG cố bật isRootAdmin cho user khác -> ForbiddenException, KHÔNG save', async () => {
      mockUsersRepo.findOne.mockResolvedValue({ id: 2, role: Role.ADMIN, isRootAdmin: false, departmentId: null });

      await expect(
        service.update(2, { isRootAdmin: true } as any, 1, Role.ADMIN, undefined, false),
      ).rejects.toThrow(ForbiddenException);
      expect(mockUsersRepo.save).not.toHaveBeenCalled();
    });

    it('Root Admin gỡ Root Admin của người khác NHƯNG đó là Root Admin cuối cùng -> ForbiddenException', async () => {
      mockUsersRepo.findOne.mockResolvedValue({ id: 2, role: Role.ADMIN, isRootAdmin: true, departmentId: null });
      mockUsersRepo.count.mockResolvedValue(1); // chỉ còn đúng 1 Root Admin (chính là user#2)
      // ⚠️ Đổi isRootAdmin giờ BẮT BUỘC currentPassword (xác nhận mật khẩu
      // của chính Root Admin đang thao tác) - xem users.service.ts. Test
      // này chỉ nhắm vào rule "Root Admin cuối cùng", nên phải qua được
      // bước xác thực mật khẩu TRƯỚC để chạm đúng nhánh cần test.
      const hashed = await bcrypt.hash('MatKhauDung', 10);
      mockQueryBuilder.getOne.mockResolvedValue({ id: 1, password: hashed });

      await expect(
        service.update(2, { isRootAdmin: false, currentPassword: 'MatKhauDung' } as any, 1, Role.ADMIN, undefined, true),
      ).rejects.toThrow(ForbiddenException);
      expect(mockUsersRepo.save).not.toHaveBeenCalled();
    });

    it('Root Admin gỡ Root Admin của người khác, còn ÍT NHẤT 1 Root Admin khác -> thành công', async () => {
      const user = { id: 2, role: Role.ADMIN, isRootAdmin: true, departmentId: null };
      mockUsersRepo.findOne.mockResolvedValue(user);
      mockUsersRepo.count.mockResolvedValue(2); // còn Root Admin khác
      mockUsersRepo.save.mockImplementation((entity: any) => Promise.resolve(entity));
      const hashed = await bcrypt.hash('MatKhauDung', 10);
      mockQueryBuilder.getOne.mockResolvedValue({ id: 1, password: hashed });

      await service.update(2, { isRootAdmin: false, currentPassword: 'MatKhauDung' } as any, 1, Role.ADMIN, undefined, true);

      expect(mockUsersRepo.save).toHaveBeenCalledWith(expect.objectContaining({ isRootAdmin: false }));
    });

    it('Root Admin đổi role của 1 Root Admin khác sang role không phải admin (không đụng field isRootAdmin) -> tự động tước cờ, cần còn Root Admin khác', async () => {
      const user = { id: 2, role: Role.ADMIN, isRootAdmin: true, departmentId: null };
      mockUsersRepo.findOne.mockResolvedValue(user);
      mockUsersRepo.count.mockResolvedValue(2);
      mockUsersRepo.save.mockImplementation((entity: any) => Promise.resolve(entity));

      await service.update(2, { role: Role.EMPLOYEE } as any, 1, Role.ADMIN, undefined, true);

      expect(mockUsersRepo.save).toHaveBeenCalledWith(
        expect.objectContaining({ role: Role.EMPLOYEE, isRootAdmin: false }),
      );
    });
  });

  // ==========================================================================
  // PROFILE TỰ PHỤC VỤ (updateOwnProfile/updateOwnEmail/changeOwnPassword) +
  // XOÁ TÀI KHOẢN MỀM -> CỨNG (softDeleteUser/listTrash/restoreUser/
  // hardDeleteUser) - coverage mới cho các method thêm ở commit
  // "Feat: Setup for Delete user and profile can editable" /
  // "Feat: Update for user service and controller, add more dto".
  // ==========================================================================
  describe('updateOwnProfile - Tự sửa tên/SĐT của chính mình', () => {
    it('ném NotFoundException nếu không tìm thấy user', async () => {
      mockUsersRepo.findOne.mockResolvedValue(null);

      await expect(service.updateOwnProfile(1, { name: 'A' })).rejects.toThrow(NotFoundException);
      expect(mockUsersRepo.save).not.toHaveBeenCalled();
    });

    it('chỉ cập nhật field có truyền vào (name/phone), bỏ qua field undefined, ghi audit log', async () => {
      const existing = { id: 1, name: 'Cũ', phone: '0900000000', email: 'a@x.com' };
      mockUsersRepo.findOne.mockResolvedValue(existing);
      mockUsersRepo.save.mockImplementation((u: any) => Promise.resolve(u));

      const result = await service.updateOwnProfile(1, { name: 'Mới' });

      expect(mockUsersRepo.save).toHaveBeenCalledWith(
        expect.objectContaining({ name: 'Mới', phone: '0900000000' }),
      );
      expect(result.name).toBe('Mới');
      expect(mockAuditService.logActionAsync).toHaveBeenCalledWith(
        1,
        'UPDATE_OWN_PROFILE',
        'user',
        1,
        expect.any(Object),
        expect.any(Object),
      );
    });
  });

  describe('updateOwnEmail - Tự đổi Email (cần nhập lại mật khẩu hiện tại)', () => {
    it('ném NotFoundException nếu không tìm thấy user', async () => {
      mockQueryBuilder.getOne.mockResolvedValue(null);

      await expect(
        service.updateOwnEmail(1, { email: 'new@x.com', currentPassword: 'x' }),
      ).rejects.toThrow(NotFoundException);
    });

    it('ném UnauthorizedException nếu mật khẩu hiện tại sai', async () => {
      const hashed = await bcrypt.hash('MatKhauDung', 10);
      mockQueryBuilder.getOne.mockResolvedValue({ id: 1, email: 'old@x.com', password: hashed });

      await expect(
        service.updateOwnEmail(1, { email: 'new@x.com', currentPassword: 'SAI' }),
      ).rejects.toThrow(UnauthorizedException);
      expect(mockUsersRepo.save).not.toHaveBeenCalled();
    });

    it('ném ConflictException nếu email mới đã bị người khác dùng', async () => {
      const hashed = await bcrypt.hash('MatKhauDung', 10);
      mockQueryBuilder.getOne.mockResolvedValue({ id: 1, email: 'old@x.com', password: hashed });
      mockUsersRepo.findOne.mockResolvedValue({ id: 2, email: 'new@x.com' });

      await expect(
        service.updateOwnEmail(1, { email: 'new@x.com', currentPassword: 'MatKhauDung' }),
      ).rejects.toThrow(ConflictException);
      expect(mockUsersRepo.save).not.toHaveBeenCalled();
    });

    it('[EC-2] email mới thuộc tài khoản trong Thùng rác -> 409 nói rõ Thùng rác', async () => {
      const hashed = await bcrypt.hash('MatKhauDung', 10);
      mockQueryBuilder.getOne.mockResolvedValue({ id: 1, email: 'old@x.com', password: hashed });
      mockUsersRepo.findOne.mockResolvedValue({ id: 2, name: 'NV cũ', email: 'new@x.com', deletedAt: new Date() });

      await expect(
        service.updateOwnEmail(1, { email: 'new@x.com', currentPassword: 'MatKhauDung' }),
      ).rejects.toThrow(/Thùng rác/);
      expect(mockUsersRepo.findOne).toHaveBeenCalledWith({ where: { email: 'new@x.com' }, withDeleted: true });
      expect(mockUsersRepo.save).not.toHaveBeenCalled();
    });

    it('KHÔNG check trùng nếu email mới trùng chính email cũ (không đổi gì)', async () => {
      const hashed = await bcrypt.hash('MatKhauDung', 10);
      mockQueryBuilder.getOne.mockResolvedValue({ id: 1, email: 'old@x.com', password: hashed });
      mockUsersRepo.save.mockImplementation((u: any) => Promise.resolve(u));

      await service.updateOwnEmail(1, { email: 'old@x.com', currentPassword: 'MatKhauDung' });

      expect(mockUsersRepo.findOne).not.toHaveBeenCalled();
      expect(mockUsersRepo.save).toHaveBeenCalled();
    });

    it('đổi Email thành công khi mật khẩu đúng và email chưa ai dùng, ghi audit log', async () => {
      const hashed = await bcrypt.hash('MatKhauDung', 10);
      mockQueryBuilder.getOne.mockResolvedValue({ id: 1, email: 'old@x.com', password: hashed });
      mockUsersRepo.findOne.mockResolvedValue(null); // chưa ai dùng email mới
      mockUsersRepo.save.mockImplementation((u: any) => Promise.resolve(u));

      const result = await service.updateOwnEmail(1, { email: 'new@x.com', currentPassword: 'MatKhauDung' });

      expect(result.email).toBe('new@x.com');
      expect(mockAuditService.logActionAsync).toHaveBeenCalledWith(
        1,
        'UPDATE_OWN_EMAIL',
        'user',
        1,
        { email: 'old@x.com' },
        { email: 'new@x.com' },
      );
    });
  });

  describe('changeOwnPassword - Tự đổi mật khẩu (cần mật khẩu hiện tại + nhập lại khớp)', () => {
    it('ném BadRequestException nếu newPassword/confirmNewPassword không khớp', async () => {
      await expect(
        service.changeOwnPassword(1, {
          currentPassword: 'x',
          newPassword: 'MoiA@123',
          confirmNewPassword: 'MoiB@123',
        }),
      ).rejects.toThrow(BadRequestException);
      // Fail ngay ở bước validate, không được đụng tới DB.
      expect(mockUsersRepo.createQueryBuilder).not.toHaveBeenCalled();
    });

    it('ném BadRequestException nếu mật khẩu mới TRÙNG mật khẩu hiện tại (không đụng DB)', async () => {
      await expect(
        service.changeOwnPassword(1, {
          currentPassword: 'Cu@12345',
          newPassword: 'Cu@12345',
          confirmNewPassword: 'Cu@12345',
        }),
      ).rejects.toThrow('Mật khẩu mới phải khác mật khẩu hiện tại');
      expect(mockUsersRepo.createQueryBuilder).not.toHaveBeenCalled();
      expect(mockUsersRepo.update).not.toHaveBeenCalled();
    });

    it('ném NotFoundException nếu không tìm thấy user', async () => {
      mockQueryBuilder.getOne.mockResolvedValue(null);

      await expect(
        service.changeOwnPassword(1, {
          currentPassword: 'x',
          newPassword: 'MoiA@123',
          confirmNewPassword: 'MoiA@123',
        }),
      ).rejects.toThrow(NotFoundException);
    });

    it('ném UnauthorizedException nếu mật khẩu hiện tại sai', async () => {
      const hashed = await bcrypt.hash('MatKhauDung', 10);
      mockQueryBuilder.getOne.mockResolvedValue({ id: 1, password: hashed });

      await expect(
        service.changeOwnPassword(1, {
          currentPassword: 'SAI',
          newPassword: 'MoiA@123',
          confirmNewPassword: 'MoiA@123',
        }),
      ).rejects.toThrow(UnauthorizedException);
      expect(mockUsersRepo.update).not.toHaveBeenCalled();
    });

    it('đổi mật khẩu thành công: hash mật khẩu mới, thu hồi refresh token, ghi audit log', async () => {
      const hashed = await bcrypt.hash('MatKhauDung', 10);
      mockQueryBuilder.getOne.mockResolvedValue({ id: 1, password: hashed });
      mockUsersRepo.update.mockResolvedValue(undefined);

      const result = await service.changeOwnPassword(1, {
        currentPassword: 'MatKhauDung',
        newPassword: 'MoiA@123',
        confirmNewPassword: 'MoiA@123',
      });

      expect(result.success).toBe(true);
      expect(mockUsersRepo.update).toHaveBeenCalledWith(1, { password: expect.any(String) });
      // saveRefreshToken(userId, null) đi qua createQueryBuilder().update().set().where().execute()
      expect(mockQueryBuilder.execute).toHaveBeenCalled();
      expect(mockAuditService.logActionAsync).toHaveBeenCalledWith(
        1,
        'CHANGE_OWN_PASSWORD',
        'user',
        1,
        null,
        expect.any(Object),
      );
    });
  });

  describe('softDeleteUser - Xoá mềm (chuyển vào thùng rác)', () => {
    it('ném ForbiddenException nếu tự xoá chính mình, KHÔNG đụng tới DB', async () => {
      await expect(service.softDeleteUser(5, 5)).rejects.toThrow(ForbiddenException);
      expect(mockUsersRepo.findOne).not.toHaveBeenCalled();
    });

    it('ném NotFoundException nếu không tìm thấy user', async () => {
      mockUsersRepo.findOne.mockResolvedValue(null);

      await expect(service.softDeleteUser(2, 1)).rejects.toThrow(NotFoundException);
    });

    it('xoá mềm thành công: set deletedAt/deletedById, thu hồi refresh token, ghi audit log', async () => {
      mockUsersRepo.findOne.mockResolvedValue({ id: 2, name: 'B' });
      mockUsersRepo.update.mockResolvedValue(undefined);

      const result = await service.softDeleteUser(2, 1);

      expect(result.success).toBe(true);
      expect(mockUsersRepo.update).toHaveBeenCalledWith(
        2,
        expect.objectContaining({ deletedAt: expect.any(Date), deletedById: 1 }),
      );
      expect(mockAuditService.logActionAsync).toHaveBeenCalledWith(
        1,
        'SOFT_DELETE_USER',
        'user',
        2,
        null,
        expect.any(Object),
      );
    });

    it('MỚI (isRootAdmin): ném ForbiddenException nếu target là Root Admin - KHÔNG AI xoá được, kể cả Root Admin khác', async () => {
      mockUsersRepo.findOne.mockResolvedValue({ id: 2, name: 'Root B', isRootAdmin: true });

      await expect(service.softDeleteUser(2, 1)).rejects.toThrow(ForbiddenException);
      expect(mockUsersRepo.update).not.toHaveBeenCalled();
    });
    it('[US-1] User đã tạo N dữ liệu bị XOÁ MỀM -> dữ liệu GIỮ NGUYÊN (không chuyển chủ, không xoá), chỉ khoá tài khoản + phiên', async () => {
      mockUsersRepo.findOne.mockResolvedValue({ id: 2, name: 'B' });
      mockUsersRepo.update.mockResolvedValue(undefined);
      mockTransactionManager.query.mockClear();
      await service.softDeleteUser(2, 1);
      // Không mở transaction, không câu SQL nào đụng bảng khác (khách hàng, nạp tiền, công việc... vẫn ghi tên người tạo cũ).
      expect(mockDataSource.transaction).not.toHaveBeenCalled();
      expect(mockTransactionManager.query).not.toHaveBeenCalled();
      // Chỉ cập nhật đúng dòng user: đánh dấu xoá + ai xoá.
      expect(mockUsersRepo.update).toHaveBeenCalledTimes(1); // chỉ đánh dấu deletedAt / deletedById (phiên thu hồi ở kho refresh token riêng)
      expect(mockUsersRepo.update.mock.calls.every((c: any[]) => c[0] === 2)).toBe(true);
      // Khôi phục được (chưa mất gì): restoreUser chỉ xoá dấu xoá.
      mockUsersRepo.findOne.mockResolvedValue({ id: 2, name: 'B', deletedAt: new Date() });
      await service.restoreUser(2, 1);
      expect(mockUsersRepo.update).toHaveBeenLastCalledWith(2, expect.objectContaining({ deletedAt: null, deletedById: null }));
    });
  });

  describe('listTrash - Danh sách tài khoản đã xoá mềm', () => {
    it('build đúng query: withDeleted + where deletedAt IS NOT NULL + order theo deletedAt DESC', async () => {
      mockQueryBuilder.getMany.mockResolvedValue([{ id: 2, deletedAt: new Date() }]);

      const result = await service.listTrash();

      expect(mockQueryBuilder.withDeleted).toHaveBeenCalled();
      expect(mockQueryBuilder.where).toHaveBeenCalledWith('user.deletedAt IS NOT NULL');
      expect(mockQueryBuilder.orderBy).toHaveBeenCalledWith('user.deletedAt', 'DESC');
      expect(result).toHaveLength(1);
    });
  });

  describe('restoreUser - Khôi phục tài khoản khỏi thùng rác', () => {
    it('ném NotFoundException nếu không tìm thấy hoặc chưa từng bị xoá mềm (deletedAt null)', async () => {
      mockUsersRepo.findOne.mockResolvedValue({ id: 2, deletedAt: null });

      await expect(service.restoreUser(2, 1)).rejects.toThrow(NotFoundException);
      expect(mockUsersRepo.update).not.toHaveBeenCalled();
    });

    it('khôi phục thành công: clear deletedAt/deletedById, ghi audit log', async () => {
      mockUsersRepo.findOne.mockResolvedValue({ id: 2, deletedAt: new Date() });
      mockUsersRepo.update.mockResolvedValue(undefined);

      const result = await service.restoreUser(2, 1);

      expect(result.success).toBe(true);
      expect(mockUsersRepo.update).toHaveBeenCalledWith(2, { deletedAt: null, deletedById: null });
      expect(mockAuditService.logActionAsync).toHaveBeenCalledWith(
        1,
        'RESTORE_USER',
        'user',
        2,
        null,
        expect.any(Object),
      );
    });

    it('khôi phục tài khoản bị TỪ CHỐI -> về PENDING, xoá lý do cũ', async () => {
      mockUsersRepo.findOne.mockResolvedValue({
        id: 2,
        deletedAt: new Date(),
        approvalStatus: ApprovalStatus.REJECTED,
        rejectionReason: 'Sai thông tin',
      });
      mockUsersRepo.update.mockResolvedValue(undefined);

      await service.restoreUser(2, 1);

      expect(mockUsersRepo.update).toHaveBeenCalledWith(2, {
        deletedAt: null,
        deletedById: null,
        approvalStatus: ApprovalStatus.PENDING,
        rejectionReason: null,
      });
    });

    // ===== [CROSS-DELETE] xem "AZ-Workbase Skills/CROSS_DELETE_CASES.md" mục ZK-2 =====
    it('[ZK-2] mã máy chấm công đã cấp cho NV khác lúc tài khoản nằm Thùng rác -> khôi phục thì NHẢ mã (tránh 2 người cùng mã)', async () => {
      mockUsersRepo.findOne
        .mockResolvedValueOnce({ id: 2, name: 'Cũ', deletedAt: new Date(), zkDeviceUserId: '15' }) // tài khoản khôi phục
        .mockResolvedValueOnce({ id: 9, name: 'Mới' }); // người đang giữ mã 15
      mockUsersRepo.update.mockResolvedValue(undefined);

      const res = await service.restoreUser(2, 1);

      expect(mockUsersRepo.findOne).toHaveBeenNthCalledWith(2, expect.objectContaining({ where: { zkDeviceUserId: '15', id: expect.anything() } }));
      expect(mockUsersRepo.update).toHaveBeenCalledWith(2, { deletedAt: null, deletedById: null, zkDeviceUserId: null });
      expect(res.message).toContain('"Mới"');
    });

    it('[ZK-2] mã máy chưa ai dùng -> khôi phục giữ nguyên mã', async () => {
      mockUsersRepo.findOne.mockResolvedValueOnce({ id: 2, name: 'Cũ', deletedAt: new Date(), zkDeviceUserId: '15' }).mockResolvedValueOnce(null);
      mockUsersRepo.update.mockResolvedValue(undefined);

      await service.restoreUser(2, 1);

      expect(mockUsersRepo.update).toHaveBeenCalledWith(2, { deletedAt: null, deletedById: null });
    });
  });

  describe('hardDeleteUser - Xoá vĩnh viễn (auto fallback gán data cho người xoá)', () => {
    it('ném ForbiddenException nếu tự xoá chính mình, KHÔNG đụng tới DB', async () => {
      await expect(service.hardDeleteUser(5, 5)).rejects.toThrow(ForbiddenException);
      expect(mockUsersRepo.findOne).not.toHaveBeenCalled();
    });

    it('ném NotFoundException nếu không tìm thấy user', async () => {
      mockUsersRepo.findOne.mockResolvedValue(null);

      await expect(service.hardDeleteUser(2, 1)).rejects.toThrow(NotFoundException);
    });

    it('ném BadRequestException nếu user CHƯA xoá mềm (deletedAt null) - bắt buộc xoá mềm trước', async () => {
      mockUsersRepo.findOne.mockResolvedValue({ id: 2, deletedAt: null });

      await expect(service.hardDeleteUser(2, 1)).rejects.toThrow(BadRequestException);
      expect(mockDataSource.transaction).not.toHaveBeenCalled();
    });

    it('xoá cứng thành công: chạy trong transaction, fallback assign cho callerId, xoá dòng user, ghi audit log', async () => {
      mockUsersRepo.findOne.mockResolvedValue({ id: 2, name: 'B', deletedAt: new Date() });

      const result = await service.hardDeleteUser(2, 1);

      expect(result.success).toBe(true);
      expect(mockDataSource.transaction).toHaveBeenCalledTimes(1);
      // Auto fallback: dữ liệu "assign" hiện hành gán lại cho callerId (1), không phải targetId (2).
      expect(mockTransactionManager.query).toHaveBeenCalledWith(
        expect.stringContaining('UPDATE customers SET sales_user_id'),
        [1, 2],
      );
      // Lịch sử giao-nhận data (customer_assignments) bị xoá hẳn.
      expect(mockTransactionManager.query).toHaveBeenCalledWith(
        expect.stringContaining('DELETE FROM customer_assignments'),
        [2, 2, 2, 2],
      );
      // Dòng user bị xoá hẳn ở bước cuối.
      expect(mockTransactionManager.query).toHaveBeenCalledWith(
        expect.stringContaining('DELETE FROM users WHERE id = ?'),
        [2],
      );
      expect(mockAuditService.logActionAsync).toHaveBeenCalledWith(
        1,
        'HARD_DELETE_USER',
        'user',
        2,
        expect.any(Object),
        null,
      );
    });

    it('9D: xoá cứng ghi department_managers bằng SQL thô -> bump tay `departments` SAU transaction; thất bại thì KHÔNG bump', async () => {
      mockUsersRepo.findOne.mockResolvedValue({ id: 2, name: 'B', deletedAt: new Date() });
      mockPermissionsVersionService.bumpRef.mockClear();
      mockDataSource.transaction.mockImplementationOnce(async (cb: any) => {
        await cb(mockTransactionManager);
        expect(mockPermissionsVersionService.bumpRef).not.toHaveBeenCalled(); // chưa commit thì chưa bump
      });
      await service.hardDeleteUser(2, 1);
      expect(mockPermissionsVersionService.bumpRef).toHaveBeenCalledTimes(1);
      expect(mockPermissionsVersionService.bumpRef).toHaveBeenCalledWith(['departments']);

      mockPermissionsVersionService.bumpRef.mockClear();
      mockDataSource.transaction.mockRejectedValueOnce(new Error('FK'));
      await expect(service.hardDeleteUser(2, 1)).rejects.toThrow('FK');
      expect(mockPermissionsVersionService.bumpRef).not.toHaveBeenCalled();
    });

    it('MỚI (isRootAdmin): ném ForbiddenException nếu target là Root Admin - phòng thủ 2 lớp dù về lý thuyết không lọt được vào thùng rác', async () => {
      mockUsersRepo.findOne.mockResolvedValue({ id: 2, name: 'Root B', deletedAt: new Date(), isRootAdmin: true });

      await expect(service.hardDeleteUser(2, 1)).rejects.toThrow(ForbiddenException);
      expect(mockDataSource.transaction).not.toHaveBeenCalled();
    });
    // ===== 14/12: User tạo N dữ liệu rồi bị xoá cứng =====
    it('[US-2] User từng XOÁ MỀM người khác / khách hàng -> set NULL "ai đã xoá" trước khi xoá (trước đây lỗi FK 500)', async () => {
      mockUsersRepo.findOne.mockResolvedValue({ id: 2, name: 'B', deletedAt: new Date() });
      await service.hardDeleteUser(2, 1);
      const calls = mockTransactionManager.query.mock.calls.map((c: any[]) => c[0] as string);
      const iNullUsers = calls.findIndex((q) => q.includes('UPDATE users SET deleted_by_id = NULL WHERE deleted_by_id = ?'));
      const iNullCustomers = calls.findIndex((q) => q.includes('UPDATE customers SET deleted_by_id = NULL WHERE deleted_by_id = ?'));
      const iDelete = calls.findIndex((q) => q.includes('DELETE FROM users WHERE id = ?'));
      expect(iNullUsers).toBeGreaterThan(-1);
      expect(iNullCustomers).toBeGreaterThan(-1);
      expect(iNullUsers).toBeLessThan(iDelete);
    });

    it('[US-3] lưới an toàn quét FK còn chặn xoá (bảng mới / schema lệch) TRƯỚC lệnh DELETE, cùng transaction', async () => {
      mockUsersRepo.findOne.mockResolvedValue({ id: 2, name: 'B', deletedAt: new Date() });
      mockTransactionManager.query.mockImplementation(async (sql: string) => {
        if (sql.includes('information_schema')) return [{ t: 'new_reports', c: 'created_by_id', n: 'NO' }];
        if (sql.startsWith('SELECT COUNT')) return [{ n: 4 }];
        return [];
      });
      try {
        await service.hardDeleteUser(2, 1);
        const calls = mockTransactionManager.query.mock.calls.map((c: any[]) => [c[0], c[1]]);
        const iSweep = calls.findIndex(([q]: any) => q === 'UPDATE `new_reports` SET `created_by_id` = ? WHERE `created_by_id` = ?');
        const iDelete = calls.findIndex(([q]: any) => String(q).includes('DELETE FROM users WHERE id = ?'));
        expect(iSweep).toBeGreaterThan(-1);
        expect(calls[iSweep][1]).toEqual([1, 2]); // NOT NULL -> gán cho người xoá
        expect(iSweep).toBeLessThan(iDelete);
      } finally {
        mockTransactionManager.query.mockReset();
        mockTransactionManager.query.mockResolvedValue([]);
      }
    });

    it('[ZK-3] xoá cứng: log chấm công của người bị xoá được đánh dấu owner_deleted_at (khớp lại không gán sang NV mới cùng mã máy)', async () => {
      mockUsersRepo.findOne.mockResolvedValue({ id: 2, name: 'B', deletedAt: new Date() });
      await service.hardDeleteUser(2, 1);
      const calls = mockTransactionManager.query.mock.calls.map((c: any[]) => String(c[0]));
      const iMark = calls.findIndex((q) => q.includes('UPDATE attendance_logs SET matched_user_id = NULL, owner_deleted_at = NOW() WHERE matched_user_id = ?'));
      expect(iMark).toBeGreaterThan(-1);
      expect(iMark).toBeLessThan(calls.findIndex((q) => q.includes('DELETE FROM users WHERE id = ?')));
    });

    it('[ZK-3] chưa chạy migration (thiếu cột owner_deleted_at) -> lùi về như cũ, xoá cứng VẪN thành công', async () => {
      mockUsersRepo.findOne.mockResolvedValue({ id: 2, name: 'B', deletedAt: new Date() });
      mockTransactionManager.query.mockImplementation(async (sql: string) => {
        if (sql.includes('owner_deleted_at')) throw Object.assign(new Error('Unknown column'), { code: 'ER_BAD_FIELD_ERROR', errno: 1054 });
        return [];
      });
      try {
        await expect(service.hardDeleteUser(2, 1)).resolves.toBeDefined();
        const calls = mockTransactionManager.query.mock.calls.map((c: any[]) => String(c[0]));
        expect(calls).toContain('ROLLBACK TO SAVEPOINT attendance_owner');
        expect(calls).toContain('UPDATE attendance_logs SET matched_user_id = NULL WHERE matched_user_id = ?');
        expect(calls.some((q) => q.includes('DELETE FROM users WHERE id = ?'))).toBe(true);
      } finally {
        mockTransactionManager.query.mockReset();
        mockTransactionManager.query.mockResolvedValue([]);
      }
    });

    it('[US-3] vẫn còn bảng giữ tham chiếu -> 409 rõ ràng (tài khoản vẫn trong thùng rác), không phải 500', async () => {
      mockUsersRepo.findOne.mockResolvedValue({ id: 2, name: 'B', deletedAt: new Date() });
      mockDataSource.transaction.mockRejectedValueOnce(
        Object.assign(new Error('fk'), {
          code: 'ER_ROW_IS_REFERENCED_2',
          sqlMessage: 'Cannot delete or update a parent row: a foreign key constraint fails (`db`.`some_table`, CONSTRAINT `FK_1`)',
        }),
      );
      await expect(service.hardDeleteUser(2, 1)).rejects.toThrow(ConflictException);
      expect(mockAuditService.logActionAsync).not.toHaveBeenCalledWith(1, 'HARD_DELETE_USER', 'user', 2, expect.anything(), null);
    });
  });

  // Test thật cho logic avatar (Backblaze B2) - trước đây spec chỉ mock
  // UploadsService để hết lỗi DI (50 test cũ không liên quan gì tới avatar
  // đều fail), CHƯA có it() nào verify hành vi thật của
  // signAvatarUrl/signAvatarUrls/updateOwnAvatar. Bổ sung ở đây.
  describe('signAvatarUrl - Ký lại avatarUrl (object key -> Presigned GET URL)', () => {
    it('trả về nguyên user (kể cả null) nếu không có avatarUrl, KHÔNG gọi UploadsService', async () => {
      const result1 = await service.signAvatarUrl(null);
      expect(result1).toBeNull();

      const userNoAvatar = { id: 1, name: 'A', avatarUrl: null } as any;
      const result2 = await service.signAvatarUrl(userNoAvatar);
      expect(result2).toBe(userNoAvatar); // không tạo object mới khi không cần ký

      const userUndefinedAvatar = { id: 2, name: 'B' } as any;
      const result3 = await service.signAvatarUrl(userUndefinedAvatar);
      expect(result3).toBe(userUndefinedAvatar);

      expect(mockUploadsService.signAvatarGetUrl).not.toHaveBeenCalled();
    });

    it('có avatarUrl (object key) -> gọi signAvatarGetUrl đúng key, trả về user với avatarUrl ĐÃ ĐƯỢC KÝ, không sửa object gốc', async () => {
      const originalUser = { id: 3, name: 'C', avatarUrl: 'avatars/3/abc.webp' } as any;
      mockUploadsService.signAvatarGetUrl.mockResolvedValue('https://signed.example/avatars/3/abc.webp?sig=xyz');

      const result = await service.signAvatarUrl(originalUser);

      expect(mockUploadsService.signAvatarGetUrl).toHaveBeenCalledWith('avatars/3/abc.webp');
      expect(result).toEqual({
        id: 3,
        name: 'C',
        avatarUrl: 'https://signed.example/avatars/3/abc.webp?sig=xyz',
        avatarKey: 'avatars/3/abc.webp',
      });
      // Object gốc KHÔNG bị mutate (service trả về {...user, avatarUrl} mới).
      expect(originalUser.avatarUrl).toBe('avatars/3/abc.webp');
    });
  });

  describe('signAvatarUrls - Ký lại avatarUrl cho MẢNG user (dùng ở list/pending-approvals)', () => {
    it('ký đúng từng user có avatarUrl, bỏ qua user không có, giữ đúng thứ tự mảng ban đầu', async () => {
      const users = [
        { id: 1, avatarUrl: 'avatars/1/a.webp' },
        { id: 2, avatarUrl: null },
        { id: 3, avatarUrl: 'avatars/3/c.webp' },
      ] as any[];

      mockUploadsService.signAvatarGetUrl.mockImplementation((key: string) =>
        Promise.resolve(`https://signed.example/${key}`),
      );

      const result = await service.signAvatarUrls(users);

      expect(mockUploadsService.signAvatarGetUrl).toHaveBeenCalledTimes(2);
      expect(result).toEqual([
        { id: 1, avatarUrl: 'https://signed.example/avatars/1/a.webp', avatarKey: 'avatars/1/a.webp' },
        { id: 2, avatarUrl: null },
        { id: 3, avatarUrl: 'https://signed.example/avatars/3/c.webp', avatarKey: 'avatars/3/c.webp' },
      ]);
    });

    it('mảng rỗng -> trả mảng rỗng, không gọi UploadsService', async () => {
      const result = await service.signAvatarUrls([]);
      expect(result).toEqual([]);
      expect(mockUploadsService.signAvatarGetUrl).not.toHaveBeenCalled();
    });
  });

  describe('updateOwnAvatar - Xác nhận avatar mới sau khi FE đã PUT thẳng lên B2', () => {
    it('ném NotFoundException nếu không tìm thấy user, KHÔNG gọi assertUploadedSizeWithinLimit trước khi biết user tồn tại hay không thì vẫn phải validate size trước - verify đúng thứ tự gọi thật', async () => {
      // Đúng code thật: validate size (getLimits + assertUploadedSizeWithinLimit)
      // chạy TRƯỚC khi tìm user trong DB - test theo đúng thứ tự này, không
      // giả định ngược lại.
      mockUsersRepo.findOne.mockResolvedValueOnce(null);

      await expect(service.updateOwnAvatar(999, 'avatars/999/new.webp')).rejects.toThrow(NotFoundException);

      expect(mockUploadsService.getLimits).toHaveBeenCalled();
      expect(mockUploadsService.assertUploadedSizeWithinLimit).toHaveBeenCalledWith(
        'az-imgs-avatars-workbase',
        'avatars/999/new.webp',
        1024,
      );
      expect(mockUsersRepo.update).not.toHaveBeenCalled();
      expect(mockUploadsService.deleteAvatar).not.toHaveBeenCalled();
    });

    it('ảnh vượt quá dung lượng cho phép -> propagate đúng BadRequestException từ UploadsService, KHÔNG đụng gì tới DB user (không update, không tìm user)', async () => {
      mockUploadsService.assertUploadedSizeWithinLimit.mockRejectedValueOnce(
        new BadRequestException('Ảnh vượt quá dung lượng cho phép (1024KB)'),
      );

      await expect(service.updateOwnAvatar(5, 'avatars/5/too-big.webp')).rejects.toThrow(BadRequestException);

      // Vượt size là chặn SỚM - service không cần tìm user trong DB nữa.
      expect(mockUsersRepo.findOne).not.toHaveBeenCalled();
      expect(mockUsersRepo.update).not.toHaveBeenCalled();
      expect(mockUploadsService.deleteAvatar).not.toHaveBeenCalled();
    });

    it('cập nhật thành công + CÓ avatar cũ -> lưu key mới vào DB, xoá avatar cũ trên B2, trả user với avatarUrl đã ký', async () => {
      const oldUser = { id: 7, name: 'D', avatarUrl: 'avatars/7/old.webp' };
      const updatedUser = { id: 7, name: 'D', avatarUrl: 'avatars/7/new.webp' };
      mockUsersRepo.findOne.mockResolvedValueOnce(oldUser).mockResolvedValueOnce(updatedUser);
      mockUploadsService.signAvatarGetUrl.mockResolvedValue('https://signed.example/avatars/7/new.webp');

      const result = await service.updateOwnAvatar(7, 'avatars/7/new.webp');

      expect(mockUsersRepo.update).toHaveBeenCalledWith(7, { avatarUrl: 'avatars/7/new.webp' });
      expect(mockUploadsService.deleteAvatar).toHaveBeenCalledWith('avatars/7/old.webp');
      expect(result).toEqual({
        id: 7,
        name: 'D',
        avatarUrl: 'https://signed.example/avatars/7/new.webp',
        avatarKey: 'avatars/7/new.webp',
      });
    });

    it('BUG FIX: oldKey === newKey (upload lại avatar khi chưa đổi tên/phòng/role -> key deterministic trùng nhau) -> KHÔNG gọi deleteAvatar (tránh tự xoá nhầm ảnh vừa upload)', async () => {
      const sameKey = 'avatars/10/NguyenVanA_PhongKinhDoanh_Employee.webp';
      const oldUser = { id: 10, name: 'F', avatarUrl: sameKey };
      const updatedUser = { id: 10, name: 'F', avatarUrl: sameKey };
      mockUsersRepo.findOne.mockResolvedValueOnce(oldUser).mockResolvedValueOnce(updatedUser);
      mockUploadsService.signAvatarGetUrl.mockResolvedValue(`https://signed.example/${sameKey}`);

      await service.updateOwnAvatar(10, sameKey);

      expect(mockUsersRepo.update).toHaveBeenCalledWith(10, { avatarUrl: sameKey });
      expect(mockUploadsService.deleteAvatar).not.toHaveBeenCalled();
    });

    it('cập nhật thành công + CHƯA có avatar cũ (user mới, avatarUrl null) -> KHÔNG gọi deleteAvatar', async () => {
      const oldUser = { id: 8, name: 'E', avatarUrl: null };
      const updatedUser = { id: 8, name: 'E', avatarUrl: 'avatars/8/first.webp' };
      mockUsersRepo.findOne.mockResolvedValueOnce(oldUser).mockResolvedValueOnce(updatedUser);
      mockUploadsService.signAvatarGetUrl.mockResolvedValue('https://signed.example/avatars/8/first.webp');

      await service.updateOwnAvatar(8, 'avatars/8/first.webp');

      expect(mockUsersRepo.update).toHaveBeenCalledWith(8, { avatarUrl: 'avatars/8/first.webp' });
      expect(mockUploadsService.deleteAvatar).not.toHaveBeenCalled();
    });

    it('đọc đúng giới hạn ĐỘNG từ getLimits() (không hardcode) khi gọi assertUploadedSizeWithinLimit', async () => {
      mockUploadsService.getLimits.mockResolvedValueOnce({
        avatarMaxSizeKb: 2048, // Admin vừa đổi giới hạn qua /phan-quyen, khác mặc định 1024
        leaveAttachmentMaxSizeKb: 1536,
        leaveAttachmentMaxCount: 5,
      });
      mockUsersRepo.findOne.mockResolvedValueOnce({ id: 9, avatarUrl: null }).mockResolvedValueOnce({
        id: 9,
        avatarUrl: 'avatars/9/x.webp',
      });

      await service.updateOwnAvatar(9, 'avatars/9/x.webp');

      expect(mockUploadsService.assertUploadedSizeWithinLimit).toHaveBeenCalledWith(
        'az-imgs-avatars-workbase',
        'avatars/9/x.webp',
        2048, // PHẢI dùng giá trị động vừa mock, không phải 1024 mặc định
      );
    });
  });

  describe('unlockLogin - Mở khoá đăng nhập sớm', () => {
    const target = { id: 20, name: 'NV A', departmentId: 3 };

    beforeEach(() => {
      mockUsersRepo.query.mockReset();
      mockUsersRepo.query.mockResolvedValue([]);
    });

    it('404 nếu không có nhân viên', async () => {
      mockUsersRepo.findOne.mockResolvedValue(null);
      await expect(service.unlockLogin(999, 1, Role.ADMIN, 'all')).rejects.toThrow(NotFoundException);
    });

    it('403 nếu ngoài phạm vi quản lý (scope=own)', async () => {
      mockUsersRepo.findOne.mockResolvedValue(target);
      await expect(service.unlockLogin(20, 5, Role.EMPLOYEE, 'own')).rejects.toThrow(ForbiddenException);
      expect(mockUsersRepo.query).not.toHaveBeenCalled();
    });

    it('Admin: xoá bộ đếm + khoá, giữ updated_at, ghi audit UNLOCK_LOGIN', async () => {
      mockUsersRepo.findOne.mockResolvedValue(target);

      await expect(service.unlockLogin(20, 1, Role.ADMIN, 'all')).resolves.toMatchObject({ success: true });

      const [sql, params] = mockUsersRepo.query.mock.calls[0];
      expect(sql).toContain('failed_login_attempts = 0');
      expect(sql).toContain('locked_until = NULL');
      expect(sql).toContain('updated_at = updated_at');
      expect(params).toEqual([20]);
      expect(mockAuditService.logActionAsync).toHaveBeenCalledWith(
        1,
        'UNLOCK_LOGIN',
        'user',
        20,
        null,
        expect.objectContaining({ targetUser: { id: 20, name: 'NV A' } }),
      );
    });
  });

  describe('last_login_ip (PLAN P3.2/P3.3)', () => {
    beforeEach(() => {
      mockUsersRepo.query.mockReset();
      mockUsersRepo.query.mockResolvedValue([]);
      mockUsersRepo.update = jest.fn().mockResolvedValue(undefined);
    });

    it('updateLastLogin(id, ip): ghi last_login_ip, giữ updated_at', async () => {
      await service.updateLastLogin(5, '1.2.3.4');
      const [sql, params] = mockUsersRepo.query.mock.calls[0];
      expect(sql).toContain('last_login_ip = ?');
      expect(sql).toContain('updated_at = updated_at');
      expect(params).toEqual(['1.2.3.4', 5]);
    });

    it('updateLastLogin(id) không có IP: không chạy câu UPDATE last_login_ip', async () => {
      await service.updateLastLogin(5);
      expect(mockUsersRepo.query).not.toHaveBeenCalled();
    });

    it('updateLastLogin: lỗi ghi IP (chưa migrate) KHÔNG làm hỏng đăng nhập', async () => {
      mockUsersRepo.query.mockRejectedValue(new Error("Unknown column 'last_login_ip'"));
      await expect(service.updateLastLogin(5, '1.2.3.4')).resolves.toBeUndefined();
    });

    it('getLastLoginIpMap: chỉ trả user có IP; danh sách rỗng không query; lỗi -> Map rỗng', async () => {
      expect((await service.getLastLoginIpMap([])).size).toBe(0);
      expect(mockUsersRepo.query).not.toHaveBeenCalled();

      mockUsersRepo.query.mockResolvedValueOnce([{ id: 3, ip: '9.9.9.9' }]);
      const map = await service.getLastLoginIpMap([3, 4]);
      expect(map.get(3)).toBe('9.9.9.9');
      expect(map.has(4)).toBe(false);

      mockUsersRepo.query.mockRejectedValueOnce(new Error('x'));
      expect((await service.getLastLoginIpMap([3])).size).toBe(0);
    });

    it('unlockLogin trả thêm lastLoginIp (null nếu chưa có)', async () => {
      mockUsersRepo.findOne.mockResolvedValue({ id: 20, name: 'NV A', departmentId: 3 });
      mockUsersRepo.query.mockResolvedValueOnce(undefined).mockResolvedValueOnce([{ id: 20, ip: '7.7.7.7' }]);
      await expect(service.unlockLogin(20, 1, Role.ADMIN, 'all')).resolves.toMatchObject({ success: true, lastLoginIp: '7.7.7.7' });

      mockUsersRepo.query.mockReset();
      mockUsersRepo.query.mockResolvedValue([]);
      await expect(service.unlockLogin(20, 1, Role.ADMIN, 'all')).resolves.toMatchObject({ lastLoginIp: null });
    });
  });

  describe('getLoginLockSecondsMap - Số giây còn khoá cho danh sách', () => {
    beforeEach(() => mockUsersRepo.query.mockReset());

    it('danh sách rỗng -> không query DB', async () => {
      const map = await service.getLoginLockSecondsMap([]);
      expect(map.size).toBe(0);
      expect(mockUsersRepo.query).not.toHaveBeenCalled();
    });

    it('chỉ trả user đang khoá, ép số về number, không âm', async () => {
      mockUsersRepo.query.mockResolvedValue([{ id: '7', s: '125' }]);
      const map = await service.getLoginLockSecondsMap([7, 8]);
      expect(map.get(7)).toBe(125);
      expect(map.has(8)).toBe(false);
      expect(mockUsersRepo.query.mock.calls[0][1]).toEqual([7, 8]);
    });
  });

  describe('refresh token - nhiều phiên (compare-and-set), không dùng bcrypt', () => {
    const setStored = (value: string | null) => mockQueryBuilder.getOne.mockResolvedValue({ id: 1, hashedRefreshToken: value });
    const lastSet = () => mockQueryBuilder.set.mock.calls[mockQueryBuilder.set.mock.calls.length - 1][0].hashedRefreshToken as string | null;

    beforeEach(() => {
      mockQueryBuilder.set.mockClear();
      mockQueryBuilder.andWhere.mockClear();
      mockQueryBuilder.execute.mockReset();
    });

    it('saveRefreshToken(null) -> đặt NULL (thu hồi), không CAS', async () => {
      mockQueryBuilder.execute.mockResolvedValue({ affected: 1 });
      await service.saveRefreshToken(1, null);
      expect(lastSet()).toBeNull();
      expect(mockQueryBuilder.andWhere).not.toHaveBeenCalled();
    });

    it('saveRefreshToken(token) -> thêm phiên, lưu SHA-256 (không có token thô), CAS theo giá trị cũ', async () => {
      setStored(null);
      mockQueryBuilder.execute.mockResolvedValue({ affected: 1 });
      await service.saveRefreshToken(1, 'token-A');
      const saved = lastSet() as string;
      expect(saved).not.toContain('token-A');
      expect(JSON.parse(saved).s).toHaveLength(1);
      expect(mockQueryBuilder.andWhere).toHaveBeenCalledWith(expect.stringContaining('<=>'), { expected: null });
    });

    it('saveRefreshToken thua đua ghi -> đọc lại và thử lại (không mất phiên của thiết bị khác)', async () => {
      setStored(null);
      mockQueryBuilder.execute.mockResolvedValueOnce({ affected: 0 }).mockResolvedValueOnce({ affected: 1 });
      await service.saveRefreshToken(1, 'token-A');
      expect(mockQueryBuilder.getOne).toHaveBeenCalledTimes(2);
      expect(mockQueryBuilder.execute).toHaveBeenCalledTimes(2);
    });

    it('rotateRefreshToken: token thuộc 1 phiên -> true và ghi token mới', async () => {
      setStored(null);
      mockQueryBuilder.execute.mockResolvedValue({ affected: 1 });
      await service.saveRefreshToken(1, 'token-A');
      const stored = lastSet();
      mockQueryBuilder.execute.mockClear();
      expect(await service.rotateRefreshToken(1, 'token-A', 'token-B', stored)).toBe(true);
      expect(lastSet()).not.toBe(stored);
    });

    it('rotateRefreshToken: token không thuộc phiên nào (tái sử dụng) -> false, KHÔNG ghi gì', async () => {
      setStored(null);
      mockQueryBuilder.execute.mockResolvedValue({ affected: 1 });
      await service.saveRefreshToken(1, 'token-A');
      const stored = lastSet();
      mockQueryBuilder.execute.mockClear();
      expect(await service.rotateRefreshToken(1, 'token-LA', 'token-B', stored)).toBe(false);
      expect(mockQueryBuilder.execute).not.toHaveBeenCalled();
    });
  });

  describe('Quản lý phiên & thiết bị (PLAN P5)', () => {
    const NOW = () => Math.floor(Date.now() / 1000);
    const lastSet = () => mockQueryBuilder.set.mock.calls[mockQueryBuilder.set.mock.calls.length - 1][0].hashedRefreshToken as string | null;
    let store: string | null;

    beforeEach(() => {
      clearSessionIdCache();
      mockUsersRepo.query.mockReset();
      mockUsersRepo.findOne.mockReset();
      mockQueryBuilder.set.mockClear();
      mockQueryBuilder.execute.mockReset();
      mockQueryBuilder.execute.mockResolvedValue({ affected: 1 });
      mockAuditService.logSecurityEventAsync.mockClear();
      store = addRefreshSession(null, 'tA', NOW(), { sid: 'aaaaaaaaaaaa', ip: '1.1.1.1', ua: 'Chrome/1 Windows' });
      store = addRefreshSession(store, 'tB', NOW() + 1, { sid: 'bbbbbbbbbbbb' });
      mockUsersRepo.query.mockResolvedValue([{ raw: store }]);
    });

    describe('isSessionAlive (cache 15s chỉ dùng để CHO PHÉP)', () => {
      it('không có trong cache -> đọc DB, nạp cache; lần sau không đọc DB', async () => {
        expect(await service.isSessionAlive(5, 'aaaaaaaaaaaa')).toBe(true);
        expect(getCachedSessionIds(5)?.has('bbbbbbbbbbbb')).toBe(true);
        mockUsersRepo.query.mockClear();
        expect(await service.isSessionAlive(5, 'bbbbbbbbbbbb')).toBe(true);
        expect(mockUsersRepo.query).not.toHaveBeenCalled();
      });

      it('sid không có trong cache nhưng DB vẫn có (đăng nhập ở instance khác) -> true, KHÔNG 401 oan', async () => {
        await service.isSessionAlive(5, 'aaaaaaaaaaaa'); // nạp cache cũ
        const fresh = addRefreshSession(store, 'tC', NOW() + 2, { sid: 'cccccccccccc' });
        mockUsersRepo.query.mockResolvedValue([{ raw: fresh }]);
        expect(await service.isSessionAlive(5, 'cccccccccccc')).toBe(true);
      });

      it('sid không còn trong DB -> false; user không tồn tại -> false', async () => {
        expect(await service.isSessionAlive(5, 'zzzzzzzzzzzz')).toBe(false);
        mockUsersRepo.query.mockResolvedValue([]);
        clearSessionIdCache();
        expect(await service.isSessionAlive(5, 'aaaaaaaaaaaa')).toBe(false);
      });

      it('ghi store (thu hồi) xoá cache ngay trên instance này', async () => {
        await service.isSessionAlive(5, 'aaaaaaaaaaaa');
        expect(getCachedSessionIds(5)).toBeDefined();
        await service.saveRefreshToken(5, null);
        expect(getCachedSessionIds(5)).toBeUndefined();
      });
    });

    describe('revokeRefreshSessions', () => {
      it('thu hồi 1 phiên: ghi CAS, chỉ còn phiên kia', async () => {
        expect(await service.revokeRefreshSessions(5, { sid: 'aaaaaaaaaaaa' })).toBe(1);
        expect(parseRefreshStore(lastSet(), NOW()).s.map((x) => x.id)).toEqual(['bbbbbbbbbbbb']);
        expect(mockQueryBuilder.andWhere).toHaveBeenCalledWith(expect.stringContaining('<=>'), { expected: store });
      });

      it('phiên không tồn tại -> 0, KHÔNG ghi DB', async () => {
        expect(await service.revokeRefreshSessions(5, { sid: 'zzzzzzzzzzzz' })).toBe(0);
        expect(mockQueryBuilder.execute).not.toHaveBeenCalled();
      });

      it('mọi phiên trừ phiên hiện tại', async () => {
        expect(await service.revokeRefreshSessions(5, { exceptSid: 'bbbbbbbbbbbb' })).toBe(1);
        expect(parseRefreshStore(lastSet(), NOW()).s.map((x) => x.id)).toEqual(['bbbbbbbbbbbb']);
      });

      it('thua đua ghi (CAS affected=0) -> đọc lại rồi thử lại', async () => {
        mockQueryBuilder.execute.mockResolvedValueOnce({ affected: 0 }).mockResolvedValueOnce({ affected: 1 });
        expect(await service.revokeRefreshSessions(5, { sid: 'aaaaaaaaaaaa' })).toBe(1);
        expect(mockUsersRepo.query).toHaveBeenCalledTimes(2);
      });
    });

    describe('getSessionCountMap (đếm ở ứng dụng, chịu được dòng bcrypt cũ)', () => {
      it('đếm phiên còn hạn; bcrypt cũ/NULL/JSON hỏng -> không có trong map', async () => {
        mockUsersRepo.query.mockResolvedValue([
          { id: 1, raw: store },
          { id: 2, raw: '$2b$10$abcdefghijklmnopqrstuuabcdefghijklmnopqrstuvwxyz0123' },
          { id: 3, raw: '{hong' },
        ]);
        const map = await service.getSessionCountMap([1, 2, 3, 4]);
        expect(map.get(1)).toBe(2);
        expect(map.has(2)).toBe(false);
        expect(map.has(3)).toBe(false);
        expect(map.has(4)).toBe(false);
        expect(mockUsersRepo.query.mock.calls[0][0]).not.toContain('JSON_LENGTH');
      });

      it('rỗng -> không query; lỗi DB -> Map rỗng, không ném', async () => {
        expect((await service.getSessionCountMap([])).size).toBe(0);
        expect(mockUsersRepo.query).not.toHaveBeenCalled();
        mockUsersRepo.query.mockRejectedValue(new Error('boom'));
        expect((await service.getSessionCountMap([1])).size).toBe(0);
      });
    });

    describe('Admin xem/thu hồi phiên của người khác', () => {
      const employee = { id: 20, name: 'NV A', departmentId: 3, role: Role.EMPLOYEE };
      const adminTarget = { id: 1, name: 'Admin', departmentId: null, role: Role.ADMIN };

      it('404 nếu không có nhân viên', async () => {
        mockUsersRepo.findOne.mockResolvedValue(null);
        await expect(service.listSessionsOfUser(99, 1, Role.ADMIN, 'all')).rejects.toThrow(NotFoundException);
      });

      it('403 nếu ngoài phạm vi (scope=own) - không đọc phiên', async () => {
        mockUsersRepo.findOne.mockResolvedValue(employee);
        await expect(service.listSessionsOfUser(20, 5, Role.EMPLOYEE, 'own')).rejects.toThrow(ForbiddenException);
        expect(mockUsersRepo.query).not.toHaveBeenCalled();
      });

      it('Admin xem được; trả số giây + nhãn thiết bị, KHÔNG lộ hash', async () => {
        mockUsersRepo.findOne.mockResolvedValue(employee);
        const res = await service.listSessionsOfUser(20, 1, Role.ADMIN, 'all');
        expect(res.user).toEqual({ id: 20, name: 'NV A' });
        expect(res.sessions).toHaveLength(2);
        expect(res.sessions.find((x) => x.id === 'aaaaaaaaaaaa')).toMatchObject({ device: 'Chrome · Windows', ip: '1.1.1.1', isCurrent: false });
        expect(JSON.stringify(res)).not.toMatch(/"h"|hash/i);
      });

      it('Manager (scope all) KHÔNG đăng xuất được tài khoản Admin; xem cũng bị chặn', async () => {
        mockUsersRepo.findOne.mockResolvedValue(adminTarget);
        await expect(service.revokeSessionsOfUser(1, 7, Role.MANAGER, 'all')).rejects.toThrow(ForbiddenException);
        await expect(service.listSessionsOfUser(1, 7, Role.MANAGER, 'all')).rejects.toThrow(ForbiddenException);
        expect(mockQueryBuilder.execute).not.toHaveBeenCalled();
        expect(mockAuditService.logSecurityEventAsync).not.toHaveBeenCalled();
      });

      it('Admin thu hồi 1 phiên -> audit SESSION_REVOKED; phiên không có -> 404 không audit', async () => {
        mockUsersRepo.findOne.mockResolvedValue(employee);
        expect(await service.revokeSessionsOfUser(20, 1, Role.ADMIN, 'all', 'aaaaaaaaaaaa')).toEqual({ success: true, removed: 1 });
        expect(mockAuditService.logSecurityEventAsync).toHaveBeenCalledWith(
          expect.objectContaining({ userId: 1, action: 'SESSION_REVOKED', entityId: 20 }),
        );
        mockAuditService.logSecurityEventAsync.mockClear();
        await expect(service.revokeSessionsOfUser(20, 1, Role.ADMIN, 'all', 'zzzzzzzzzzzz')).rejects.toThrow(NotFoundException);
        expect(mockAuditService.logSecurityEventAsync).not.toHaveBeenCalled();
      });

      it('Admin thu hồi tất cả -> ghi NULL (xoá cả bcrypt cũ) + audit FORCE_LOGOUT', async () => {
        mockUsersRepo.findOne.mockResolvedValue(employee);
        expect(await service.revokeSessionsOfUser(20, 1, Role.ADMIN, 'all')).toEqual({ success: true, removed: 2 });
        expect(lastSet()).toBeNull();
        expect(mockAuditService.logSecurityEventAsync).toHaveBeenCalledWith(
          expect.objectContaining({ action: 'FORCE_LOGOUT', detail: expect.objectContaining({ removed: 2 }) }),
        );
      });
    });

    describe('resetPassword thu hồi mọi phiên của người bị đặt lại', () => {
      it('Admin reset -> hashed_refresh_token = NULL', async () => {
        mockUsersRepo.findOne.mockResolvedValue({ id: 20, name: 'NV A', departmentId: 3, role: Role.EMPLOYEE });
        mockUsersRepo.update.mockResolvedValue(undefined);
        await service.resetPassword(20, { newPassword: 'NewPass@123' } as any, 1, Role.ADMIN, 'all');
        expect(lastSet()).toBeNull();
      });
    });
  });

  // ==========================================================================
  // P6 - Buộc đổi mật khẩu + hạn mật khẩu
  // ==========================================================================
  describe('P6 - buộc đổi mật khẩu / hạn mật khẩu', () => {
    const policySql = () =>
      mockUsersRepo.query.mock.calls.filter((c: any[]) => String(c[0]).includes('must_change_password'));

    beforeEach(() => {
      clearPasswordPolicyCache();
      mockUsersRepo.query.mockReset();
      mockUsersRepo.query.mockResolvedValue([]);
      mockUsersRepo.update.mockReset();
      mockUsersRepo.update.mockResolvedValue(undefined);
    });

    describe('create - tài khoản do người khác tạo', () => {
      const dto = (extra: any = {}) =>
        ({ email: 'new@example.com', name: 'New', password: 'Password@123', role: Role.EMPLOYEE, ...extra }) as any;
      beforeEach(() => {
        mockUsersRepo.findOne.mockResolvedValue(null);
        mockQueryBuilder.getRawOne.mockResolvedValue({ maxNum: null });
        mockUsersRepo.create.mockImplementation((input: any) => input);
        mockUsersRepo.save.mockImplementation((entity: any) => Promise.resolve({ id: 9, ...entity }));
      });

      it('luôn đặt must_change_password = 1; không chọn hạn -> vô hạn (days = null)', async () => {
        await service.create(dto(), 1, Role.ADMIN);
        const calls = policySql();
        expect(calls).toHaveLength(1);
        expect(calls[0][1]).toEqual([1, null, null, 9]);
      });

      it('chọn hạn 90 ngày -> truyền 90 cho password_expires_at', async () => {
        await service.create(dto({ passwordExpiryDays: 90 }), 1, Role.ADMIN);
        expect(policySql()[0][1]).toEqual([1, 90, 90, 9]);
      });

      it('passwordExpiryDays KHÔNG bị đẩy vào entity khi lưu', async () => {
        await service.create(dto({ passwordExpiryDays: 30 }), 1, Role.ADMIN);
        expect(mockUsersRepo.create).toHaveBeenCalledWith(expect.not.objectContaining({ passwordExpiryDays: expect.anything() }));
      });
    });

    describe('resetPassword', () => {
      beforeEach(() => {
        mockUsersRepo.findOne.mockResolvedValue({ id: 20, name: 'NV A', departmentId: 3, role: Role.EMPLOYEE });
      });

      it('reset -> buộc đổi (must=1), mặc định vô hạn', async () => {
        await service.resetPassword(20, { newPassword: 'NewPass@123' } as any, 1, Role.ADMIN, 'all');
        expect(policySql()[0][1]).toEqual([1, null, null, 20]);
      });

      it('reset + chọn hạn 60 ngày', async () => {
        await service.resetPassword(20, { newPassword: 'NewPass@123', passwordExpiryDays: 60 } as any, 1, Role.ADMIN, 'all');
        expect(policySql()[0][1]).toEqual([1, 60, 60, 20]);
      });
    });

    describe('getPasswordPolicyState', () => {
      it('must=1 -> required, không phải expired', async () => {
        mockUsersRepo.query.mockResolvedValue([{ must: 1, expired: 0 }]);
        expect(await service.getPasswordPolicyState(5)).toEqual({ required: true, expired: false });
      });
      it('hết hạn (DB tính NOW()) -> required + expired', async () => {
        mockUsersRepo.query.mockResolvedValue([{ must: 0, expired: 1 }]);
        expect(await service.getPasswordPolicyState(5)).toEqual({ required: true, expired: true });
      });
      it('vô hạn (expired=0, must=0) -> không bắt buộc', async () => {
        mockUsersRepo.query.mockResolvedValue([{ must: '0', expired: '0' }]);
        expect(await service.getPasswordPolicyState(5)).toEqual({ required: false, expired: false });
      });
      it('cache: lần 2 không query lại; đặt lại chính sách thì xoá cache', async () => {
        mockUsersRepo.query.mockResolvedValue([{ must: 0, expired: 0 }]);
        await service.getPasswordPolicyState(5);
        await service.getPasswordPolicyState(5);
        expect(mockUsersRepo.query).toHaveBeenCalledTimes(1);
        await service.setPasswordPolicy(5, { mustChange: true });
        mockUsersRepo.query.mockResolvedValue([{ must: 1, expired: 0 }]);
        expect((await service.getPasswordPolicyState(5)).required).toBe(true);
      });
    });

    describe('changePasswordRequired', () => {
      const body = (extra: any = {}) => ({ currentPassword: 'MatKhauCap@1', newPassword: 'MoiA@1234', confirmNewPassword: 'MoiA@1234', ...extra });
      const requireChange = () => mockUsersRepo.query.mockResolvedValueOnce([{ must: 1, expired: 0 }]);

      it('nhập lại không khớp -> 400, không đụng DB', async () => {
        await expect(service.changePasswordRequired(1, body({ confirmNewPassword: 'Khac@1234' }), 'sid1')).rejects.toThrow(BadRequestException);
        expect(mockUsersRepo.query).not.toHaveBeenCalled();
      });

      it('tài khoản KHÔNG bị buộc đổi -> 400', async () => {
        mockUsersRepo.query.mockResolvedValueOnce([{ must: 0, expired: 0 }]);
        await expect(service.changePasswordRequired(1, body(), 'sid1')).rejects.toThrow(BadRequestException);
        expect(mockUsersRepo.update).not.toHaveBeenCalled();
      });

      it('mật khẩu được cấp sai -> 400', async () => {
        requireChange();
        mockQueryBuilder.getOne.mockResolvedValue({ id: 1, name: 'A', password: await bcrypt.hash('MatKhauCap@1', 10) });
        await expect(service.changePasswordRequired(1, body({ currentPassword: 'SAI' }), 'sid1')).rejects.toThrow(BadRequestException);
        expect(mockUsersRepo.update).not.toHaveBeenCalled();
      });

      it('mật khẩu mới trùng mật khẩu được cấp -> 400', async () => {
        requireChange();
        mockQueryBuilder.getOne.mockResolvedValue({ id: 1, name: 'A', password: await bcrypt.hash('MatKhauCap@1', 10) });
        await expect(
          service.changePasswordRequired(1, body({ newPassword: 'MatKhauCap@1', confirmNewPassword: 'MatKhauCap@1' }), 'sid1'),
        ).rejects.toThrow(BadRequestException);
      });

      it('thành công: tắt cờ, thu hồi CÁC PHIÊN KHÁC (giữ phiên hiện tại), audit PASSWORD_CHANGED', async () => {
        requireChange();
        mockQueryBuilder.getOne.mockResolvedValue({ id: 1, name: 'A', password: await bcrypt.hash('MatKhauCap@1', 10) });
        const revoke = jest.spyOn(service, 'revokeRefreshSessions').mockResolvedValue(2);

        const res = await service.changePasswordRequired(1, body(), 'sid-hien-tai');

        expect(res.success).toBe(true);
        expect(mockUsersRepo.update).toHaveBeenCalledWith(1, { password: expect.any(String) });
        const clear = policySql().find((c: any[]) => String(c[0]).includes('must_change_password = 0'));
        expect(clear).toBeDefined();
        expect(revoke).toHaveBeenCalledWith(1, { exceptSid: 'sid-hien-tai' });
        expect(mockAuditService.logActionAsync).toHaveBeenCalledWith(1, 'PASSWORD_CHANGED', 'user', 1, null, expect.objectContaining({ reason: 'MUST_CHANGE' }));
        revoke.mockRestore();
      });

      it('token cũ không có sid -> thu hồi hết (saveRefreshToken null)', async () => {
        requireChange();
        mockQueryBuilder.getOne.mockResolvedValue({ id: 1, name: 'A', password: await bcrypt.hash('MatKhauCap@1', 10) });
        const revoke = jest.spyOn(service, 'revokeRefreshSessions');
        mockQueryBuilder.execute.mockClear();
        await service.changePasswordRequired(1, body(), null);
        expect(revoke).not.toHaveBeenCalled();
        expect(mockQueryBuilder.execute).toHaveBeenCalled();
        revoke.mockRestore();
      });
    });

    describe('changeOwnPassword (đổi trong hồ sơ) cũng gỡ cờ buộc đổi', () => {
      it('mật khẩu mới trùng mật khẩu được cấp -> bị từ chối, KHÔNG gỡ cờ must_change_password', async () => {
        mockQueryBuilder.getOne.mockResolvedValue({ id: 1, name: 'A', password: await bcrypt.hash('Cu@12345', 10) });
        const before = policySql().length;
        await expect(
          service.changeOwnPassword(1, { currentPassword: 'Cu@12345', newPassword: 'Cu@12345', confirmNewPassword: 'Cu@12345' }),
        ).rejects.toThrow(BadRequestException);
        expect(policySql().length).toBe(before);
        expect(policySql().some((c: any[]) => String(c[0]).includes('must_change_password = 0'))).toBe(false);
      });

      it('thành công -> chạy UPDATE tắt must_change_password', async () => {
        mockQueryBuilder.getOne.mockResolvedValue({ id: 1, name: 'A', password: await bcrypt.hash('Cu@12345', 10) });
        await service.changeOwnPassword(1, { currentPassword: 'Cu@12345', newPassword: 'Moi@12345', confirmNewPassword: 'Moi@12345' });
        expect(policySql().some((c: any[]) => String(c[0]).includes('must_change_password = 0'))).toBe(true);
      });
    });
  });

  describe('USERS-IP-03: IP thử đăng nhập lưu trên users', () => {
    beforeEach(() => mockUsersRepo.query.mockReset());

    it('recordLoginAttemptIp: có userId -> UPDATE theo id; chỉ có email -> theo email; không IP -> không làm gì', async () => {
      mockUsersRepo.query.mockResolvedValue({ affectedRows: 1 });
      await service.recordLoginAttemptIp({ userId: 7, email: 'a@x.com', ip: '1.2.3.4', outcome: 'wrong_password' });
      expect(mockUsersRepo.query.mock.calls[0][0]).toContain('WHERE id = ?');
      expect(mockUsersRepo.query.mock.calls[0][1]).toEqual(['1.2.3.4', 'wrong_password', 7]);

      await service.recordLoginAttemptIp({ email: ' David@Outlook.com ', ip: '5.6.7.8', outcome: 'denied' });
      expect(mockUsersRepo.query.mock.calls[1][0]).toContain('WHERE email = ?');
      expect(mockUsersRepo.query.mock.calls[1][1]).toEqual(['5.6.7.8', 'denied', 'David@Outlook.com']);

      await service.recordLoginAttemptIp({ userId: 7, ip: null, outcome: 'success' });
      expect(mockUsersRepo.query).toHaveBeenCalledTimes(2);
    });

    it('recordLoginAttemptIp: chưa chạy migration (cột chưa có) -> nuốt lỗi', async () => {
      mockUsersRepo.query.mockRejectedValue(new Error("Unknown column 'last_attempt_ip'"));
      await expect(service.recordLoginAttemptIp({ userId: 7, ip: '1.2.3.4', outcome: 'success' })).resolves.toBeUndefined();
    });

    it('getLoginIpInfo đọc lần thử từ users, KHÔNG quét ip_access_logs; thiếu cột -> vẫn trả, lastAttempt = null', async () => {
      mockUsersRepo.query.mockImplementation(async (sql: string) => {
        if (sql.includes('last_attempt_ip')) return [{ id: 5, ip: '198.51.100.10', at: new Date('2026-12-01T00:00:00Z'), outcome: 'denied' }];
        return [];
      });
      const ok = await service.getLoginIpInfo([{ id: 5, email: 'd@x.com' }]);
      expect(ok.get(5)!.lastAttempt).toEqual({ ip: '198.51.100.10', at: '2026-12-01T00:00:00.000Z', outcome: 'denied' });
      expect(mockUsersRepo.query.mock.calls.some(([sql]: [string]) => sql.includes('ip_access_logs'))).toBe(false);

      mockUsersRepo.query.mockImplementation(async (sql: string) => {
        if (sql.includes('last_attempt_ip')) throw new Error('Unknown column');
        return [];
      });
      const missing = await service.getLoginIpInfo([{ id: 5 }]);
      expect(missing.get(5)).toEqual({ lastLogin: null, lastAttempt: null, register: null });
    });
  });
  // ==========================================================================
  // [A1] Rà soát lỗi module auth/users (2026-12-22) - mỗi test FAIL trên code cũ, PASS sau khi sửa.
  // ==========================================================================
  describe('[A1] rà soát lỗi auth/users', () => {
    const dupError = (key: string) =>
      Object.assign(new Error(`Duplicate entry 'x' for key '${key}'`), { code: 'ER_DUP_ENTRY', errno: 1062 });

    beforeEach(() => {
      mockUsersRepo.findOne.mockReset();
      mockUsersRepo.save.mockReset();
      mockUsersRepo.create.mockReset();
      mockUsersRepo.create.mockImplementation((input: any) => input);
      mockUsersRepo.query.mockReset();
      mockUsersRepo.query.mockResolvedValue([]);
      mockUsersRepo.find.mockReset();
      mockUsersRepo.find.mockResolvedValue([]);
      mockDepartmentManagerRepo.find.mockReset();
      mockDepartmentManagerRepo.findOne.mockReset();
    });

    describe('[A1-PRIV] không thao tác quản trị lên tài khoản có đặc quyền cao hơn', () => {
      const admin = () => ({ id: 2, name: 'Admin', role: Role.ADMIN, isRootAdmin: false, isActive: true, departmentId: 3 });
      const rootAdmin = () => ({ id: 3, name: 'Root', role: Role.ADMIN, isRootAdmin: true, isActive: true, departmentId: null });

      it('Assistant (users.manage scope=all) đặt lại mật khẩu của Admin -> 403, KHÔNG đổi mật khẩu', async () => {
        mockUsersRepo.findOne.mockResolvedValue(admin());

        await expect(
          service.resetPassword(2, { newPassword: 'NewPass@123' } as any, 7, Role.ASSISTANT, 'all'),
        ).rejects.toThrow(ForbiddenException);
        expect(mockUsersRepo.update).not.toHaveBeenCalled();
      });

      it('Manager (scope=department) đặt lại mật khẩu của Admin thuộc phòng ban mình quản lý -> 403', async () => {
        mockUsersRepo.findOne.mockResolvedValue(admin());
        mockDepartmentManagerRepo.findOne.mockResolvedValue({ departmentId: 3, userId: 8 });

        await expect(
          service.resetPassword(2, { newPassword: 'NewPass@123' } as any, 8, Role.MANAGER, 'department'),
        ).rejects.toThrow(ForbiddenException);
        expect(mockUsersRepo.update).not.toHaveBeenCalled();
      });

      it('Admin THƯỜNG đặt lại mật khẩu của Root Admin -> 403; Root Admin khác thì được', async () => {
        mockUsersRepo.findOne.mockResolvedValue(rootAdmin());

        await expect(
          service.resetPassword(3, { newPassword: 'NewPass@123' } as any, 1, Role.ADMIN, 'all', false),
        ).rejects.toThrow(ForbiddenException);
        expect(mockUsersRepo.update).not.toHaveBeenCalled();

        await expect(
          service.resetPassword(3, { newPassword: 'NewPass@123' } as any, 1, Role.ADMIN, 'all', true),
        ).resolves.toMatchObject({ success: true });
        expect(mockUsersRepo.update).toHaveBeenCalledWith(3, { password: expect.any(String) });
      });

      it('tự đặt lại mật khẩu CHÍNH MÌNH qua endpoint quản trị (bỏ qua mật khẩu hiện tại) -> 403', async () => {
        mockUsersRepo.findOne.mockResolvedValue({ id: 1, name: 'Admin', role: Role.ADMIN, isRootAdmin: false, departmentId: null });

        await expect(
          service.resetPassword(1, { newPassword: 'NewPass@123' } as any, 1, Role.ADMIN, 'all'),
        ).rejects.toThrow(ForbiddenException);
        expect(mockUsersRepo.update).not.toHaveBeenCalled();
      });

      it('Admin đặt lại mật khẩu nhân viên thường -> vẫn thành công (không chặn nhầm)', async () => {
        mockUsersRepo.findOne.mockResolvedValue({ id: 20, name: 'NV', role: Role.EMPLOYEE, isRootAdmin: false, departmentId: 3 });

        await expect(
          service.resetPassword(20, { newPassword: 'NewPass@123' } as any, 1, Role.ADMIN, 'all'),
        ).resolves.toMatchObject({ success: true });
      });

      it('Assistant hạ role Admin xuống employee / tắt hoạt động Admin -> 403, KHÔNG save', async () => {
        mockUsersRepo.findOne.mockResolvedValue(admin());

        await expect(service.update(2, { role: Role.EMPLOYEE } as any, 7, Role.ASSISTANT, 'all')).rejects.toThrow(
          ForbiddenException,
        );
        await expect(service.update(2, { isActive: false } as any, 7, Role.ASSISTANT, 'all')).rejects.toThrow(
          ForbiddenException,
        );
        expect(mockUsersRepo.save).not.toHaveBeenCalled();
      });

      it('Admin THƯỜNG vô hiệu hoá Root Admin -> 403, KHÔNG save', async () => {
        mockUsersRepo.findOne.mockResolvedValue(rootAdmin());

        await expect(service.update(3, { isActive: false } as any, 1, Role.ADMIN, 'all', false)).rejects.toThrow(
          ForbiddenException,
        );
        expect(mockUsersRepo.save).not.toHaveBeenCalled();
      });

      it('Assistant mở khoá đăng nhập của Admin -> 403 (đồng bộ quy tắc thiết bị đăng nhập)', async () => {
        mockUsersRepo.findOne.mockResolvedValue(admin());

        await expect(service.unlockLogin(2, 7, Role.ASSISTANT, 'all')).rejects.toThrow(ForbiddenException);
        expect(mockUsersRepo.query).not.toHaveBeenCalled();
      });
    });

    describe('[A1-SCOPE] update(): chuyển phòng ban theo scope, không theo tên role', () => {
      const staff = () => ({ id: 30, name: 'NV', role: Role.EMPLOYEE, isRootAdmin: false, isActive: true, departmentId: 2 });

      it('role TUỲ CHỈNH scope=department chuyển nhân viên sang phòng ban mình KHÔNG quản lý -> 403', async () => {
        mockUsersRepo.findOne.mockResolvedValue(staff());
        mockDepartmentManagerRepo.findOne.mockResolvedValue({ departmentId: 2, userId: 8 }); // quản lý phòng 2
        mockDepartmentManagerRepo.find.mockResolvedValue([{ departmentId: 2 }]);

        await expect(
          service.update(30, { departmentId: 99 } as any, 8, 'mkt_lead', 'department'),
        ).rejects.toThrow(ForbiddenException);
        expect(mockUsersRepo.save).not.toHaveBeenCalled();
      });

      it('scope=department gửi departmentId=null (đẩy nhân viên ra khỏi phòng ban) -> 403', async () => {
        mockUsersRepo.findOne.mockResolvedValue(staff());
        mockDepartmentManagerRepo.findOne.mockResolvedValue({ departmentId: 2, userId: 8 });
        mockDepartmentManagerRepo.find.mockResolvedValue([{ departmentId: 2 }]);

        await expect(
          service.update(30, { departmentId: null } as any, 8, Role.MANAGER, 'department'),
        ).rejects.toThrow(ForbiddenException);
        expect(mockUsersRepo.save).not.toHaveBeenCalled();
      });

      it('scope=department chuyển sang phòng ban KHÁC mình cũng quản lý -> thành công', async () => {
        mockUsersRepo.findOne.mockResolvedValue(staff());
        mockDepartmentManagerRepo.findOne.mockResolvedValue({ departmentId: 2, userId: 8 });
        mockDepartmentManagerRepo.find.mockResolvedValue([{ departmentId: 2 }, { departmentId: 4 }]);
        mockUsersRepo.save.mockImplementation(async (u: any) => u);

        await service.update(30, { departmentId: 4 } as any, 8, 'mkt_lead', 'department');

        expect(mockUsersRepo.save).toHaveBeenCalledWith(expect.objectContaining({ departmentId: 4 }));
      });
    });

    describe('[A1-RACE] duyệt/từ chối cùng lúc (bấm 2 lần, 2 người cùng xử lý)', () => {
      const pending = () => ({ id: 10, approvalStatus: ApprovalStatus.PENDING, departmentId: null, role: Role.EMPLOYEE });

      it('approveUser: request thua (UPDATE có điều kiện affected=0) -> 409, KHÔNG ghi audit APPROVE_USER', async () => {
        mockUsersRepo.findOne.mockResolvedValue(pending());
        mockUsersRepo.save.mockImplementation(async (u: any) => u);
        mockUsersRepo.update.mockResolvedValue({ affected: 0 });

        await expect(service.approveUser(10, 5, Role.ADMIN, 'all')).rejects.toThrow(ConflictException);
        expect(mockAuditService.logActionAsync).not.toHaveBeenCalled();
      });

      it('rejectUser: request thua -> 409, KHÔNG xoá mềm/ghi audit REJECT_USER', async () => {
        mockUsersRepo.findOne.mockResolvedValue(pending());
        mockUsersRepo.save.mockImplementation(async (u: any) => u);
        mockUsersRepo.update.mockResolvedValue({ affected: 0 });

        await expect(service.rejectUser(10, 5, Role.ADMIN, 'all', 'spam')).rejects.toThrow(ConflictException);
        expect(mockAuditService.logActionAsync).not.toHaveBeenCalled();
      });
    });

    describe('[A1-DUP] trùng UNIQUE do race -> 409 thay vì 500', () => {
      it('create(): 2 người cùng tạo 1 email (đều qua bước check) -> DB ER_DUP_ENTRY -> 409', async () => {
        mockUsersRepo.findOne
          .mockResolvedValueOnce(null) // check email đầu hàm: chưa ai dùng
          .mockResolvedValue({ id: 50, name: 'Người tạo trước', email: 'dup@example.com', deletedAt: null });
        mockUsersRepo.save.mockRejectedValue(dupError('UQ_97672ac88f789774dd47f7c8be'));

        await expect(
          service.create({ email: 'dup@example.com', name: 'D', password: 'Password@123', role: Role.EMPLOYEE } as any, 1, Role.ADMIN),
        ).rejects.toThrow(ConflictException);
      });

      it('create(): mã NV nhập tay bị người khác lấy đúng lúc lưu -> 409', async () => {
        mockUsersRepo.findOne.mockResolvedValue(null); // email + mã: lúc check đều chưa ai dùng
        mockUsersRepo.save.mockRejectedValue(dupError('IDX_employee_code_hash'));

        await expect(
          service.create(
            { email: 'm@example.com', name: 'M', password: 'Password@123', role: Role.EMPLOYEE, employeeCode: 'AZ777' } as any,
            1,
            Role.ADMIN,
          ),
        ).rejects.toThrow(/AZ777" đã tồn tại/);
        expect(mockUsersRepo.save).toHaveBeenCalledTimes(1);
      });

      it('createPendingRegistration: khoá UNIQUE email tên dạng hash (DB đồng bộ entity) -> vẫn 409 "Email đã được đăng ký"', async () => {
        mockUsersRepo.findOne.mockResolvedValue({ id: 51, email: 'a@gmail.com' });
        mockUsersRepo.save.mockRejectedValue(dupError('UQ_97672ac88f789774dd47f7c8be'));

        await expect(
          service.createPendingRegistration({ name: 'A', email: 'a@gmail.com', password: 'hash' }),
        ).rejects.toThrow(new ConflictException('Email đã được đăng ký'));
        expect(mockUsersRepo.save).toHaveBeenCalledTimes(1); // không retry vô ích
      });

      it('createPendingRegistration: trùng MÃ NV (email chưa ai dùng) -> sinh mã mới rồi lưu lại được', async () => {
        mockUsersRepo.findOne.mockResolvedValue(null);
        mockUsersRepo.save
          .mockRejectedValueOnce(dupError('UQ_employee_code_hash'))
          .mockImplementation(async (u: any) => ({ id: 52, ...u }));

        await expect(
          service.createPendingRegistration({ name: 'B', email: 'b@example.com', password: 'hash' }),
        ).resolves.toMatchObject({ id: 52 });
        expect(mockUsersRepo.save).toHaveBeenCalledTimes(2);
      });

      it('updateOwnEmail: email bị người khác lấy giữa bước check và lúc lưu -> 409', async () => {
        const hashed = await bcrypt.hash('MatKhau@1', 4);
        mockQueryBuilder.getOne.mockResolvedValue({ id: 5, email: 'old@example.com', password: hashed });
        mockUsersRepo.findOne
          .mockResolvedValueOnce(null) // check trùng: chưa ai dùng
          .mockResolvedValue({ id: 60, name: 'Người khác', email: 'new@example.com', deletedAt: null });
        mockUsersRepo.save.mockRejectedValue(dupError('UQ_97672ac88f789774dd47f7c8be'));

        await expect(
          service.updateOwnEmail(5, { email: 'new@example.com', currentPassword: 'MatKhau@1' }),
        ).rejects.toThrow(ConflictException);
      });
    });

    describe('[A1-PENDING] GET /users/all (dropdown chọn nhân viên)', () => {
      it('chỉ trả tài khoản ĐÃ DUYỆT - tài khoản tự đăng ký đang chờ duyệt không được hiện', async () => {
        await service.findEmployees(1, Role.EMPLOYEE, undefined, true);

        expect(mockUsersRepo.find).toHaveBeenCalledWith(
          expect.objectContaining({
            where: expect.objectContaining({ isActive: true, approvalStatus: ApprovalStatus.APPROVED }),
          }),
        );
      });
    });

    describe('[A1-LIKE] findAll(): ô tìm kiếm', () => {
      const listQb = () => {
        const qb: any = {};
        for (const m of ['leftJoinAndSelect', 'where', 'andWhere', 'offset', 'limit', 'orderBy']) qb[m] = jest.fn(() => qb);
        qb.getManyAndCount = jest.fn().mockResolvedValue([[], 0]);
        return qb;
      };
      const likeCalls = (qb: any) =>
        qb.andWhere.mock.calls.filter(([sql]: [string]) => String(sql).includes('LIKE'));

      it('escape % và _ (gõ "%" không được khớp MỌI nhân viên), bỏ khoảng trắng 2 đầu', async () => {
        const qb = listQb();
        mockUsersRepo.createQueryBuilder.mockReturnValueOnce(qb);

        await service.findAll(1, Role.ADMIN, 'all', { search: ' 50%_off ' });

        expect(likeCalls(qb)).toEqual([
          ['(user.name LIKE :search OR user.email LIKE :search)', { search: '%50\\%\\_off%' }],
        ]);
      });

      it('chỉ gõ khoảng trắng -> không lọc LIKE', async () => {
        const qb = listQb();
        mockUsersRepo.createQueryBuilder.mockReturnValueOnce(qb);

        await service.findAll(1, Role.ADMIN, 'all', { search: '   ' });

        expect(likeCalls(qb)).toEqual([]);
      });
    });
  });

  describe('[BUG-FIX S8] updateOwnAvatar - chặn IDOR key avatar của người khác', () => {
    it.each([
      'avatars/15/NguyenVanB_Sales.png',
      'avatars/5/../15/NguyenVanB_Sales.png',
      'leave-attachments/5/a.png',
      'avatars/50/x.png',
    ])('key %s -> 400, KHÔNG validate/ghi DB/xoá avatar', async (key) => {
      await expect(service.updateOwnAvatar(5, key)).rejects.toThrow(BadRequestException);
      expect(mockUploadsService.assertUploadedSizeWithinLimit).not.toHaveBeenCalled();
      expect(mockUsersRepo.update).not.toHaveBeenCalled();
      expect(mockUploadsService.deleteAvatar).not.toHaveBeenCalled();
    });
  });
});
