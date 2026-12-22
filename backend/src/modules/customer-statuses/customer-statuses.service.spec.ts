/* eslint-disable @typescript-eslint/no-unsafe-return, @typescript-eslint/require-await -- mock repository/DataSource kiểu any trong test */
import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import {
  NotFoundException,
  ConflictException,
  BadRequestException,
} from '@nestjs/common';
import { CustomerStatusesService } from './customer-statuses.service';
import { CustomerStatus } from '../../database/entities/customer-status.entity';
import { Customer } from '../../database/entities/customer.entity';
import { AuditService } from '../audit/audit.service';

describe('CustomerStatusesService', () => {
  let service: CustomerStatusesService;

  const mockTransactionManager = {
    update: jest.fn(),
    remove: jest.fn(),
    find: jest.fn(),
    count: jest.fn(),
  };

  const mockStatusRepo = {
    find: jest.fn(),
    findOne: jest.fn(),
    create: jest.fn(),
    save: jest.fn(),
    update: jest.fn(),
    remove: jest.fn(),
    createQueryBuilder: jest.fn(),
    manager: {
      transaction: jest.fn(
        async (
          cb: (manager: typeof mockTransactionManager) => Promise<void>,
        ) => {
          await cb(mockTransactionManager);
        },
      ),
    },
  };
  const mockCustomerRepo = {
    count: jest.fn(),
    createQueryBuilder: jest.fn(),
  };
  const mockAuditService = {
    logAction: jest.fn(),
    logActionAsync: jest.fn(),
  };

  beforeEach(async () => {
    jest.clearAllMocks();
    // clearAllMocks KHÔNG xoá hàng đợi mockResolvedValueOnce -> reset để test trước không "rò" giá trị sang test sau.
    mockStatusRepo.findOne.mockReset();
    mockStatusRepo.find.mockReset();
    mockStatusRepo.save.mockReset();
    mockStatusRepo.create.mockReset();
    mockCustomerRepo.count.mockReset();
    // Mặc định trong transaction: khoá được mọi status yêu cầu (không ai xoá song song), không có KH nào lọt vào.
    mockTransactionManager.find.mockImplementation(
      async (_entity: unknown, opts: { where: { id: { value: number[] } } }) =>
        (opts?.where?.id?.value ?? []).map((id: number) => ({ id })),
    );
    mockTransactionManager.count.mockResolvedValue(0);
    mockTransactionManager.update.mockResolvedValue({ affected: undefined });

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        CustomerStatusesService,
        {
          provide: getRepositoryToken(CustomerStatus),
          useValue: mockStatusRepo,
        },
        { provide: getRepositoryToken(Customer), useValue: mockCustomerRepo },
        { provide: AuditService, useValue: mockAuditService },
      ],
    }).compile();

    service = module.get<CustomerStatusesService>(CustomerStatusesService);
  });

  describe('findAll', () => {
    it('trả về [] ngay, không query đếm nếu chưa có status nào', async () => {
      mockStatusRepo.find.mockResolvedValue([]);

      const result = await service.findAll();

      expect(result).toEqual([]);
      expect(mockCustomerRepo.createQueryBuilder).not.toHaveBeenCalled();
    });

    it('lấy tất cả trạng thái kèm inUseCount, sắp theo sortOrder', async () => {
      mockStatusRepo.find.mockResolvedValue([
        { id: 1, code: 'pending' },
        { id: 2, code: 'callback_later' },
      ]);
      const qb = {
        select: jest.fn().mockReturnThis(),
        addSelect: jest.fn().mockReturnThis(),
        groupBy: jest.fn().mockReturnThis(),
        getRawMany: jest
          .fn()
          .mockResolvedValue([{ status: 'pending', count: '5' }]),
      };
      mockCustomerRepo.createQueryBuilder.mockReturnValue(qb);

      const result = await service.findAll();

      expect(mockStatusRepo.find).toHaveBeenCalledWith({
        order: { sortOrder: 'ASC', id: 'ASC' },
      });
      expect(result).toEqual([
        { id: 1, code: 'pending', inUseCount: 5 },
        { id: 2, code: 'callback_later', inUseCount: 0 },
      ]);
    });
  });

  describe('findOne', () => {
    it('ném NotFoundException nếu id không tồn tại', async () => {
      mockStatusRepo.findOne.mockResolvedValue(null);

      await expect(service.findOne(999)).rejects.toThrow(NotFoundException);
    });
  });

  describe('create', () => {
    it('tạo trạng thái mới thành công khi code chưa tồn tại', async () => {
      mockStatusRepo.findOne.mockResolvedValue(null);
      mockStatusRepo.create.mockReturnValue({
        code: 'callback_later',
        name: 'Gọi lại sau',
      });
      mockStatusRepo.save.mockResolvedValue({
        id: 7,
        code: 'callback_later',
        name: 'Gọi lại sau',
      });

      const result = await service.create({
        code: 'callback_later',
        name: 'Gọi lại sau',
      });

      expect(mockStatusRepo.create).toHaveBeenCalledWith({
        code: 'callback_later',
        name: 'Gọi lại sau',
        description: null,
        isSystem: false,
        color: '#1890ff',
        sortOrder: 0,
      });
      expect(result).toEqual({
        id: 7,
        code: 'callback_later',
        name: 'Gọi lại sau',
      });
    });

    it('[B2-01] 2 request tạo cùng code đồng thời (double click): lỗi UNIQUE của DB -> 409, không phải 500', async () => {
      mockStatusRepo.findOne.mockResolvedValue(null); // cả 2 request đều qua bước kiểm tra trước
      mockStatusRepo.create.mockImplementation((v) => v);
      mockStatusRepo.save.mockRejectedValue(
        Object.assign(new Error("Duplicate entry 'x' for key 'code'"), {
          code: 'ER_DUP_ENTRY',
          errno: 1062,
        }),
      );

      await expect(
        service.create({ code: 'callback_later', name: 'Gọi lại sau' }),
      ).rejects.toThrow(ConflictException);
    });

    it('[B2-02] ném ConflictException khi tên trùng trạng thái khác (hoa thường / khoảng trắng thừa)', async () => {
      mockStatusRepo.findOne.mockResolvedValueOnce(null); // code chưa có
      mockStatusRepo.find.mockResolvedValueOnce([
        { id: 4, code: 'potential', name: 'Tiềm năng' },
      ]); // tên đã có

      await expect(
        service.create({ code: 'tiem_nang_2', name: '  tiềm NĂNG ' }),
      ).rejects.toThrow(ConflictException);
      expect(mockStatusRepo.save).not.toHaveBeenCalled();
    });

    it('ném ConflictException nếu code đã tồn tại', async () => {
      mockStatusRepo.findOne.mockResolvedValue({ id: 1, code: 'pending' });

      await expect(
        service.create({ code: 'pending', name: 'X' }),
      ).rejects.toThrow(ConflictException);
      expect(mockStatusRepo.save).not.toHaveBeenCalled();
    });
  });

  describe('update', () => {
    it('ném NotFoundException nếu trạng thái không tồn tại', async () => {
      mockStatusRepo.findOne.mockResolvedValue(null);

      await expect(service.update(999, { name: 'X' })).rejects.toThrow(
        NotFoundException,
      );
    });

    it('cho phép đổi màu/tên mà không đổi code', async () => {
      const status = {
        id: 1,
        code: 'pending',
        name: 'Chờ xử lý',
        color: '#faad14',
        sortOrder: 0,
      };
      mockStatusRepo.findOne
        .mockResolvedValueOnce(status) // findOne(id)
        .mockResolvedValueOnce({
          ...status,
          name: 'Chờ xử lý mới',
          color: '#0068FF',
        }); // đọc lại sau UPDATE
      mockStatusRepo.find.mockResolvedValueOnce([]); // kiểm tra trùng tên

      const result = await service.update(1, {
        name: 'Chờ xử lý mới',
        color: '#0068FF',
      });

      expect(result.name).toBe('Chờ xử lý mới');
      expect(result.color).toBe('#0068FF');
      expect(result.code).toBe('pending');
    });

    it('[B2-03] chỉ UPDATE đúng field gửi lên (2 admin sửa song song field khác nhau không ghi đè nhau)', async () => {
      // Admin A vừa đổi tên; request của Admin B (chỉ đổi màu) đọc bản cũ - không được ghi lại tên cũ.
      const stale = {
        id: 1,
        code: 'pending',
        name: 'Tên cũ',
        color: '#faad14',
        sortOrder: 0,
      };
      mockStatusRepo.findOne
        .mockResolvedValueOnce(stale)
        .mockResolvedValueOnce({
          ...stale,
          name: 'Tên mới của A',
          color: '#000000',
        });

      await service.update(1, { color: '#000000' });

      expect(mockStatusRepo.update).toHaveBeenCalledWith(1, {
        color: '#000000',
      });
      expect(mockStatusRepo.save).not.toHaveBeenCalled();
    });

    it('[B2-02] ném ConflictException khi đổi tên trùng (không phân biệt hoa thường/khoảng trắng) với trạng thái khác', async () => {
      mockStatusRepo.findOne.mockResolvedValueOnce({
        id: 1,
        code: 'pending',
        name: 'Chờ xử lý',
      });
      mockStatusRepo.find.mockResolvedValueOnce([
        { id: 3, code: 'lost', name: 'Mất khách' },
      ]);

      await expect(service.update(1, { name: '  mất KHÁCH ' })).rejects.toThrow(
        ConflictException,
      );
      expect(mockStatusRepo.update).not.toHaveBeenCalled();
    });

    it('[B2-02] tên chỉ khác DẤU ("Mời" vs "Mới") KHÔNG bị coi là trùng (collation DB bỏ dấu)', async () => {
      const status = { id: 1, code: 'moi_goi', name: 'Mời gọi' };
      mockStatusRepo.findOne
        .mockResolvedValueOnce(status)
        .mockResolvedValueOnce({ ...status, name: 'Mới gọi' });
      mockStatusRepo.find.mockResolvedValueOnce([
        { id: 1, code: 'moi_goi', name: 'Mời gọi' },
        { id: 8, code: 'x', name: 'Mởi gọi' },
      ]);

      await expect(
        service.update(1, { name: 'Mới gọi' }),
      ).resolves.toBeDefined();
    });

    it('đổi hoa/thường tên của CHÍNH nó thì không báo trùng', async () => {
      const status = { id: 1, code: 'pending', name: 'Chờ xử lý' };
      mockStatusRepo.findOne
        .mockResolvedValueOnce(status)
        .mockResolvedValueOnce({ ...status, name: 'CHỜ XỬ LÝ' });

      await service.update(1, { name: 'CHỜ XỬ LÝ' });

      expect(mockStatusRepo.update).toHaveBeenCalledWith(1, {
        name: 'CHỜ XỬ LÝ',
      });
    });
  });

  describe('remove', () => {
    it('ném BadRequestException nếu là trạng thái hệ thống', async () => {
      mockStatusRepo.findOne.mockResolvedValue({
        id: 1,
        code: 'pending',
        name: 'Chờ xử lý',
        isSystem: true,
      });

      await expect(service.remove(1)).rejects.toThrow(BadRequestException);
      expect(mockTransactionManager.remove).not.toHaveBeenCalled();
    });

    it('ném BadRequestException nếu đang có customer dùng mà KHÔNG truyền fallbackCode', async () => {
      mockStatusRepo.findOne.mockResolvedValue({
        id: 2,
        code: 'callback_later',
        name: 'Gọi lại sau',
        isSystem: false,
      });
      mockCustomerRepo.count.mockResolvedValue(3);

      await expect(service.remove(2)).rejects.toThrow(BadRequestException);
      expect(mockTransactionManager.remove).not.toHaveBeenCalled();
    });

    it('ném BadRequestException nếu fallbackCode trùng với code đang xoá', async () => {
      mockStatusRepo.findOne.mockResolvedValue({
        id: 2,
        code: 'callback_later',
        name: 'Gọi lại sau',
        isSystem: false,
      });
      mockCustomerRepo.count.mockResolvedValue(3);

      await expect(service.remove(2, 'callback_later')).rejects.toThrow(
        BadRequestException,
      );
      expect(mockTransactionManager.remove).not.toHaveBeenCalled();
    });

    it('ném BadRequestException nếu fallbackCode không tồn tại', async () => {
      mockStatusRepo.findOne
        .mockResolvedValueOnce({
          id: 2,
          code: 'callback_later',
          name: 'Gọi lại sau',
          isSystem: false,
        }) // findOne(id)
        .mockResolvedValueOnce(null); // tìm fallback theo code
      mockCustomerRepo.count.mockResolvedValue(3);

      await expect(service.remove(2, 'khong_ton_tai')).rejects.toThrow(
        BadRequestException,
      );
      expect(mockTransactionManager.remove).not.toHaveBeenCalled();
    });

    it('xoá thành công khi trạng thái tuỳ chỉnh KHÔNG có customer nào dùng (không cần fallback)', async () => {
      const status = {
        id: 2,
        code: 'callback_later',
        name: 'Gọi lại sau',
        isSystem: false,
      };
      mockStatusRepo.findOne.mockResolvedValue(status);
      mockCustomerRepo.count.mockResolvedValue(0);

      const result = await service.remove(2);

      expect(mockCustomerRepo.count).toHaveBeenCalledWith({
        where: { status: 'callback_later' },
        withDeleted: true,
      });
      expect(mockTransactionManager.update).not.toHaveBeenCalled();
      expect(mockTransactionManager.remove).toHaveBeenCalledWith(
        CustomerStatus,
        status,
      );
      expect(result).toEqual({ deleted: true, reassignedCount: 0 });
    });

    it('chuyển customer sang fallbackCode rồi xoá khi đang có customer dùng', async () => {
      const status = {
        id: 2,
        code: 'callback_later',
        name: 'Gọi lại sau',
        isSystem: false,
      };
      const fallbackStatus = {
        id: 5,
        code: 'pending',
        name: 'Chờ xử lý',
        isSystem: true,
      };
      mockStatusRepo.findOne
        .mockResolvedValueOnce(status) // findOne(id)
        .mockResolvedValueOnce(fallbackStatus); // tìm fallback theo code
      mockCustomerRepo.count.mockResolvedValue(3);

      const result = await service.remove(2, 'pending');

      expect(mockTransactionManager.update).toHaveBeenCalledWith(
        Customer,
        { status: 'callback_later' },
        { status: 'pending' },
      );
      expect(mockTransactionManager.remove).toHaveBeenCalledWith(
        CustomerStatus,
        status,
      );
      expect(result).toEqual({ deleted: true, reassignedCount: 3 });
    });

    it('[ST-2] KH trong Thùng rác vẫn tính là đang dùng: bắt chọn fallback (tránh KH khôi phục mang mã trạng thái mồ côi)', async () => {
      mockStatusRepo.findOne.mockResolvedValue({
        id: 2,
        code: 'callback_later',
        name: 'Gọi lại sau',
        isSystem: false,
      });
      mockCustomerRepo.count.mockResolvedValueOnce(2).mockResolvedValueOnce(2); // tổng (gồm xoá mềm) / trong Thùng rác

      await expect(service.remove(2)).rejects.toThrow(
        /gồm 2 khách trong Thùng rác/,
      );
      expect(mockCustomerRepo.count).toHaveBeenNthCalledWith(1, {
        where: { status: 'callback_later' },
        withDeleted: true,
      });
      expect(mockTransactionManager.remove).not.toHaveBeenCalled();
    });

    it('ném NotFoundException nếu id không tồn tại', async () => {
      mockStatusRepo.findOne.mockResolvedValue(null);

      await expect(service.remove(999)).rejects.toThrow(NotFoundException);
    });

    it('[B2-04] fallback bị Admin khác xoá song song (sau bước kiểm tra) -> từ chối, KHÔNG chuyển KH sang mã mồ côi', async () => {
      const status = {
        id: 2,
        code: 'callback_later',
        name: 'Gọi lại sau',
        isSystem: false,
      };
      const fallbackStatus = {
        id: 5,
        code: 'hen_goi',
        name: 'Hẹn gọi',
        isSystem: false,
      };
      mockStatusRepo.findOne
        .mockResolvedValueOnce(status)
        .mockResolvedValueOnce(fallbackStatus);
      mockCustomerRepo.count.mockResolvedValue(3);
      // Trong transaction: khoá FOR UPDATE chỉ còn thấy status đang xoá, fallback đã bị xoá.
      mockTransactionManager.find.mockResolvedValue([{ id: 2 }]);

      await expect(service.remove(2, 'hen_goi')).rejects.toThrow(
        BadRequestException,
      );
      expect(mockTransactionManager.find).toHaveBeenCalledWith(
        CustomerStatus,
        expect.objectContaining({ lock: { mode: 'pessimistic_write' } }),
      );
      expect(mockTransactionManager.update).not.toHaveBeenCalled();
      expect(mockTransactionManager.remove).not.toHaveBeenCalled();
    });

    it('[B2-04] có KH được gán trạng thái này SAU bước đếm (không fallback) -> đếm lại trong transaction và chặn xoá', async () => {
      mockStatusRepo.findOne.mockResolvedValue({
        id: 2,
        code: 'callback_later',
        name: 'Gọi lại sau',
        isSystem: false,
      });
      mockCustomerRepo.count.mockResolvedValue(0); // lúc kiểm tra: chưa ai dùng
      mockTransactionManager.count.mockResolvedValue(1); // trong transaction: đã có 1 KH vừa được gán

      await expect(service.remove(2)).rejects.toThrow(BadRequestException);
      expect(mockTransactionManager.count).toHaveBeenCalledWith(
        Customer,
        expect.objectContaining({
          where: { status: 'callback_later' },
          withDeleted: true,
          lock: { mode: 'pessimistic_read' },
        }),
      );
      expect(mockTransactionManager.remove).not.toHaveBeenCalled();
    });

    it('[B2-04] reassignedCount = số dòng UPDATE thực tế (gồm KH vừa được gán thêm sau bước đếm)', async () => {
      const status = {
        id: 2,
        code: 'callback_later',
        name: 'Gọi lại sau',
        isSystem: false,
      };
      mockStatusRepo.findOne
        .mockResolvedValueOnce(status)
        .mockResolvedValueOnce({
          id: 5,
          code: 'pending',
          name: 'Chờ',
          isSystem: true,
        });
      mockCustomerRepo.count.mockResolvedValue(3);
      mockTransactionManager.update.mockResolvedValue({ affected: 4 });

      const result = await service.remove(2, 'pending');

      expect(result).toEqual({ deleted: true, reassignedCount: 4 });
    });

    it('[B2-05] 2 lần bấm Xoá đồng thời: lần sau khoá được nhưng status đã biến mất -> 404, không remove lần 2', async () => {
      mockStatusRepo.findOne.mockResolvedValue({
        id: 2,
        code: 'callback_later',
        name: 'Gọi lại sau',
        isSystem: false,
      });
      mockCustomerRepo.count.mockResolvedValue(0);
      mockTransactionManager.find.mockResolvedValue([]);

      await expect(service.remove(2)).rejects.toThrow(NotFoundException);
      expect(mockTransactionManager.remove).not.toHaveBeenCalled();
    });
  });
});
