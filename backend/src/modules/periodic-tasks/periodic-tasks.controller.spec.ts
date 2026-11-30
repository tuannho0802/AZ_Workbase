import { NotFoundException } from '@nestjs/common';
import { PeriodicTasksController } from './periodic-tasks.controller';

/**
 * [PERF] `findAll()` chạy 3 bước đính (checklistProgress / secondaryAssignees / customerCount) SONG SONG rồi gộp 1 lần.
 * Test khoá hành vi gộp: đủ field, đúng thứ tự dòng, và `customerCount` VẮNG hẳn khi người xem không có `customers.view`.
 * Controller dựng thẳng bằng mock (không cần Nest TestingModule - guard/decorator không liên quan).
 */
describe('PeriodicTasksController.findAll (gộp 3 bước đính song song)', () => {
  const user = { id: 1, role: 'employee' };
  const rows = [
    { id: 1, title: 'A' },
    { id: 2, title: 'B' },
  ];

  const build = (customerCountImpl: (tasks: any[], u: any) => Promise<any[]>) => {
    const tasksService = { findAll: jest.fn().mockResolvedValue({ data: rows, total: 2, page: 1, limit: 20, totalPages: 1 }) };
    const checklist = {
      attachChecklistProgressToList: jest.fn(async (t: any[]) =>
        t.map((x) => ({ ...x, checklistProgress: { done: x.id, total: 10 } })),
      ),
    };
    const secondary = {
      attachSecondaryAssigneesToList: jest.fn(async (t: any[]) =>
        t.map((x) => ({ ...x, secondaryAssignees: [{ id: 9, name: `S${x.id}` }] })),
      ),
    };
    const customers = { attachCustomerCountToList: jest.fn(customerCountImpl) };
    const controller = new PeriodicTasksController(
      tasksService as any,
      {} as any,
      customers as any,
      secondary as any,
      checklist as any,
      {} as any,
      {} as any,
    );
    return { controller, tasksService, checklist, secondary, customers };
  };

  it('gộp đủ checklistProgress + secondaryAssignees + customerCount, giữ nguyên thứ tự và metadata phân trang', async () => {
    const { controller, checklist, secondary, customers } = build(async (t) =>
      t.map((x) => ({ ...x, customerCount: x.id * 3 })),
    );

    const res = await controller.findAll(user, {} as any, 'own');

    expect(res).toMatchObject({ total: 2, page: 1, limit: 20, totalPages: 1 });
    expect(res.data).toEqual([
      { id: 1, title: 'A', checklistProgress: { done: 1, total: 10 }, secondaryAssignees: [{ id: 9, name: 'S1' }], customerCount: 3 },
      { id: 2, title: 'B', checklistProgress: { done: 2, total: 10 }, secondaryAssignees: [{ id: 9, name: 'S2' }], customerCount: 6 },
    ]);
    // cả 3 bước đều nhận danh sách GỐC (không phụ thuộc kết quả của nhau)
    expect(checklist.attachChecklistProgressToList).toHaveBeenCalledWith(rows, user.id, user.role, 'own');
    expect(secondary.attachSecondaryAssigneesToList).toHaveBeenCalledWith(rows);
    expect(customers.attachCustomerCountToList).toHaveBeenCalledWith(rows, user);
  });

  it('không có quyền customers.view -> KHÔNG có key customerCount (không phải 0)', async () => {
    const { controller } = build(async (t) => t); // đúng hành vi thật: trả nguyên danh sách

    const res = await controller.findAll(user, {} as any, 'own');

    for (const row of res.data) {
      expect(row).not.toHaveProperty('customerCount');
      expect(row).toHaveProperty('checklistProgress');
      expect(row).toHaveProperty('secondaryAssignees');
    }
  });

  it('danh sách rỗng -> data rỗng, không lỗi', async () => {
    const { controller, tasksService } = build(async () => []);
    tasksService.findAll.mockResolvedValue({ data: [], total: 0, page: 1, limit: 20, totalPages: 0 });
    (controller as any).periodicTaskChecklistItemsService.attachChecklistProgressToList.mockResolvedValue([]);
    (controller as any).periodicTaskSecondaryAssigneesService.attachSecondaryAssigneesToList.mockResolvedValue([]);

    const res = await controller.findAll(user, {} as any, 'own');
    expect(res.data).toEqual([]);
  });
});

/**
 * [PERF 14B-1] `GET /:id/audit-logs` chỉ dùng cổng gác NHẸ `assertCanView()` (không `findOne()` 5 join + 3 User đầy đủ).
 * Task ngoài phạm vi vẫn 404 và KHÔNG chạm bảng audit.
 */
describe('PeriodicTasksController.getAuditLogs (cổng gác nhẹ)', () => {
  const user = { id: 1, role: 'employee' };

  const build = (assertImpl: () => Promise<void>) => {
    const tasksService = { assertCanView: jest.fn(assertImpl), findOne: jest.fn() };
    const audit = { getLogsForTask: jest.fn().mockResolvedValue({ data: [], total: 0 }) };
    const controller = new PeriodicTasksController(
      tasksService as any, {} as any, {} as any, {} as any, {} as any, audit as any, {} as any,
    );
    return { controller, tasksService, audit };
  };

  it('trong phạm vi: gọi 1 lần assertCanView, KHÔNG gọi findOne, rồi trả log', async () => {
    const { controller, tasksService, audit } = build(async () => undefined);
    const filters = { page: 1, limit: 20 } as any;
    const res = await controller.getAuditLogs(7, filters, user, 'own');
    expect(tasksService.assertCanView).toHaveBeenCalledTimes(1);
    expect(tasksService.assertCanView).toHaveBeenCalledWith(7, user.id, user.role, 'own');
    expect(tasksService.findOne).not.toHaveBeenCalled();
    expect(audit.getLogsForTask).toHaveBeenCalledWith(7, filters);
    expect(res).toEqual({ data: [], total: 0 });
  });

  it('ngoài phạm vi: 404 lan ra và KHÔNG truy vấn bảng audit', async () => {
    const { controller, audit } = build(async () => { throw new NotFoundException('x'); });
    await expect(controller.getAuditLogs(7, {} as any, user, 'own')).rejects.toBeInstanceOf(NotFoundException);
    expect(audit.getLogsForTask).not.toHaveBeenCalled();
  });
});

/** Modal Liên kết hiện Phụ trách chính/phụ của Task cha/con -> /children và /parents phải đính `secondaryAssignees`. */
describe('PeriodicTasksController.getChildren / getParents (đính secondaryAssignees)', () => {
  const user = { id: 1, role: 'employee' };
  const build = () => {
    const links = {
      getChildren: jest.fn().mockResolvedValue([{ id: 5, title: 'Con' }]),
      getParents: jest.fn().mockResolvedValue([{ id: 7, title: 'Cha' }]),
    };
    const secondary = {
      attachSecondaryAssigneesToList: jest.fn(async (t: any[]) => t.map((x) => ({ ...x, secondaryAssignees: [{ id: 9, name: 'Phụ' }] }))),
    };
    const controller = new PeriodicTasksController({} as any, links as any, {} as any, secondary as any, {} as any, {} as any, {} as any);
    return { controller, links, secondary };
  };

  it('getChildren: gọi service đúng tham số rồi đính phụ trách phụ cho từng Task con', async () => {
    const { controller, links, secondary } = build();
    const res = await controller.getChildren(3, user, 'own');
    expect(links.getChildren).toHaveBeenCalledWith(3, 1, 'employee', 'own');
    expect(secondary.attachSecondaryAssigneesToList).toHaveBeenCalledWith([{ id: 5, title: 'Con' }]);
    expect(res).toEqual([{ id: 5, title: 'Con', secondaryAssignees: [{ id: 9, name: 'Phụ' }] }]);
  });

  it('getParents: tương tự cho Task cha', async () => {
    const { controller, links } = build();
    const res = await controller.getParents(3, user, 'own');
    expect(links.getParents).toHaveBeenCalledWith(3, 1, 'employee', 'own');
    expect(res).toEqual([{ id: 7, title: 'Cha', secondaryAssignees: [{ id: 9, name: 'Phụ' }] }]);
  });
});
