import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { NotificationBroadcastsService } from './notification-broadcasts.service';
import { PermissionScope } from '../../../database/entities/role-permission.entity';

describe('NotificationBroadcastsService', () => {
  let service: NotificationBroadcastsService;

  const mockBroadcastRepo = {
    createQueryBuilder: jest.fn(),
    findOne: jest.fn(),
  };
  const mockNotificationRepo = {
    createQueryBuilder: jest.fn(),
  };
  const mockUserRepo = {
    find: jest.fn(),
    findOne: jest.fn(),
    manager: { getRepository: () => ({ find: jest.fn().mockResolvedValue([]) }) },
  };
  const mockAuditService = { logAction: jest.fn() };

  let transactionManager: any;
  const mockDataSource = {
    transaction: jest.fn((cb: any) => cb(transactionManager)),
  };

  beforeEach(() => {
    jest.clearAllMocks();
    process.env.NOTIFICATIONS_ENABLED = 'true';
    transactionManager = {
      create: jest.fn((_entity: any, data: any) => data),
      save: jest.fn((data: any) => Promise.resolve({ id: 42, ...data })),
      insert: jest.fn().mockResolvedValue(undefined),
      delete: jest.fn().mockResolvedValue({ affected: 1 }),
      // [AUDIT C-NOTI-2] send() khoá dòng người gửi + tìm lần gửi trùng gần đây trong cùng transaction.
      findOne: jest.fn().mockResolvedValue({ id: 1 }),
      recentBroadcasts: [] as any[],
      createQueryBuilder: jest.fn(() => {
        const qb: any = {
          update: jest.fn().mockReturnThis(),
          set: jest.fn().mockReturnThis(),
          where: jest.fn().mockReturnThis(),
          andWhere: jest.fn().mockReturnThis(),
          orderBy: jest.fn().mockReturnThis(),
          limit: jest.fn().mockReturnThis(),
          setLock: jest.fn().mockReturnThis(),
          getMany: jest.fn(() => Promise.resolve(transactionManager.recentBroadcasts)),
          execute: jest.fn().mockResolvedValue(undefined),
        };
        return qb;
      }),
    };

    service = new NotificationBroadcastsService(
      mockDataSource as any,
      mockBroadcastRepo as any,
      mockNotificationRepo as any,
      mockUserRepo as any,
      mockAuditService as any,
    );
  });

  it('send(): đẩy tới người nhận (trừ người gửi) qua NotificationsService.notifyDelivered', async () => {
    const notifyDelivered = jest.fn().mockResolvedValue(undefined);
    const withPush = new NotificationBroadcastsService(
      mockDataSource as any,
      mockBroadcastRepo as any,
      mockNotificationRepo as any,
      mockUserRepo as any,
      mockAuditService as any,
      { notifyDelivered } as any,
    );
    mockUserRepo.find.mockResolvedValue([
      { id: 1, isActive: true, departmentId: 1 },
      { id: 2, isActive: true, departmentId: 1 },
    ]);
    mockUserRepo.findOne.mockResolvedValue({ id: 1, name: 'Sếp' });
    await withPush.send(1, PermissionScope.ALL, { title: 'Họp 3h', body: 'B', audience: { type: 'USERS', userIds: [1, 2] } as any });
    expect(notifyDelivered).toHaveBeenCalledTimes(1);
    const items = notifyDelivered.mock.calls[0][0];
    expect(items.map((i: any) => i.userId)).not.toContain(1);
    expect(items).toEqual(
      expect.arrayContaining([expect.objectContaining({ userId: 2, category: 'manual', important: true, title: expect.stringContaining('Họp 3h') })]),
    );
  });

  // [AUDIT C-PUSH-3] Mỗi lần gửi phải có tag/Topic đẩy riêng (entityId = id broadcast) - nếu không, 2 thông báo thủ công
  // liên tiếp dùng chung Topic -> máy offline chỉ nhận cái sau, cái trước mất khỏi màn hình khoá.
  it('[C-PUSH-3] send(): item đẩy mang entityId = id lần gửi (tag/Topic riêng từng thông báo thủ công)', async () => {
    const notifyDelivered = jest.fn().mockResolvedValue(undefined);
    const withPush = new NotificationBroadcastsService(
      mockDataSource as any,
      mockBroadcastRepo as any,
      mockNotificationRepo as any,
      mockUserRepo as any,
      mockAuditService as any,
      { notifyDelivered } as any,
    );
    mockUserRepo.find.mockResolvedValue([{ id: 2, isActive: true, departmentId: 1 }]);
    mockUserRepo.findOne.mockResolvedValue({ id: 1, name: 'Sếp' });
    await withPush.send(1, PermissionScope.ALL, { title: 'T', body: 'B', audience: { type: 'USERS', userIds: [2] } as any });
    expect(notifyDelivered.mock.calls[0][0][0]).toEqual(expect.objectContaining({ entityId: 42, entityType: null }));
  });

  describe('send()', () => {
    it('scope không hợp lệ (own) -> ném lỗi từ resolver, KHÔNG mở transaction', async () => {
      await expect(
        service.send(1, PermissionScope.OWN, {
          title: 'T',
          body: 'B',
          audience: { type: 'USERS', userIds: [2] } as any,
        }),
      ).rejects.toBeInstanceOf(ForbiddenException);
      expect(mockDataSource.transaction).not.toHaveBeenCalled();
    });

    it('gửi thành công: ghi broadcast + insert đúng số dòng notifications, audit KHÔNG chứa body', async () => {
      mockUserRepo.find.mockResolvedValue([{ id: 2, isActive: true, departmentId: 1 }]);
      mockUserRepo.findOne.mockResolvedValue({ id: 1, name: 'Sếp' });

      const result = await service.send(1, PermissionScope.ALL, {
        title: 'Thông báo',
        body: 'Nội dung bí mật',
        audience: { type: 'USERS', userIds: [2] } as any,
      });

      expect(result).toEqual({ id: 42, recipientCount: 1 });
      expect(transactionManager.insert).toHaveBeenCalledWith(
        expect.anything(),
        expect.arrayContaining([expect.objectContaining({ recipientId: 2, broadcastId: 42 })]),
      );
      expect(mockAuditService.logAction).toHaveBeenCalledWith(
        1,
        'SEND_NOTIFICATION_BROADCAST',
        'notification_broadcast',
        42,
        null,
        expect.not.objectContaining({ body: expect.anything() }),
      );
    });

    // [AUDIT C-NOTI-2] Bấm đúp / 2 tab gửi cùng nội dung: trước đây tạo 2 broadcast -> người nhận thấy 2 thông báo +
    // 2 lần đẩy. Giờ lần thứ 2 (trong cửa sổ chống trùng, đã tuần tự hoá bằng khoá dòng người gửi) trả lại lần đầu.
    describe('[C-NOTI-2] chống gửi trùng (double submit)', () => {
      const dto = { title: 'Họp 3h', body: 'Phòng lớn', audience: { type: 'USERS', userIds: [3, 2] } as any };
      const setupSend = () => {
        mockUserRepo.find.mockResolvedValue([
          { id: 2, isActive: true, departmentId: 1 },
          { id: 3, isActive: true, departmentId: 1 },
        ]);
        mockUserRepo.findOne.mockResolvedValue({ id: 1, name: 'Sếp' });
        const notifyDelivered = jest.fn().mockResolvedValue(undefined);
        const svc = new NotificationBroadcastsService(
          mockDataSource as any,
          mockBroadcastRepo as any,
          mockNotificationRepo as any,
          mockUserRepo as any,
          mockAuditService as any,
          { notifyDelivered } as any,
        );
        return { svc, notifyDelivered };
      };

      it('khoá dòng người gửi (pessimistic_write) TRƯỚC khi tìm lần gửi trùng, đọc bằng locking read', async () => {
        const { svc } = setupSend();
        await svc.send(1, PermissionScope.ALL, dto);
        expect(transactionManager.findOne).toHaveBeenCalledWith(
          expect.anything(),
          expect.objectContaining({ where: { id: 1 }, lock: { mode: 'pessimistic_write' } }),
        );
        const qb = transactionManager.createQueryBuilder.mock.results[0].value;
        expect(qb.setLock).toHaveBeenCalledWith('pessimistic_read');
        expect(qb.where).toHaveBeenCalledWith('b.senderId = :senderId', { senderId: 1 });
        expect(transactionManager.findOne.mock.invocationCallOrder[0]).toBeLessThan(qb.getMany.mock.invocationCallOrder[0]);
      });

      it('đã có lần gửi y hệt vừa xong -> trả lại lần đó: KHÔNG tạo broadcast, KHÔNG insert, KHÔNG audit, KHÔNG đẩy lại', async () => {
        const { svc, notifyDelivered } = setupSend();
        // audience_params lưu theo thứ tự khác + dạng chuỗi JSON (MariaDB) - vẫn coi là cùng đối tượng
        transactionManager.recentBroadcasts = [
          { id: 77, senderId: 1, title: 'Họp 3h', body: 'Phòng lớn', audienceType: 'USERS', audienceParams: '{"userIds":[2,3]}', recipientCount: 2 },
        ];

        const res = await svc.send(1, PermissionScope.ALL, dto);

        expect(res).toEqual({ id: 77, recipientCount: 2 });
        expect(transactionManager.save).not.toHaveBeenCalled();
        expect(transactionManager.insert).not.toHaveBeenCalled();
        expect(mockAuditService.logAction).not.toHaveBeenCalled();
        expect(notifyDelivered).not.toHaveBeenCalled();
      });

      it('khác nội dung / khác đối tượng / khác hoa-thường -> vẫn gửi mới bình thường', async () => {
        const { svc, notifyDelivered } = setupSend();
        transactionManager.recentBroadcasts = [
          { id: 70, title: 'Họp 3h', body: 'Phòng nhỏ', audienceType: 'USERS', audienceParams: { userIds: [2, 3] }, recipientCount: 2 },
          { id: 71, title: 'Họp 3h', body: 'Phòng lớn', audienceType: 'USERS', audienceParams: { userIds: [2] }, recipientCount: 1 },
          { id: 72, title: 'họp 3h', body: 'Phòng lớn', audienceType: 'USERS', audienceParams: { userIds: [2, 3] }, recipientCount: 2 },
        ];

        const res = await svc.send(1, PermissionScope.ALL, dto);

        expect(res).toEqual({ id: 42, recipientCount: 2 });
        expect(transactionManager.insert).toHaveBeenCalledTimes(1);
        expect(notifyDelivered).toHaveBeenCalledTimes(1);
      });
    });

    it('tính năng tắt (NOTIFICATIONS_ENABLED != true) -> 400, không gọi transaction', async () => {
      process.env.NOTIFICATIONS_ENABLED = 'false';
      await expect(
        service.send(1, PermissionScope.ALL, {
          title: 'T',
          body: 'B',
          audience: { type: 'USERS', userIds: [2] } as any,
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(mockDataSource.transaction).not.toHaveBeenCalled();
    });
  });

  describe('findAccessible() qua update()/remove() - IDOR', () => {
    it('scope own, broadcast của người khác -> 404 (không lộ tồn tại)', async () => {
      mockBroadcastRepo.findOne.mockResolvedValue({ id: 5, senderId: 99, deletedAt: null });
      await expect(
        service.update(5, 1, 'manager', PermissionScope.OWN, { title: 'x' }),
      ).rejects.toBeInstanceOf(NotFoundException);
    });

    it('scope all -> sửa được broadcast của người khác', async () => {
      const broadcast = { id: 5, senderId: 99, title: 'cũ', deletedAt: null };
      mockBroadcastRepo.findOne.mockResolvedValue(broadcast);
      const res = await service.update(5, 1, 'admin', PermissionScope.ALL, { title: 'mới' });
      expect(res.title).toBe('mới');
      expect(broadcast.title).toBe('mới');
    });

    it('không truyền title lẫn body -> 400', async () => {
      mockBroadcastRepo.findOne.mockResolvedValue({ id: 5, senderId: 1, deletedAt: null });
      await expect(service.update(5, 1, 'manager', PermissionScope.OWN, {})).rejects.toBeInstanceOf(
        BadRequestException,
      );
    });
  });

  describe('remove()', () => {
    it('xoá: xoá cứng toàn bộ dòng notifications của broadcast + soft-delete broadcast', async () => {
      const broadcast: any = { id: 7, senderId: 1, deletedAt: null };
      mockBroadcastRepo.findOne.mockResolvedValue(broadcast);

      const result = await service.remove(7, 1, 'manager', PermissionScope.OWN);

      expect(result).toEqual({ id: 7, removed: true });
      expect(transactionManager.delete).toHaveBeenCalledWith(expect.anything(), { broadcastId: 7 });
      expect(broadcast.deletedAt).toBeInstanceOf(Date);
      expect(mockAuditService.logAction).toHaveBeenCalledWith(
        1,
        'DELETE_NOTIFICATION_BROADCAST',
        'notification_broadcast',
        7,
        null,
        null,
      );
    });

    it('đã bị xoá trước đó (deletedAt != null trong DB) -> 404 vì findAccessible chỉ tìm deletedAt IS NULL', async () => {
      mockBroadcastRepo.findOne.mockResolvedValue(null);
      await expect(service.remove(7, 1, 'manager', PermissionScope.OWN)).rejects.toBeInstanceOf(
        NotFoundException,
      );
    });
  });

  describe('listSent() - bộ lọc (PLAN 7.7 mở rộng)', () => {
    /** Fluent mock QueryBuilder - ghi lại từng điều kiện `andWhere` đã gọi. */
    function makeListSentQb(rows: any[] = []) {
      const andWhereCalls: [string, any?][] = [];
      const qb: any = {
        leftJoin: jest.fn().mockReturnThis(),
        addSelect: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn((cond: string, params?: any) => {
          andWhereCalls.push([cond, params]);
          return qb;
        }),
        orderBy: jest.fn().mockReturnThis(),
        limit: jest.fn().mockReturnThis(),
        getMany: jest.fn().mockResolvedValue(rows),
      };
      return { qb, andWhereCalls };
    }

    it('không truyền filter nào -> chỉ có điều kiện scope, KHÔNG thêm andWhere thừa', async () => {
      const { qb, andWhereCalls } = makeListSentQb([]);
      mockBroadcastRepo.createQueryBuilder.mockReturnValue(qb);

      await service.listSent(1, 'admin', PermissionScope.ALL, {});

      // scope=all -> applyViewScope() không thêm andWhere nào (xem code) ->
      // danh sách andWhere phải RỖNG khi không có filter.
      expect(andWhereCalls).toEqual([]);
    });

    it('truyền đủ search/audienceType/senderId/dateFrom/dateTo -> mỗi filter thành đúng 1 andWhere với đúng tham số', async () => {
      const { qb, andWhereCalls } = makeListSentQb([]);
      mockBroadcastRepo.createQueryBuilder.mockReturnValue(qb);

      await service.listSent(1, 'admin', PermissionScope.ALL, {
        search: 'Tết',
        audienceType: 'DEPARTMENTS',
        senderId: 5,
        dateFrom: '2026-09-01',
        dateTo: '2026-09-30',
      });

      expect(andWhereCalls).toEqual([
        ['b.title LIKE :search', { search: '%Tết%' }],
        ['b.audienceType = :audienceType', { audienceType: 'DEPARTMENTS' }],
        ['b.senderId = :senderId', { senderId: 5 }],
        ['b.createdAt >= :dateFrom', { dateFrom: '2026-09-01 00:00:00' }],
        ['b.createdAt <= :dateTo', { dateTo: '2026-09-30 23:59:59' }],
      ]);
    });

    it('scope own -> applyViewScope tự khoá senderId=callerId TRƯỚC khi áp filter khác', async () => {
      const { qb, andWhereCalls } = makeListSentQb([]);
      mockBroadcastRepo.createQueryBuilder.mockReturnValue(qb);

      await service.listSent(9, 'manager', PermissionScope.OWN, { search: 'abc' });

      expect(andWhereCalls[0]).toEqual(['b.senderId = :callerId', { callerId: 9 }]);
      expect(andWhereCalls).toContainEqual(['b.title LIKE :search', { search: '%abc%' }]);
    });
  });

  describe('getSendersList()', () => {
    function makeSendersQb(rawRows: any[]) {
      const qb: any = {
        innerJoin: jest.fn().mockReturnThis(),
        leftJoin: jest.fn().mockReturnThis(),
        select: jest.fn().mockReturnThis(),
        addSelect: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        groupBy: jest.fn().mockReturnThis(),
        addGroupBy: jest.fn().mockReturnThis(),
        orderBy: jest.fn().mockReturnThis(),
        getRawMany: jest.fn().mockResolvedValue(rawRows),
      };
      return qb;
    }

    it('map đúng shape department/position (null khi user không thuộc phòng ban/vị trí nào)', async () => {
      const qb = makeSendersQb([
        {
          id: '1',
          name: 'Admin',
          role: 'admin',
          departmentId: null,
          departmentName: null,
          departmentColor: null,
          positionId: null,
          positionName: null,
          positionColor: null,
        },
        {
          id: '2',
          name: 'Manager',
          role: 'manager',
          departmentId: '3',
          departmentName: 'Phòng Kinh doanh',
          departmentColor: '#1890ff',
          positionId: '7',
          positionName: 'Trưởng phòng',
          positionColor: '#52c41a',
        },
      ]);
      mockBroadcastRepo.createQueryBuilder.mockReturnValue(qb);

      const result = await service.getSendersList(1, 'admin', PermissionScope.ALL);

      expect(result).toEqual([
        { id: 1, name: 'Admin', role: 'admin', department: null, position: null },
        {
          id: 2,
          name: 'Manager',
          role: 'manager',
          department: { id: 3, name: 'Phòng Kinh doanh', color: '#1890ff' },
          position: { id: 7, name: 'Trưởng phòng', color: '#52c41a' },
        },
      ]);
    });

    it('scope own -> áp applyViewScope (chỉ chính người gọi)', async () => {
      const qb = makeSendersQb([]);
      mockBroadcastRepo.createQueryBuilder.mockReturnValue(qb);

      await service.getSendersList(9, 'manager', PermissionScope.OWN);

      expect(qb.andWhere).toHaveBeenCalledWith('b.senderId = :callerId', { callerId: 9 });
    });
  });
});