import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { AuditService, resolveAuditCustomerId } from './audit.service';
import { AuditLog } from '../../database/entities/audit-log.entity';
import { Setting } from '../../database/entities/setting.entity';

/**
 * ⚠️ Chỉ test `getLogs()` (query filter logic) - phần còn lại (`logAction`,
 * cleanup, settings) là CRUD đơn giản qua repository, chưa cần spec riêng
 * (khớp baseline trước khi sửa - module `audit` trước đây CHƯA có spec).
 *
 * Bối cảnh sửa: tách "Người thực hiện" (lọc chính xác qua `userId`, FE dùng
 * dropdown chọn User) khỏi "Tên khách hàng" (`customerSearch`, chỉ khớp
 * `customer.name` - KHÔNG còn OR với `user.name` như hành vi cũ).
 */
describe('AuditService.getLogs', () => {
  let service: AuditService;

  function makeFakeQb() {
    const andWhereCalls: Array<{ sql: string; params?: any }> = [];
    const qb: any = {
      select: jest.fn().mockReturnThis(),
      leftJoinAndSelect: jest.fn().mockReturnThis(),
      leftJoinAndMapOne: jest.fn().mockReturnThis(),
      orderBy: jest.fn().mockReturnThis(),
      andWhere: jest.fn((sql: string, params?: any) => {
        andWhereCalls.push({ sql, params });
        return qb;
      }),
      skip: jest.fn().mockReturnThis(),
      offset: jest.fn().mockReturnThis(),
      take: jest.fn().mockReturnThis(),
      limit: jest.fn().mockReturnThis(),
      getManyAndCount: jest.fn().mockResolvedValue([[], 0]),
    };
    return { qb, andWhereCalls };
  }

  const mockAuditLogRepo = { createQueryBuilder: jest.fn() };
  const mockSettingRepo = {};

  beforeEach(async () => {
    jest.clearAllMocks();
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AuditService,
        { provide: getRepositoryToken(AuditLog), useValue: mockAuditLogRepo },
        { provide: getRepositoryToken(Setting), useValue: mockSettingRepo },
      ],
    }).compile();

    service = module.get<AuditService>(AuditService);
  });

  it('userId: lọc CHÍNH XÁC theo log.userId (dropdown FE gửi ID, không phải tên)', async () => {
    const { qb, andWhereCalls } = makeFakeQb();
    mockAuditLogRepo.createQueryBuilder.mockReturnValue(qb);

    await service.getLogs({ page: 1, limit: 20, userId: 7 });

    const userIdCall = andWhereCalls.find((c) => c.sql.includes('log.userId ='));
    expect(userIdCall).toBeDefined();
    expect(userIdCall?.params).toEqual({ userId: 7 });
    // KHÔNG được có điều kiện nào động tới user.name/customer.name khi chỉ lọc userId.
    expect(andWhereCalls.some((c) => c.sql.includes('.name LIKE'))).toBe(false);
  });

  it('customerSearch: CHỈ khớp customer.name, KHÔNG còn OR với user.name (khác hành vi `search` cũ)', async () => {
    const { qb, andWhereCalls } = makeFakeQb();
    mockAuditLogRepo.createQueryBuilder.mockReturnValue(qb);

    await service.getLogs({ page: 1, limit: 20, customerSearch: 'Nguyen Van A' });

    const searchCall = andWhereCalls.find((c) => c.sql.includes('LIKE'));
    expect(searchCall).toBeDefined();
    expect(searchCall?.sql).toBe('customer.name LIKE :customerSearch');
    expect(searchCall?.sql).not.toContain('user.name');
    expect(searchCall?.params).toEqual({ customerSearch: '%Nguyen Van A%' });
  });

  it('kết hợp userId (người thực hiện) + customerSearch (tên khách hàng) cùng lúc -> 2 điều kiện AND độc lập', async () => {
    const { qb, andWhereCalls } = makeFakeQb();
    mockAuditLogRepo.createQueryBuilder.mockReturnValue(qb);

    await service.getLogs({ page: 1, limit: 20, userId: 3, customerSearch: 'Tran Thi B' });

    expect(andWhereCalls.some((c) => c.sql.includes('log.userId ='))).toBe(true);
    expect(andWhereCalls.some((c) => c.sql === 'customer.name LIKE :customerSearch')).toBe(true);
  });

  it('không truyền filter nào ngoài page/limit -> không có andWhere nào được gọi', async () => {
    const { qb, andWhereCalls } = makeFakeQb();
    mockAuditLogRepo.createQueryBuilder.mockReturnValue(qb);

    await service.getLogs({ page: 1, limit: 20 });

    expect(andWhereCalls).toHaveLength(0);
  });

  it('action + entityType + excludeEntityType + khoảng ngày vẫn hoạt động đúng như cũ (không regress)', async () => {
    const { qb, andWhereCalls } = makeFakeQb();
    mockAuditLogRepo.createQueryBuilder.mockReturnValue(qb);

    await service.getLogs({
      page: 1,
      limit: 20,
      action: 'CREATE_LINK_GROUP',
      excludeEntityType: 'auth',
      fromDate: '2026-09-01T00:00:00.000Z',
      toDate: '2026-09-21T00:00:00.000Z',
    });

    expect(andWhereCalls.some((c) => c.sql === 'log.action = :action' && c.params.action === 'CREATE_LINK_GROUP')).toBe(true);
    expect(andWhereCalls.some((c) => c.sql === 'log.entityType != :excludeEntityType')).toBe(true);
    expect(andWhereCalls.some((c) => c.sql === 'log.createdAt >= :fromDate')).toBe(true);
    expect(andWhereCalls.some((c) => c.sql === 'log.createdAt < :toDate')).toBe(true);
  });
});
/**
 * PLAN_CPU_OPTIMIZATION_ROUND2 Mục 11A: `logAction` ghi 1 câu INSERT (QueryBuilder `insert().updateEntity(false)`)
 * thay vì `create()+save()` (4 câu: START TRANSACTION/INSERT/SELECT/COMMIT, đo trên MariaDB 10.11).
 */
describe('AuditService.logAction', () => {
  let service: AuditService;
  const chain: any = {};
  const repo: any = { createQueryBuilder: jest.fn(), save: jest.fn(), create: jest.fn(), insert: jest.fn() };

  beforeEach(async () => {
    jest.clearAllMocks();
    chain.insert = jest.fn().mockReturnValue(chain);
    chain.into = jest.fn().mockReturnValue(chain);
    chain.values = jest.fn().mockReturnValue(chain);
    chain.updateEntity = jest.fn().mockReturnValue(chain);
    chain.execute = jest.fn().mockResolvedValue({});
    repo.createQueryBuilder.mockReturnValue(chain);
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AuditService,
        { provide: getRepositoryToken(AuditLog), useValue: repo },
        { provide: getRepositoryToken(Setting), useValue: {} },
      ],
    }).compile();
    service = module.get<AuditService>(AuditService);
  });

  it('INSERT đúng các trường, bỏ SELECT đọc lại (updateEntity(false)), KHÔNG gọi save/create', async () => {
    await service.logAction(3, 'UPDATE_CUSTOMER', 'customer', 9, { a: 1 }, { a: 2 }, '1.2.3.4', 'UA');

    expect(chain.into).toHaveBeenCalledWith(AuditLog);
    expect(chain.values).toHaveBeenCalledWith({
      userId: 3,
      action: 'UPDATE_CUSTOMER',
      entityType: 'customer',
      entityId: 9,
      oldData: { a: 1 },
      newData: { a: 2 },
      ipAddress: '1.2.3.4',
      userAgent: 'UA',
    });
    expect(chain.updateEntity).toHaveBeenCalledWith(false);
    expect(chain.execute).toHaveBeenCalledTimes(1);
    expect(repo.save).not.toHaveBeenCalled();
    expect(repo.create).not.toHaveBeenCalled();
  });

  it('hành vi lỗi KHÔNG đổi: lỗi DB vẫn được throw', async () => {
    chain.execute.mockRejectedValue(new Error('db down'));
    await expect(service.logAction(1, 'X', 'user', 1)).rejects.toThrow('db down');
  });

  // ── CH-LOG-*: tab "Lịch sử cập nhật" - gắn customer_id cho log thuộc 1 khách ──
  it('CH-LOG-01: đã có cột customer_id -> log khách ghi 1 câu INSERT kèm customer_id = entityId', async () => {
    repo.query = jest.fn().mockResolvedValueOnce([{ 1: 1 }]).mockResolvedValue({});
    await service.logAction(3, 'UPDATE_CUSTOMER', 'customer', 9, { a: 1 }, { a: 2 });
    const [sqlText, params] = repo.query.mock.calls[1];
    expect(sqlText).toContain('customer_id');
    expect(params).toEqual([3, 'UPDATE_CUSTOMER', 'customer', 9, '{"a":1}', '{"a":2}', null, null, 9]);
    expect(chain.execute).not.toHaveBeenCalled();
  });

  it('CH-LOG-02: log ghi chú / phiếu nạp truyền options.customerId (bản ghi con có thể đã xoá cứng)', async () => {
    repo.query = jest.fn().mockResolvedValueOnce([{ 1: 1 }]).mockResolvedValue({});
    await service.logAction(3, 'DELETE_NOTE', 'customer_note', 44, { note: 'x' }, null, undefined, undefined, { customerId: 20 });
    expect(repo.query.mock.calls[1][1]).toEqual([3, 'DELETE_NOTE', 'customer_note', 44, '{"note":"x"}', null, null, null, 20]);
  });

  it('CH-LOG-03: CHƯA chạy migration -> ghi như cũ (QueryBuilder, không cột customer_id), kiểm lại cột có cache', async () => {
    repo.query = jest.fn().mockResolvedValue([]);
    await service.logAction(3, 'UPDATE_CUSTOMER', 'customer', 9, null, null);
    await service.logAction(3, 'UPDATE_CUSTOMER', 'customer', 9, null, null);
    expect(chain.execute).toHaveBeenCalledTimes(2);
    expect(repo.query).toHaveBeenCalledTimes(1); // kết quả "chưa có cột" được cache
  });

  it('CH-LOG-04: log không thuộc khách nào (import hàng loạt entityId=0, user...) không đụng customer_id', async () => {
    repo.query = jest.fn();
    await service.logAction(3, 'IMPORT_CUSTOMERS', 'customer', 0, null, { count: 5 });
    await service.logAction(3, 'UPDATE_USER', 'user', 7, null, null);
    expect(repo.query).not.toHaveBeenCalled();
    expect(chain.execute).toHaveBeenCalledTimes(2);
  });
});

describe('resolveAuditCustomerId', () => {
  it('ưu tiên options.customerId, rồi entity customer, còn lại null', () => {
    expect(resolveAuditCustomerId('deposit', 5, { customerId: 20 })).toBe(20);
    expect(resolveAuditCustomerId('customer', 9)).toBe(9);
    expect(resolveAuditCustomerId('customer', 0)).toBeNull();
    expect(resolveAuditCustomerId('deposit', 5)).toBeNull();
    expect(resolveAuditCustomerId('deposit', 5, { customerId: null })).toBeNull();
  });
});

describe('AuditService.logSecurityEvent (PLAN P4.1)', () => {
  const makeSvc = () => {
    const values = jest.fn().mockReturnThis();
    const qb: any = { insert: jest.fn().mockReturnThis(), into: jest.fn().mockReturnThis(), values, updateEntity: jest.fn().mockReturnThis(), execute: jest.fn().mockResolvedValue(undefined) };
    const repo: any = { createQueryBuilder: jest.fn().mockReturnValue(qb) };
    const { AuditService } = require('./audit.service');
    return { svc: new AuditService(repo, {} as any), values };
  };

  it('userId null (email chưa tồn tại) -> ghi user_id NULL, entityType security, entityId 0', async () => {
    const { svc, values } = makeSvc();
    await svc.logSecurityEvent({ userId: null, action: 'LOGIN_UNKNOWN_EMAIL', ip: '1.2.3.4', userAgent: 'UA', detail: { email: 'Ghost@X.co' } });
    expect(values).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: null, action: 'LOGIN_UNKNOWN_EMAIL', entityType: 'security', entityId: 0,
        ipAddress: '1.2.3.4', userAgent: 'UA', newData: { email: 'ghost@x.co' },
      }),
    );
  });

  it('email không phải email (nghi mật khẩu) và khoá password/token KHÔNG được lưu', async () => {
    const { svc, values } = makeSvc();
    await svc.logSecurityEvent({ userId: 5, action: 'LOGIN_FAILED', detail: { email: 'MatKhauBiMat123', password: 'abc', token: 'x' } });
    const saved = values.mock.calls[0][0];
    expect(saved.entityId).toBe(5);
    expect(saved.newData).toEqual({ email: '[không phải email]' });
    expect(JSON.stringify(saved)).not.toContain('MatKhauBiMat123');
  });

  it('IP/UA quá dài bị cắt đúng độ dài cột', async () => {
    const { svc, values } = makeSvc();
    await svc.logSecurityEvent({ userId: 1, action: 'FORCE_LOGOUT', ip: 'a'.repeat(80), userAgent: 'u'.repeat(900) });
    const saved = values.mock.calls[0][0];
    expect(saved.ipAddress).toHaveLength(45);
    expect(saved.userAgent).toHaveLength(500);
  });
});
