import { matchSupervisors, needsTaskFacts, toActiveSupervisor } from './supervisor-match';

const S = (userId: number, scope: 'all' | 'departments' | 'users', ids: number[] = []) => ({
  userId,
  scope,
  departmentIds: scope === 'departments' ? ids : [],
  watchedUserIds: scope === 'users' ? ids : [],
});

describe('Người giám sát: khớp phạm vi', () => {
  const list = [S(1, 'all'), S(2, 'departments', [10, 11]), S(3, 'users', [50, 51])];
  it('toàn hệ thống: mọi Task (kể cả không có dữ kiện Task)', () => {
    expect(matchSupervisors([S(1, 'all')], null)).toEqual([1]);
  });
  it('theo N phòng ban: chỉ Task thuộc 1 trong các phòng ban đó', () => {
    expect(matchSupervisors(list, { departmentIds: [11], assigneeIds: [] })).toEqual([1, 2]);
    expect(matchSupervisors(list, { departmentIds: [12], assigneeIds: [] })).toEqual([1]);
    expect(matchSupervisors(list, { departmentIds: [], assigneeIds: [] })).toEqual([1]);
  });
  it('theo N người: Task mà 1 trong số họ là phụ trách chính HOẶC phụ', () => {
    expect(matchSupervisors(list, { departmentIds: [], assigneeIds: [99, 51] })).toEqual([1, 3]);
    expect(matchSupervisors(list, { departmentIds: [], assigneeIds: [99] })).toEqual([1]);
  });
  it('Task vừa chuyển phòng: người giám sát phòng CŨ và MỚI đều khớp', () => {
    // [phòng mới 12, phòng cũ 10] -> người giám sát phòng 10 (id 2) vẫn biết Task rời phòng mình
    expect(matchSupervisors(list, { departmentIds: [12, 10], assigneeIds: [] })).toEqual([1, 2]);
  });
  it('chỉ cần query Task khi có người giám sát theo phòng ban / người', () => {
    expect(needsTaskFacts([S(1, 'all')])).toBe(false);
    expect(needsTaskFacts(list)).toBe(true);
  });
  it('chuẩn hoá dòng DB: JSON chuỗi (MariaDB), bỏ id rác/trùng, scope lạ -> null', () => {
    expect(toActiveSupervisor({ userId: 4, scope: 'departments', departmentIds: '[1,1,"x",2]', watchedUserIds: null })).toEqual({
      userId: 4,
      scope: 'departments',
      departmentIds: [1, 2],
      watchedUserIds: [],
    });
    expect(toActiveSupervisor({ userId: 4, scope: 'neon', departmentIds: null, watchedUserIds: null })).toBeNull();
  });
});
