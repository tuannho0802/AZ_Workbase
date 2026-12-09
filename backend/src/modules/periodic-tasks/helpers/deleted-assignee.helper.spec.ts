import { markDeletedAssignees } from './deleted-assignee.helper';

const mk = (over: Record<string, unknown>) => ({ primaryAssigneeId: 113, primaryAssignee: undefined, primaryAssigneeNameSnapshot: null, ...over }) as never;

describe('markDeletedAssignees', () => {
  it('User còn hoạt động: không đổi gì', () => {
    const t = mk({ primaryAssignee: { id: 5, name: 'A', deletedAt: null } }) as any;
    markDeletedAssignees(t);
    expect(t.primaryAssigneeDeleted).toBeUndefined();
    expect(t.primaryAssignee.name).toBe('A');
  });

  it('Xoá mềm: bật cờ, giữ tên, bỏ deletedAt khỏi JSON', () => {
    const t = mk({ primaryAssignee: { id: 113, name: 'Ngọc Anh', deletedAt: new Date() } }) as any;
    markDeletedAssignees(t);
    expect(t.primaryAssigneeDeleted).toBe(true);
    expect(t.primaryAssignee.name).toBe('Ngọc Anh');
    expect('deletedAt' in t.primaryAssignee).toBe(false);
  });

  it('Xoá cứng: dựng primaryAssignee từ snapshot', () => {
    const t = mk({ primaryAssigneeNameSnapshot: 'Ngọc Anh' }) as any;
    markDeletedAssignees(t);
    expect(t.primaryAssigneeDeleted).toBe(true);
    expect(t.primaryAssignee).toEqual({ id: 113, name: 'Ngọc Anh' });
  });

  it('Xoá cứng nhưng thiếu snapshot (dữ liệu cũ): rơi về #id', () => {
    const t = mk({}) as any;
    markDeletedAssignees(t);
    expect(t.primaryAssignee.name).toBe('#113');
  });

  it('nhận mảng / null', () => {
    const arr = [mk({ primaryAssigneeNameSnapshot: 'X' }), mk({ primaryAssignee: { id: 1, name: 'B', deletedAt: null } })] as any[];
    markDeletedAssignees(arr);
    expect(arr[0].primaryAssigneeDeleted).toBe(true);
    expect(arr[1].primaryAssigneeDeleted).toBeUndefined();
    expect(() => markDeletedAssignees(null)).not.toThrow();
  });
});
