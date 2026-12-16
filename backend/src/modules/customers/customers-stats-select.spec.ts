import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { CustomersService } from './customers.service';
import { PermissionsService } from '../permissions/permissions.service';
import { UiVisibilityService } from '../ui-visibility/ui-visibility.service';
import { Customer } from '../../database/entities/customer.entity';
import { CustomerNote } from '../../database/entities/customer-note.entity';
import { CustomerStatus } from '../../database/entities/customer-status.entity';
import { Deposit } from '../../database/entities/deposit.entity';
import { Withdrawal } from '../../database/entities/withdrawal.entity';
import { CustomerAssignment } from '../../database/entities/customer-assignment.entity';
import { CustomerGroupMembership } from '../../database/entities/customer-group-membership.entity';
import { AuditService } from '../audit/audit.service';
import { NotificationsService } from '../notifications/notifications.service';
import { UtmsService } from '../utms/utms.service';
import { BulkOperationsService } from '../bulk-operations/bulk-operations.service';
import { Role } from '../../common/enums/role.enum';

/**
 * 3 modal thống kê (Khách mới hôm nay / theo trạng thái / Nạp tiền) chỉ được select đúng cột FE đọc
 * (StatModals.tsx) - KHÔNG kéo cả entity Customer/User như trước. QueryBuilder giả ghi lại các lời gọi.
 */
type Calls = { select: any[][]; addSelect: any[][]; leftJoin: any[][]; leftJoinAndSelect: any[][]; limit: any[][]; where: any[][]; andWhere: any[][] };

function makeQb(calls: Calls) {
  const qb: any = {};
  const chain = (name: keyof Calls) =>
    jest.fn((...args: any[]) => {
      (calls[name] as any[]).push(args);
      return qb;
    });
  qb.select = chain('select');
  qb.addSelect = chain('addSelect');
  qb.leftJoin = chain('leftJoin');
  qb.innerJoin = chain('leftJoin'); // chỉ cần ghi lại quan hệ được join
  qb.leftJoinAndSelect = chain('leftJoinAndSelect');
  qb.limit = chain('limit');
  qb.where = chain('where');
  qb.andWhere = jest.fn((...args: any[]) => {
    (calls.andWhere as any[]).push(args);
    return qb;
  });
  qb.orderBy = jest.fn(() => qb);
  qb.addOrderBy = jest.fn(() => qb);
  qb.clone = jest.fn(() => qb);
  qb.getMany = jest.fn().mockResolvedValue([]);
  qb.getCount = jest.fn().mockResolvedValue(7);
  return qb;
}
const newCalls = (): Calls => ({ select: [], addSelect: [], leftJoin: [], leftJoinAndSelect: [], limit: [], where: [], andWhere: [] });

describe('CustomersService - cột select của 3 modal thống kê', () => {
  let service: CustomersService;
  let customerQbs: Calls[];
  let depositQbs: Calls[];

  beforeEach(async () => {
    customerQbs = [];
    depositQbs = [];
    const customerRepo = {
      createQueryBuilder: jest.fn(() => {
        const c = newCalls();
        customerQbs.push(c);
        return makeQb(c);
      }),
    };
    const depositRepo = {
      createQueryBuilder: jest.fn(() => {
        const c = newCalls();
        depositQbs.push(c);
        return makeQb(c);
      }),
    };
    const moduleRef = await Test.createTestingModule({
      providers: [
        CustomersService,
        { provide: getRepositoryToken(Customer), useValue: customerRepo },
        { provide: getRepositoryToken(CustomerNote), useValue: {} },
        { provide: getRepositoryToken(Deposit), useValue: depositRepo },
        { provide: getRepositoryToken(Withdrawal), useValue: { createQueryBuilder: jest.fn() } },
        { provide: getRepositoryToken(CustomerAssignment), useValue: {} },
        { provide: getRepositoryToken(CustomerGroupMembership), useValue: {} },
        { provide: getRepositoryToken(CustomerStatus), useValue: {} },
        { provide: AuditService, useValue: {} },
        { provide: PermissionsService, useValue: {} },
        { provide: UiVisibilityService, useValue: {} },
        { provide: NotificationsService, useValue: {} },
        { provide: UtmsService, useValue: {} },
        { provide: BulkOperationsService, useValue: {} },
      ],
    }).compile();
    service = moduleRef.get(CustomersService);
  });

  const CUSTOMER_COLS = ['customer.id', 'customer.name', 'customer.phone', 'customer.status', 'customer.createdAt', 'customer.updatedAt'];
  const userCols = (a: string) => [`${a}.id`, `${a}.name`, `${a}.email`, `${a}.role`];
  const selected = (c: Calls) => c.addSelect.map((a) => a[0]);

  it('getStatsToday: chỉ cột cần thiết, join salesUser/createdBy/updatedBy KHÔNG kéo cả entity, giữ limit 500/50', async () => {
    await service.getStatsToday(1, Role.ADMIN);

    expect(customerQbs).toHaveLength(2); // todayQuery + historyQuery
    for (const c of customerQbs) {
      expect(c.leftJoinAndSelect).toHaveLength(0);
      expect(c.select[0][0]).toEqual(CUSTOMER_COLS);
      expect(c.leftJoin.map((a) => a[1])).toEqual(['salesUser', 'createdBy', 'updatedBy']);
      expect(selected(c)).toEqual([userCols('salesUser'), userCols('createdBy'), userCols('updatedBy')]);
    }
    expect(customerQbs.flatMap((c) => c.limit.map((a) => a[0])).sort()).toEqual([50, 500]);
  });

  it('getStatsByStatus: chỉ cột cần thiết, KHÔNG join updatedBy (giữ hành vi cũ), giữ limit 1000', async () => {
    await service.getStatsByStatus(1, Role.ADMIN);

    expect(customerQbs).toHaveLength(2); // closed + notClosed
    for (const c of customerQbs) {
      expect(c.leftJoinAndSelect).toHaveLength(0);
      expect(c.select[0][0]).toEqual(CUSTOMER_COLS);
      expect(c.leftJoin.map((a) => a[1])).toEqual(['salesUser', 'createdBy']);
      expect(selected(c)).toEqual([userCols('salesUser'), userCols('createdBy')]);
      expect(c.limit.map((a) => a[0])).toEqual([1000]);
    }
  });

  // ── STATS-SYNC-01: Modal "Khách mới" / "Chốt thành công" theo KỲ đang xem (khớp số trên thẻ) ──
  const W = { from: '2026-12-01', to: '2026-12-31' };
  const conds = (c: Calls) => c.andWhere.map((a) => [a[0], a[1]]);

  it('STATS-SYNC-01 getStatsToday(kỳ): Khách mới = Ngày nhập trong kỳ (như "Nhập mới"), trước kỳ = 50 gần nhất, trả tổng thật', async () => {
    const res = await service.getStatsToday(1, Role.ADMIN, null, W);

    expect(customerQbs).toHaveLength(2);
    expect(conds(customerQbs[0])).toContainEqual(['customer.inputDate BETWEEN :winFrom AND :winTo', { winFrom: W.from, winTo: W.to }]);
    expect(conds(customerQbs[1])).toContainEqual(['customer.inputDate < :winFrom', { winFrom: W.from }]);
    expect(JSON.stringify(conds(customerQbs[0]))).not.toContain('CURDATE');
    expect(customerQbs.flatMap((c) => c.limit.map((a) => a[0])).sort((a, b) => a - b)).toEqual([50, 1000]);
    expect(res).toEqual({ todayList: [], todayTotal: 7, historyList: [] });
  });

  it('STATS-SYNC-01 getStatsByStatus(kỳ): Đã chốt theo Ngày chốt trong kỳ; Chưa chốt = nhập trong kỳ chưa chốt; trả tổng', async () => {
    const res = await service.getStatsByStatus(1, Role.ADMIN, null, W);

    const [closed, notClosed] = customerQbs;
    expect(conds(closed)).toContainEqual(['customer.closedDate BETWEEN :winFrom AND :winTo', { winFrom: W.from, winTo: W.to }]);
    expect(conds(notClosed)).toContainEqual(['customer.inputDate BETWEEN :winFrom AND :winTo', { winFrom: W.from, winTo: W.to }]);
    expect(res).toEqual({ closed: [], notClosed: [], closedTotal: 7, notClosedTotal: 7 });
  });

  it('STATS-SYNC-01: không truyền kỳ -> hành vi cũ (không thêm điều kiện ngày, không trả tổng)', async () => {
    const res = await service.getStatsByStatus(1, Role.ADMIN);
    expect(JSON.stringify(customerQbs.map(conds))).not.toContain('winFrom');
    expect(res).toEqual({ closed: [], notClosed: [] });
  });

  it('getAllDepositsStats: chỉ cột cần thiết của deposit/customer/createdBy/salesUser, giữ điều kiện xoá mềm + limit 1000', async () => {
    await service.getAllDepositsStats(1, Role.ADMIN);

    expect(depositQbs).toHaveLength(1);
    const c = depositQbs[0];
    expect(c.leftJoinAndSelect).toHaveLength(0);
    expect(c.select[0][0]).toEqual([
      'deposit.id', 'deposit.amount', 'deposit.depositDate', 'deposit.broker', 'deposit.note', 'deposit.createdAt',
    ]);
    expect(c.leftJoin.map((a) => [a[0], a[1]])).toEqual([
      ['deposit.customer', 'customer'],
      ['deposit.createdBy', 'createdBy'],
      ['customer.salesUser', 'salesUser'],
    ]);
    expect(selected(c)).toEqual([['customer.id', 'customer.name'], userCols('createdBy'), userCols('salesUser')]);
    expect(c.where[0][0]).toBe('customer.deletedAt IS NULL');
    expect(c.limit.map((a) => a[0])).toEqual([1000]);
  });
});
