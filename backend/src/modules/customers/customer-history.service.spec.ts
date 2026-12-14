/**
 * Tab "Lịch sử cập nhật" (Chi tiết khách hàng) - CH-* (AZ-Workbase Skills/CUSTOMER_HISTORY.md).
 */
import { ForbiddenException } from '@nestjs/common';
import { Brackets } from 'typeorm';
import { CustomerHistoryService, stripHiddenSnapshot } from './customer-history.service';
import { CustomerNotFoundException } from './exceptions/customer.exceptions';

function fakeQb(result: { many?: [any[], number]; raw?: any[]; one?: any } = {}) {
  const calls: Array<[string, any[]]> = [];
  const qb: any = new Proxy(
    {},
    {
      get(_t, prop: string) {
        if (prop === 'getManyAndCount') return async () => result.many ?? [[], 0];
        if (prop === 'getRawMany') return async () => result.raw ?? [];
        if (prop === 'getOne') return async () => result.one;
        if (prop === 'calls') return calls;
        if (prop === 'then') return undefined;
        return (...args: any[]) => {
          calls.push([prop, args]);
          return qb;
        };
      },
    },
  );
  return qb;
}

const sql = (qb: any) => JSON.stringify(qb.calls);

describe('CustomerHistoryService', () => {
  const caller = { id: 3, role: 'employee', departmentId: 1, positionId: 5 };
  let listQb: any;
  let perfQb: any;
  let actQb: any;
  let customerQb: any;
  let auditRepo: any;
  let customersRepo: any;
  let auditService: any;
  let ui: any;
  let service: CustomerHistoryService;

  const build = (hidden: string[] = [], hasColumn = true, customerFound = true) => {
    listQb = fakeQb({
      many: [
        [
          {
            id: 9,
            action: 'UPDATE_CUSTOMER',
            entityType: 'customer',
            entityId: 20,
            createdAt: new Date('2026-12-14T08:00:00Z'),
            oldData: { status: 'new', salesUser: { id: 2, name: 'A' }, closedDate: null },
            newData: { status: 'closed', salesUser: { id: 3, name: 'B' }, closedDate: '2026-12-14' },
            user: { id: 1, name: 'Admin', deletedAt: null },
          },
          {
            id: 8,
            action: 'DELETE_NOTE',
            entityType: 'customer_note',
            entityId: 4,
            createdAt: new Date('2026-12-14T07:00:00Z'),
            oldData: { note: 'x' },
            newData: null,
            user: null,
          },
        ],
        2,
      ],
    });
    perfQb = fakeQb({ raw: [{ id: 1, name: 'Admin', count: '2' }, { id: null, name: null, count: '1' }] });
    actQb = fakeQb({ raw: [{ action: 'UPDATE_CUSTOMER', count: '1' }] });
    const queue = [listQb, perfQb, actQb];
    auditRepo = { createQueryBuilder: jest.fn(() => queue.shift()) };
    customerQb = fakeQb({ one: customerFound ? { id: 20 } : undefined });
    customersRepo = { createQueryBuilder: jest.fn(() => customerQb) };
    auditService = { hasCustomerIdColumn: jest.fn().mockResolvedValue(hasColumn) };
    ui = { getHiddenElementKeys: jest.fn().mockResolvedValue(new Set(hidden)) };
    service = new CustomerHistoryService(auditRepo, customersRepo, auditService, ui);
  };

  it('CH-01: có cột customer_id -> lọc 1 điều kiện theo khách, mới nhất trước, trả người thực hiện + bộ lọc', async () => {
    build();
    const res = await service.getHistory(20, caller, 'own', { page: '1', limit: '10' });

    expect(sql(listQb)).toContain('log.customer_id = :customerId');
    expect(sql(listQb)).toContain('["orderBy",["log.createdAt","DESC"]]');
    expect(res.total).toBe(2);
    expect(res.data[0]).toMatchObject({ action: 'UPDATE_CUSTOMER', user: { id: 1, name: 'Admin', deleted: false } });
    expect(res.data[1].user).toBeNull();
    expect(res.performers).toEqual([{ id: 1, name: 'Admin', count: 2 }]);
    expect(res.actions).toEqual([{ action: 'UPDATE_CUSTOMER', count: 1 }]);
  });

  it('CH-02: CHƯA chạy migration -> JOIN dự phòng qua ghi chú / nạp / rút / chia data còn tồn tại', async () => {
    build([], false);
    await service.getHistory(20, caller, 'own', {});
    const where = listQb.calls.find((c: any[]) => c[0] === 'where');
    expect(where[1][0]).toBeInstanceOf(Brackets);
    expect(sql(listQb)).not.toContain('log.customer_id');
    expect(auditRepo.createQueryBuilder).toHaveBeenCalledTimes(3);
  });

  it('CH-03: khách ngoài phạm vi xem -> 404 như Chi tiết khách hàng, không đọc audit log', async () => {
    build([], true, false);
    await expect(service.getHistory(20, caller, 'own', {})).rejects.toBeInstanceOf(CustomerNotFoundException);
    expect(auditRepo.createQueryBuilder).not.toHaveBeenCalled();
    expect(sql(customerQb)).toContain('customer.deletedAt IS NULL');
  });

  it('CH-04: Admin ẩn tab:history -> 403', async () => {
    build(['tab:history']);
    await expect(service.getHistory(20, caller, 'own', {})).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('CH-05: tab nạp / rút / chia data / nhóm bị ẩn -> loại hẳn nhóm log đó (không lộ số tiền, người được chia)', async () => {
    build(['tab:deposits', 'tab:withdrawals', 'tab:assignments', 'tab:groups']);
    await service.getHistory(20, caller, 'own', {});
    for (const qb of [listQb, perfQb, actQb]) {
      const q = sql(qb);
      expect(q).toContain('"hiddenEntityTypes":["deposit","withdrawal","customer_assignment"]');
      expect(q).toContain('"hiddenActions":["ASSIGN_CUSTOMER","SET_CUSTOMER_GROUP_MEMBERSHIP"]');
    }
  });

  it('CH-06: field bị ẩn (Sales phụ trách, Ngày chốt...) bị bỏ khỏi dữ liệu trước / sau của log khách', async () => {
    build(['field:sales_assignment', 'field:closed_date']);
    const res = await service.getHistory(20, caller, 'own', {});
    expect(res.data[0].oldData).toEqual({ status: 'new' });
    expect(res.data[0].newData).toEqual({ status: 'closed' });
    expect(res.data[1].oldData).toEqual({ note: 'x' });
  });

  it('CH-07: page / limit / userId / action rác không làm hỏng truy vấn; limit tối đa 50', async () => {
    build();
    const res = await service.getHistory(20, caller, 'own', { page: '-2', limit: '9999', userId: 'abc', action: "X';--" });
    expect(res.page).toBe(1);
    expect(res.limit).toBe(50);
    expect(sql(listQb)).not.toContain('filterUserId');
    expect(sql(listQb)).not.toContain('filterAction');

    build();
    await service.getHistory(20, caller, 'own', { userId: '7', action: 'DELETE_NOTE' });
    expect(sql(listQb)).toContain('"filterUserId":7');
    expect(sql(listQb)).toContain('"filterAction":"DELETE_NOTE"');
  });

  it('stripHiddenSnapshot không sửa object gốc', () => {
    const snap = { salesUser: { id: 1 }, name: 'A' };
    expect(stripHiddenSnapshot(snap, new Set(['field:sales_assignment']))).toEqual({ name: 'A' });
    expect(snap).toEqual({ salesUser: { id: 1 }, name: 'A' });
  });
});
