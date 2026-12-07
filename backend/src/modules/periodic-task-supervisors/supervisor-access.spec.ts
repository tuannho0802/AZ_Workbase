import { evaluateSupervisorAccess, SupervisorTaskAccess } from './supervisor-access';

const NAMES = new Map([
  [1, 'Phòng Media'],
  [2, 'Phòng Kinh doanh'],
  [3, 'Phòng Marketing'],
]);
const dept = (ids: number[]): SupervisorTaskAccess => ({ canView: true, all: false, departmentIds: ids });
const FIX = 'bạn hãy setup lại quyền truy cập trước khi bổ nhiệm giám sát viên.';

describe('evaluateSupervisorAccess (cảnh báo bổ nhiệm người giám sát)', () => {
  it('xem được mọi phòng -> ok với mọi phạm vi', () => {
    const all = { canView: true, all: true, departmentIds: [] };
    expect(evaluateSupervisorAccess('Hân', all, { scope: 'all', departmentIds: [], watchedUsers: [] }, NAMES).ok).toBe(true);
    expect(evaluateSupervisorAccess('Hân', all, { scope: 'departments', departmentIds: [2], watchedUsers: [] }, NAMES).ok).toBe(true);
  });

  it('không có quyền xem Công việc định kỳ', () => {
    const r = evaluateSupervisorAccess('Hân', { canView: false, all: false, departmentIds: [] }, { scope: 'all', departmentIds: [], watchedUsers: [] }, NAMES);
    expect(r).toMatchObject({ ok: false, reason: 'no_view' });
    expect(r.message).toBe(`Nhân viên "Hân" chưa có quyền xem Công việc định kỳ nên không mở được các công việc được giám sát - ${FIX}`);
  });

  it('toàn bộ hệ thống nhưng chỉ xem được vài phòng', () => {
    const r = evaluateSupervisorAccess('Hân', dept([1]), { scope: 'all', departmentIds: [], watchedUsers: [] }, NAMES);
    expect(r).toMatchObject({ ok: false, reason: 'not_all' });
    expect(r.message).toContain('chỉ có quyền truy cập Công việc của phòng ban "Phòng Media"');
  });

  it('theo phòng ban: liệt kê đúng phòng thiếu; phòng đã xoá bị bỏ qua', () => {
    const r = evaluateSupervisorAccess('Hân', dept([1]), { scope: 'departments', departmentIds: [1, 2, 3, 99], watchedUsers: [] }, NAMES);
    expect(r.missingDepartments.map((d) => d.id)).toEqual([2, 3]);
    expect(r.message).toBe(`Nhân viên "Hân" không có quyền truy cập phòng ban "Phòng Kinh doanh", "Phòng Marketing", ${FIX}`);
    expect(evaluateSupervisorAccess('Hân', dept([1, 2]), { scope: 'departments', departmentIds: [2], watchedUsers: [] }, NAMES).ok).toBe(true);
  });

  it('theo người: phòng ban của người được giám sát phải xem được; người chưa có phòng ban -> cảnh báo', () => {
    const r = evaluateSupervisorAccess(
      'Hân',
      dept([1]),
      {
        scope: 'users',
        departmentIds: [],
        watchedUsers: [
          { id: 7, name: 'An', departmentId: 1 },
          { id: 8, name: 'Bình', departmentId: 2 },
          { id: 9, name: 'Cúc', departmentId: 2 },
          { id: 10, name: 'Dũng', departmentId: null },
        ],
      },
      NAMES,
    );
    expect(r.ok).toBe(false);
    expect(r.message).toBe(
      `Nhân viên "Hân" không có quyền truy cập phòng ban "Phòng Kinh doanh" (của Bình, Cúc); của Dũng (chưa thuộc phòng ban nào), ${FIX}`,
    );
    expect(
      evaluateSupervisorAccess('Hân', dept([1]), { scope: 'users', departmentIds: [], watchedUsers: [{ id: 7, name: 'An', departmentId: 1 }] }, NAMES).ok,
    ).toBe(true);
  });
});
