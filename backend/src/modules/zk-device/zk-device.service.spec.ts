import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { ConfigService } from '@nestjs/config';
import { ZkDeviceService } from './zk-device.service';
import { User } from '../../database/entities/user.entity';
import { AttendanceLog } from '../../database/entities/attendance-log.entity';
import { ZkDeviceUserCache } from '../../database/entities/zk-device-user-cache.entity';
import { Department } from '../../database/entities/department.entity';
import { DepartmentManager } from '../../database/entities/department-manager.entity';
import { Role } from '../../common/enums/role.enum';
import { PermissionScope } from '../../database/entities/role-permission.entity';
import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { AuditService } from '../audit/audit.service';

// syncNow(): thay bước ĐỌC LOG từ máy thật bằng mock - chỉ để kiểm tra audit.
jest.mock('../../integrations/zk-device/sequential-attendance-reader.util', () => ({
  readAttendanceLogsSequential: jest.fn().mockResolvedValue([]),
}));

describe('ZkDeviceService', () => {
  let service: ZkDeviceService;

  const mockUserRepo = {
    findOneByOrFail: jest.fn(),
    findOneBy: jest.fn(),
    find: jest.fn().mockResolvedValue([]),
    save: jest.fn((u) => Promise.resolve(u)),
  };
  const mockAuditService = {
    logAction: jest.fn(),
    logActionAsync: jest.fn(),
  };
  const mockAttendanceLogRepo = {
    createQueryBuilder: jest.fn(),
  };
  const mockZkDeviceUserCacheRepo = {};
  // ⚠️ MỚI: getManagedDepartmentIds() giờ lấy DepartmentManagerRepository
  // qua `departmentRepo.manager.getRepository(DepartmentManager)` (bảng
  // nhiều-nhiều `department_managers`, thay cho `departmentRepo.find({where:
  // {managerUserId}})` cũ) - xem zk-device.service.ts.
  const mockDepartmentManagerRepo = {
    find: jest.fn(),
  };
  const mockDepartmentRepo = {
    find: jest.fn(),
    manager: {
      getRepository: jest.fn(() => mockDepartmentManagerRepo),
    },
  };

  const buildQueryBuilderMock = () => {
    const qb: any = {
      leftJoinAndSelect: jest.fn().mockReturnThis(),
      orderBy: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      getMany: jest.fn().mockResolvedValue([]),
      skip: jest.fn().mockReturnThis(),
      take: jest.fn().mockReturnThis(),
      getManyAndCount: jest.fn().mockResolvedValue([[], 0]),
    };
    return qb;
  };

  beforeEach(async () => {
    jest.clearAllMocks();

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ZkDeviceService,
        { provide: getRepositoryToken(User), useValue: mockUserRepo },
        { provide: getRepositoryToken(AttendanceLog), useValue: mockAttendanceLogRepo },
        { provide: getRepositoryToken(ZkDeviceUserCache), useValue: mockZkDeviceUserCacheRepo },
        { provide: getRepositoryToken(Department), useValue: mockDepartmentRepo },
        { provide: ConfigService, useValue: { get: jest.fn() } },
        { provide: AuditService, useValue: mockAuditService },
      ],
    }).compile();

    service = module.get<ZkDeviceService>(ZkDeviceService);
    jest.spyOn(service as any, 'rematchUnmatchedLogs').mockResolvedValue(0);
  });

  describe('getMappedUserIds', () => {
    it('trả ID các nhân viên đã map (zk_device_user_id khác NULL), chỉ select id, không chạm máy chấm công', async () => {
      mockUserRepo.find.mockResolvedValueOnce([{ id: 2 }, { id: 5 }]);
      await expect(service.getMappedUserIds()).resolves.toEqual({ userIds: [2, 5] });
      const arg = mockUserRepo.find.mock.calls[0][0];
      expect(arg.select).toEqual(['id']);
      expect(arg.where.zkDeviceUserId).toBeDefined();
    });
  });

  describe('mapUser', () => {
    // [CROSS-DELETE] ZK-1 - xem "AZ-Workbase Skills/CROSS_DELETE_CASES.md"
    it('[ZK-1] mã máy đang gán cho NV khác (đang hoạt động) -> 409, KHÔNG lưu, KHÔNG khớp lại', async () => {
      mockUserRepo.findOneByOrFail.mockResolvedValue({ id: 2, departmentId: 5 });
      mockUserRepo.find.mockResolvedValueOnce([{ id: 7, name: 'Người giữ' }]);

      await expect(service.mapUser(2, 'd1', 1, Role.ADMIN)).rejects.toThrow(ConflictException);
      expect(mockUserRepo.find).toHaveBeenCalledWith(expect.objectContaining({ where: { zkDeviceUserId: 'd1', id: expect.anything() } }));
      expect(mockUserRepo.save).not.toHaveBeenCalled();
      expect((service as any).rematchUnmatchedLogs).not.toHaveBeenCalled();
    });

    it('[ZK-1] người giữ mã cũ đã xoá mềm (find mặc định bỏ Thùng rác) -> cho map', async () => {
      mockUserRepo.findOneByOrFail.mockResolvedValue({ id: 2, departmentId: 5 });
      mockUserRepo.find.mockResolvedValueOnce([]);
      const res = await service.mapUser(2, 'd1', 1, Role.ADMIN);
      expect(res.zkDeviceUserId).toBe('d1');
    });

    it('custom role + PermissionScope.DEPARTMENT -> quan ly duoc nhan vien cung phong', async () => {
      mockUserRepo.findOneByOrFail.mockResolvedValue({ id: 2, departmentId: 5 });
      mockDepartmentManagerRepo.find.mockResolvedValue([{ departmentId: 5 }]);
      const res = await service.mapUser(2, 'd1', 1, 'custom_role', PermissionScope.DEPARTMENT);
      expect(res.zkDeviceUserId).toBe('d1');
    });

    it('custom role + khong co scope -> bypass check phong ban (giong het ASSISTANT cu)', async () => {
      mockUserRepo.findOneByOrFail.mockResolvedValue({ id: 2, departmentId: 5 });
      const res = await service.mapUser(2, 'd1', 1, 'custom_role', null);
      expect(res.zkDeviceUserId).toBe('d1');
    });

    it('MANAGER + khong co scope -> KHONG con fallback cung theo role, bypass check phong ban giong moi role khac (hoan toan theo scope tu role_permissions)', async () => {
    // ⚠️ Đổi ý nghĩa so với bản cũ ("backward-compat" trước đây giả định
    // Role.MANAGER luôn bị chặn theo phòng ban dù thiếu scope) - code
    // hiện tại hoàn toàn theo `scope`, không còn đọc Role.MANAGER đặc
    // biệt - xem zk-device.service.ts mapUser().
      mockUserRepo.findOneByOrFail.mockResolvedValue({ id: 2, departmentId: 5 });
      const res = await service.mapUser(2, 'd1', 1, Role.MANAGER, null);
      expect(res.zkDeviceUserId).toBe('d1');
      expect(mockDepartmentManagerRepo.find).not.toHaveBeenCalled();
    });

    it('scope=department -> ForbiddenException nếu nhân viên KHÔNG thuộc phòng ban mình quản lý', async () => {
      mockUserRepo.findOneByOrFail.mockResolvedValue({ id: 2, departmentId: 99 });
      mockDepartmentManagerRepo.find.mockResolvedValue([{ departmentId: 5 }]);

      await expect(
        service.mapUser(2, 'd1', 1, Role.MANAGER, PermissionScope.DEPARTMENT),
      ).rejects.toThrow(ForbiddenException);
    });
  });

  describe('getAttendanceLogs', () => {
    it('custom role + PermissionScope.DEPARTMENT -> them query andWhere cho phong ban', async () => {
      const qb = buildQueryBuilderMock();
      mockAttendanceLogRepo.createQueryBuilder.mockReturnValue(qb);
      mockDepartmentManagerRepo.find.mockResolvedValue([{ departmentId: 5 }]);

      await service.getAttendanceLogs({}, 1, 'custom_role', PermissionScope.DEPARTMENT);
      expect(qb.andWhere).toHaveBeenCalledWith('matchedUser.departmentId IN (:...deptIds)', { deptIds: [5] });
    });

    // [AUDIT C-ATT-2] scope 'own' trước đây rơi về "không giới hạn" -> xem được log chấm công của mọi người.
    it('[C-ATT-2] scope OWN -> chỉ log đã khớp CHÍNH người xem, không query phòng ban', async () => {
      const qb = buildQueryBuilderMock();
      mockAttendanceLogRepo.createQueryBuilder.mockReturnValue(qb);

      await service.getAttendanceLogs({}, 42, 'employee', PermissionScope.OWN);

      expect(qb.andWhere).toHaveBeenCalledWith('log.matchedUserId = :ownViewerId', { ownViewerId: 42 });
      expect(mockDepartmentManagerRepo.find).not.toHaveBeenCalled();
    });

    it('[C-ATT-2] scope OWN + lọc userId người khác -> vẫn bị ép về chính mình (AND 2 điều kiện = rỗng)', async () => {
      const qb = buildQueryBuilderMock();
      mockAttendanceLogRepo.createQueryBuilder.mockReturnValue(qb);

      await service.getAttendanceLogs({ userId: 7 } as any, 42, 'employee', PermissionScope.OWN);

      expect(qb.andWhere).toHaveBeenCalledWith('log.matchedUserId = :userId', { userId: 7 });
      expect(qb.andWhere).toHaveBeenCalledWith('log.matchedUserId = :ownViewerId', { ownViewerId: 42 });
    });

    it('MANAGER + khong co scope -> KHONG con them query andWhere theo phong ban (hoan toan theo scope)', async () => {
    // ⚠️ Đổi ý nghĩa so với bản cũ - xem giải thích ở describe('mapUser') phía trên.
      const qb = buildQueryBuilderMock();
      mockAttendanceLogRepo.createQueryBuilder.mockReturnValue(qb);

      await service.getAttendanceLogs({}, 1, Role.MANAGER, null);
      expect(qb.andWhere).not.toHaveBeenCalledWith(
        expect.stringContaining('matchedUser.departmentId IN'),
        expect.anything(),
      );
      expect(mockDepartmentManagerRepo.find).not.toHaveBeenCalled();
    });

    // ⚠️ MỚI - test cho field `deviceUserId` (thêm ở QueryAttendanceLogDto,
    // trước đây khai báo nhưng chưa wire vào query - đã fix ở
    // getAttendanceLogs()). Đảm bảo filter đúng cột `log.deviceUserId`,
    // KHÔNG lẫn với `userId` (lọc theo `log.matchedUserId`).
    it('truyen deviceUserId -> andWhere theo log.deviceUserId (KHONG phai matchedUserId)', async () => {
      const qb = buildQueryBuilderMock();
      mockAttendanceLogRepo.createQueryBuilder.mockReturnValue(qb);

      await service.getAttendanceLogs({ deviceUserId: 'd123' } as any, 1, Role.ADMIN, PermissionScope.ALL);

      expect(qb.andWhere).toHaveBeenCalledWith('log.deviceUserId = :deviceUserId', { deviceUserId: 'd123' });
      expect(qb.andWhere).not.toHaveBeenCalledWith(
        expect.stringContaining('matchedUserId = :userId'),
        expect.anything(),
      );
    });

    it('khong truyen deviceUserId -> KHONG goi andWhere theo log.deviceUserId', async () => {
      const qb = buildQueryBuilderMock();
      mockAttendanceLogRepo.createQueryBuilder.mockReturnValue(qb);

      await service.getAttendanceLogs({}, 1, Role.ADMIN, PermissionScope.ALL);

      expect(qb.andWhere).not.toHaveBeenCalledWith(
        expect.stringContaining('log.deviceUserId ='),
        expect.anything(),
      );
    });

    // ⚠️ MỚI - đảm bảo JOIN department/position của matchedUser LUÔN được
    // gọi (để FE tab "Logs chấm công" có đủ dữ liệu hiển thị Tag Phòng
    // ban/Vị trí ở cột "Nhân viên") - regression test cho fix JOIN thêm.
    it('luon JOIN matchedUser.department va matchedUser.position', async () => {
      const qb = buildQueryBuilderMock();
      mockAttendanceLogRepo.createQueryBuilder.mockReturnValue(qb);

      await service.getAttendanceLogs({}, 1, Role.ADMIN, PermissionScope.ALL);

      expect(qb.leftJoinAndSelect).toHaveBeenCalledWith('matchedUser.department', 'matchedUserDepartment');
      expect(qb.leftJoinAndSelect).toHaveBeenCalledWith('matchedUser.position', 'matchedUserPosition');
    });
  });

  // ══════════════════════════════════════════════════════════════════════
  // AUDIT LOG - map/unmap/rematch/cleanup/sync (webhook ADMS + cron tự động
  // KHÔNG audit vì không phải hành động của người dùng).
  // ══════════════════════════════════════════════════════════════════════
  describe('audit log', () => {
    it('mapUser -> MAP_ZK_DEVICE_USER: old = mã máy CŨ (chụp trước khi ghi đè), new = mã mới + số log khớp lại', async () => {
      mockUserRepo.findOneByOrFail.mockResolvedValue({
        id: 2, name: 'Nguyễn Văn A', email: 'a@az.vn', departmentId: 5, zkDeviceUserId: '11',
      });
      (service as any).rematchUnmatchedLogs.mockResolvedValue(4);

      await service.mapUser(2, '22', 1, Role.ADMIN);

      expect(mockAuditService.logActionAsync).toHaveBeenCalledWith(
        1, 'MAP_ZK_DEVICE_USER', 'user', 2,
        { userId: 2, name: 'Nguyễn Văn A', email: 'a@az.vn', zkDeviceUserId: '11' },
        { userId: 2, name: 'Nguyễn Văn A', email: 'a@az.vn', zkDeviceUserId: '22', rematchedLogs: 4 },
      );
    });

    it('mapUser bị chặn quyền phòng ban (Forbidden) -> KHÔNG ghi log', async () => {
      mockUserRepo.findOneByOrFail.mockResolvedValue({ id: 2, departmentId: 9 });
      mockDepartmentManagerRepo.find.mockResolvedValue([{ departmentId: 5 }]);

      await expect(service.mapUser(2, '22', 1, 'custom_role', PermissionScope.DEPARTMENT)).rejects.toThrow(ForbiddenException);
      expect(mockAuditService.logActionAsync).not.toHaveBeenCalled();
    });

    it('unmapUser -> UNMAP_ZK_DEVICE_USER lưu mã máy bị gỡ (chụp TRƯỚC khi set null)', async () => {
      mockUserRepo.findOneBy.mockResolvedValue({
        id: 3, name: 'Trần B', email: 'b@az.vn', departmentId: 5, zkDeviceUserId: '33',
      });

      await service.unmapUser(3, 1, Role.ADMIN);

      expect(mockAuditService.logActionAsync).toHaveBeenCalledWith(
        1, 'UNMAP_ZK_DEVICE_USER', 'user', 3,
        { userId: 3, name: 'Trần B', email: 'b@az.vn', zkDeviceUserId: '33' },
        { userId: 3, name: 'Trần B', email: 'b@az.vn', zkDeviceUserId: null },
      );
    });

    it('rematchUnmatchedLogs(callerId) -> REMATCH_ATTENDANCE_LOGS; gọi nội bộ (không callerId) -> KHÔNG ghi log', async () => {
      (service as any).rematchUnmatchedLogs.mockRestore();
      jest.spyOn(service as any, 'rematchUnmatchedLogsCore').mockResolvedValue(7);

      await service.rematchUnmatchedLogs(1);
      expect(mockAuditService.logActionAsync).toHaveBeenCalledWith(
        1, 'REMATCH_ATTENDANCE_LOGS', 'attendance_log', 0, null, { updated: 7 },
      );

      mockAuditService.logActionAsync.mockClear();
      await service.rematchUnmatchedLogs();
      expect(mockAuditService.logActionAsync).not.toHaveBeenCalled();
    });

    it('cleanupOldLogs -> CLEANUP_ATTENDANCE_LOGS: chụp thống kê dòng SẮP XOÁ trước khi DELETE, new = số dòng đã xoá', async () => {
      const previewQb: any = {
        select: jest.fn().mockReturnThis(),
        addSelect: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        getRawOne: jest.fn().mockResolvedValue({
          total: '1200', earliest: '2025-01-02 07:58:00', latest: '2025-12-30 17:30:00', matchedUsers: '18', unmatched: '35',
        }),
      };
      const deleteQb: any = {
        delete: jest.fn().mockReturnThis(),
        from: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        execute: jest.fn().mockResolvedValue({ affected: 1200 }),
      };
      mockAttendanceLogRepo.createQueryBuilder.mockReturnValueOnce(previewQb).mockReturnValueOnce(deleteQb);

      const result = await service.cleanupOldLogs('2026-01-01', 1);

      expect(result).toEqual({ deleted: 1200, olderThan: '2026-01-01' });
      // thống kê phải được đọc TRƯỚC khi DELETE chạy
      expect(previewQb.getRawOne.mock.invocationCallOrder[0]).toBeLessThan(deleteQb.execute.mock.invocationCallOrder[0]);
      expect(mockAuditService.logActionAsync).toHaveBeenCalledWith(
        1, 'CLEANUP_ATTENDANCE_LOGS', 'attendance_log', 0,
        {
          olderThan: '2026-01-01',
          totalRows: 1200,
          earliestRecordTime: '2025-01-02 07:58:00',
          latestRecordTime: '2025-12-30 17:30:00',
          distinctMatchedUsers: 18,
          unmatchedRows: 35,
        },
        { deleted: 1200 },
      );
    });

    it('cleanupOldLogs không truyền callerId -> giữ hành vi cũ: KHÔNG query thống kê, KHÔNG ghi log', async () => {
      const deleteQb: any = {
        delete: jest.fn().mockReturnThis(),
        from: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        execute: jest.fn().mockResolvedValue({ affected: 5 }),
      };
      mockAttendanceLogRepo.createQueryBuilder.mockReturnValueOnce(deleteQb);

      await service.cleanupOldLogs('2026-01-01');

      expect(mockAttendanceLogRepo.createQueryBuilder).toHaveBeenCalledTimes(1);
      expect(mockAuditService.logActionAsync).not.toHaveBeenCalled();
    });

    it('syncNow(range, callerId) -> SYNC_ATTENDANCE_LOGS kèm tóm tắt; syncNow không callerId (cron) -> KHÔNG ghi log', async () => {
      const fakeZk = {
        createSocket: jest.fn().mockResolvedValue(undefined),
        getInfo: jest.fn().mockResolvedValue({ logCounts: 0 }),
        getUsers: jest.fn().mockResolvedValue({ data: [] }),
        disconnect: jest.fn().mockResolvedValue(undefined),
        zklibTcp: {},
      };
      jest.spyOn(service as any, 'createClient').mockReturnValue(fakeZk);
      jest.spyOn(service as any, 'upsertDeviceUserCache').mockResolvedValue(undefined);

      await service.syncNow(undefined, 1);

      expect(mockAuditService.logActionAsync).toHaveBeenCalledWith(
        1, 'SYNC_ATTENDANCE_LOGS', 'attendance_log', 0, null,
        expect.objectContaining({
          totalFetchedFromDevice: 0, insertedNew: 0, matchedToUser: 0, unmatchedDeviceUserCount: 0, partialFetch: false,
        }),
      );

      mockAuditService.logActionAsync.mockClear();
      await service.syncNow();
      expect(mockAuditService.logActionAsync).not.toHaveBeenCalled();
    });
  });

  describe('ingestPushAttendance - retry khi DB lỗi tạm thời', () => {
    const body = '5\t2026-12-04 18:00:56\t1\t1\t0\t0\t0\n';
    const mkQb = (execute: jest.Mock) => {
      const qb: any = {
        insert: jest.fn().mockReturnThis(),
        into: jest.fn().mockReturnThis(),
        values: jest.fn().mockReturnThis(),
        orIgnore: jest.fn().mockReturnThis(),
        updateEntity: jest.fn().mockReturnThis(),
        execute,
      };
      return qb;
    };

    it('lỗi lần 1 rồi thành công -> vẫn ghi được, không ném lỗi', async () => {
      const execute = jest.fn().mockRejectedValueOnce(new Error('Too many connections')).mockResolvedValue({ raw: { affectedRows: 1 } });
      mockAttendanceLogRepo.createQueryBuilder.mockReturnValue(mkQb(execute));
      const n = await service.ingestPushAttendance('SN', body);
      expect(n).toBe(1);
      expect(execute).toHaveBeenCalledTimes(2);
    });

    it('lỗi liên tục -> ném lỗi ra (để controller trả 500, máy gửi lại)', async () => {
      const execute = jest.fn().mockRejectedValue(new Error('down'));
      mockAttendanceLogRepo.createQueryBuilder.mockReturnValue(mkQb(execute));
      await expect(service.ingestPushAttendance('SN', body)).rejects.toThrow('down');
      expect(execute).toHaveBeenCalledTimes(3);
    });
  });

  // [AUDIT C-ATT-5] Nhánh ADMS trước đây chỉ bỏ dòng NaN - máy reset giờ (2000-01-01) hoặc giờ "tương lai" vẫn được
  // ghi vào DB và hiện thành 1 ngày chấm công vô lý ở Bảng chấm công/Export (nhánh Local Bridge đã chặn từ trước).
  // [AUDIT C-ATT-4] Xoá VĨNH VIỄN theo mốc ngày: mốc sai định dạng / không tồn tại / tương lai trước đây vẫn chạy DELETE.
  describe('[C-ATT-4] cleanupOldLogs - chặn mốc ngày sai trước khi DELETE', () => {
    const pad = (n: number) => String(n).padStart(2, '0');
    const vnTomorrow = () => {
      const d = new Date(Date.now() + 7 * 3600 * 1000 + 24 * 3600 * 1000);
      return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
    };

    it.each([
      ['chuỗi ISO đầy đủ', '2026-01-01T10:00:00Z'],
      ['ngày không có thật', '2026-02-31'],
      ['tháng 13', '2026-13-01'],
      ['rỗng', ''],
    ])('%s -> 400, KHÔNG chạy query nào', async (_label, olderThan) => {
      await expect(service.cleanupOldLogs(olderThan, 1)).rejects.toBeInstanceOf(BadRequestException);
      expect(mockAttendanceLogRepo.createQueryBuilder).not.toHaveBeenCalled();
      expect(mockAuditService.logActionAsync).not.toHaveBeenCalled();
    });

    it('mốc ngày trong tương lai (ngày mai giờ VN) -> 400 (sẽ xoá cả log hôm nay)', async () => {
      await expect(service.cleanupOldLogs(vnTomorrow(), 1)).rejects.toBeInstanceOf(BadRequestException);
      expect(mockAttendanceLogRepo.createQueryBuilder).not.toHaveBeenCalled();
    });

    it('mốc hợp lệ trong quá khứ -> vẫn xoá như cũ', async () => {
      const deleteQb: any = {
        delete: jest.fn().mockReturnThis(),
        from: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        execute: jest.fn().mockResolvedValue({ affected: 3 }),
      };
      mockAttendanceLogRepo.createQueryBuilder.mockReturnValueOnce(deleteQb);
      await expect(service.cleanupOldLogs('2024-02-29')).resolves.toEqual({ deleted: 3, olderThan: '2024-02-29' });
      expect(deleteQb.where).toHaveBeenCalledWith('record_time < :olderThan', { olderThan: '2024-02-29 00:00:00' });
    });
  });

  describe('[C-ATT-5] ingestPushAttendance - bỏ mốc giờ vô lý giống ingestLocalLogs', () => {
    it('chỉ ghi dòng có giờ hợp lệ; dòng năm < 2015 hoặc tương lai > 2 ngày bị bỏ', async () => {
      mockUserRepo.find.mockResolvedValue([]);
      const values = jest.fn().mockReturnThis();
      const execute = jest.fn().mockResolvedValue({ raw: { affectedRows: 1 } });
      mockAttendanceLogRepo.createQueryBuilder.mockReturnValue({
        insert: jest.fn().mockReturnThis(),
        into: jest.fn().mockReturnThis(),
        values,
        orIgnore: jest.fn().mockReturnThis(),
        updateEntity: jest.fn().mockReturnThis(),
        execute,
      });
      const body = [
        '5\t2026-12-04 18:00:56\t1\t1\t0\t0\t0',
        '5\t2000-01-01 00:00:12\t0\t1\t0\t0\t0',
        '5\t2999-01-01 08:00:00\t0\t1\t0\t0\t0',
      ].join('\n');

      await service.ingestPushAttendance('SN', body);

      const rows = values.mock.calls[0][0];
      expect(rows).toHaveLength(1);
      expect(rows[0].recordTime.getFullYear()).toBe(2026);
    });

    it('toàn bộ dòng đều vô lý -> không chạy INSERT', async () => {
      mockUserRepo.find.mockResolvedValue([]);
      const execute = jest.fn();
      mockAttendanceLogRepo.createQueryBuilder.mockReturnValue({ execute });
      await expect(service.ingestPushAttendance('SN', '5\t2000-01-01 00:00:12\t0\t1')).resolves.toBe(0);
      expect(execute).not.toHaveBeenCalled();
    });
  });

  describe('ingestLocalLogs (Local Bridge)', () => {
    const mockInsertQb = (execute: jest.Mock, values: jest.Mock) =>
      mockAttendanceLogRepo.createQueryBuilder.mockReturnValue({
        insert: jest.fn().mockReturnThis(),
        into: jest.fn().mockReturnThis(),
        values,
        orIgnore: jest.fn().mockReturnThis(),
        updateEntity: jest.fn().mockReturnThis(),
        execute,
      });

    it('ghi log hợp lệ, bỏ log hỏng/tương lai, đếm đúng matched/unmatched, serial lấy từ server', async () => {
      jest.spyOn(service, 'rematchUnmatchedLogs').mockResolvedValue(0);
      mockUserRepo.find.mockResolvedValue([{ id: 7, zkDeviceUserId: '5' }]);
      const execute = jest.fn().mockResolvedValue({ raw: { affectedRows: 1 } });
      const values = jest.fn().mockReturnThis();
      mockInsertQb(execute, values);

      const res = await service.ingestLocalLogs(
        {
          logs: [
            { deviceUserId: '5', userSn: 1, recordTime: '2026-12-04T18:00:56' },
            { deviceUserId: '9', userSn: 2, recordTime: '2026-12-04T09:00:00' },
            { deviceUserId: '5', userSn: 3, recordTime: '2999-01-01T00:00:00' },
          ],
        } as any,
        1,
      );

      expect(res).toMatchObject({
        received: 3, accepted: 2, insertedNew: 1, alreadyExisted: 1,
        matchedToUser: 1, invalidCount: 1, unmatchedDeviceUserIds: ['9'],
      });
      const rows = values.mock.calls[0][0];
      expect(rows[0]).toMatchObject({ deviceUserId: '5', matchedUserId: 7, userSn: 1, source: 'device_pull' });
      expect(rows[0].deviceSerialNumber).toBeTruthy();
      // 18:00:56 giờ máy phải giữ nguyên 6 con số (không lệch múi giờ)
      expect(rows[0].recordTime.getHours()).toBe(18);
    });

    it('danh sách rỗng thì không gọi INSERT', async () => {
      jest.spyOn(service, 'rematchUnmatchedLogs').mockResolvedValue(0);
      mockUserRepo.find.mockResolvedValue([]);
      const execute = jest.fn();
      mockInsertQb(execute, jest.fn().mockReturnThis());
      const res = await service.ingestLocalLogs({ logs: [] } as any, 1);
      expect(res.received).toBe(0);
      expect(execute).not.toHaveBeenCalled();
    });
  });
});
