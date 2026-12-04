import { planUpdatedLogCompaction } from './compact-updated-logs';

const snap = (over: Record<string, unknown> = {}) => ({
  title: 'TASK NGÀY 4/12/2026',
  status: { id: 1, name: 'To-Do' },
  primaryAssignee: { id: 5, name: 'Lương Yến Thư' },
  note: null,
  ...over,
});
const T = new Date('2026-12-04T03:46:32Z');
const at = (ms: number) => new Date(T.getTime() + ms);

describe('Dọn log "Cập nhật" cũ (migration CompactPeriodicTaskUpdatedLogs)', () => {
  it('"Cập nhật" chỉ đổi trạng thái + có dòng "Đổi trạng thái" cùng lúc -> XOÁ (đúng 2 dòng trong ảnh)', () => {
    const plan = planUpdatedLogCompaction(
      [{ id: 10, taskId: 1, userId: 5, createdAt: T, oldData: snap(), newData: snap({ status: { id: 2, name: 'Đang làm' } }) }],
      [{ taskId: 1, userId: 5, action: 'status_changed', createdAt: at(40) }],
    );
    expect(plan).toEqual({ deleteIds: [10], updates: [] });
  });
  it('dòng "Đổi trạng thái" của NGƯỜI KHÁC hoặc lệch > 5 giây -> không coi là trùng, chỉ gọn lại', () => {
    const row = { id: 11, taskId: 1, userId: 5, createdAt: T, oldData: snap(), newData: snap({ status: { id: 2, name: 'Đang làm' } }) };
    const plan = planUpdatedLogCompaction([row], [
      { taskId: 1, userId: 6, action: 'status_changed', createdAt: T },
      { taskId: 1, userId: 5, action: 'status_changed', createdAt: at(60_000) },
    ]);
    expect(plan.deleteIds).toEqual([]);
    expect(plan.updates).toEqual([{ id: 11, oldData: { status: { id: 1, name: 'To-Do' } }, newData: { status: { id: 2, name: 'Đang làm' } } }]);
  });
  it('đổi trạng thái + tiêu đề -> giữ dòng, chỉ còn tiêu đề; PATCH không đổi gì -> xoá; JSON dạng chuỗi (MariaDB) đọc được', () => {
    const plan = planUpdatedLogCompaction(
      [
        { id: 12, taskId: 1, userId: 5, createdAt: T, oldData: snap(), newData: snap({ title: 'Mới', status: { id: 2 } }) },
        { id: 13, taskId: 2, userId: 5, createdAt: T, oldData: JSON.stringify(snap()), newData: JSON.stringify(snap()) },
      ],
      [{ taskId: 1, userId: 5, action: 'status_changed', createdAt: T }],
    );
    expect(plan.deleteIds).toEqual([13]);
    expect(plan.updates).toEqual([{ id: 12, oldData: { title: 'TASK NGÀY 4/12/2026' }, newData: { title: 'Mới' } }]);
  });
  it('dòng đã gọn sẵn (ghi theo quy tắc mới) -> không đụng; dữ liệu hỏng -> giữ nguyên', () => {
    const plan = planUpdatedLogCompaction(
      [
        { id: 14, taskId: 1, userId: 5, createdAt: T, oldData: { note: null }, newData: { note: 'x' } },
        { id: 15, taskId: 1, userId: 5, createdAt: T, oldData: '{hỏng', newData: '{}' },
      ],
      [],
    );
    expect(plan).toEqual({ deleteIds: [], updates: [] });
  });
});
