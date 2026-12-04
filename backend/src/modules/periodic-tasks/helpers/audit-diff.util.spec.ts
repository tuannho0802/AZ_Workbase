import { buildUpdatedAuditDiff, changedAuditKeys } from './audit-diff.util';

const base = {
  title: 'TASK NGÀY 4/12',
  status: { id: 1, code: 'todo', name: 'To-Do', color: 'orange' },
  primaryAssignee: { id: 5, name: 'Lương Yến Thư' },
  note: null,
  periodStartDate: '2026-12-04',
};

describe('Gọn log "Cập nhật" Công việc định kỳ', () => {
  it('chỉ đổi trạng thái (đã có dòng "Đổi trạng thái") -> KHÔNG ghi dòng "Cập nhật"', () => {
    const after = { ...base, status: { id: 2, code: 'doing', name: 'Đang làm', color: 'blue' } };
    expect(buildUpdatedAuditDiff(base, after, ['status'])).toBeNull();
  });
  it('đổi trạng thái + tiêu đề -> dòng "Cập nhật" chỉ còn tiêu đề', () => {
    const after = { ...base, title: 'Mới', status: { id: 2, code: 'doing', name: 'Đang làm', color: 'blue' } };
    expect(buildUpdatedAuditDiff(base, after, ['status'])).toEqual({ oldData: { title: 'TASK NGÀY 4/12' }, newData: { title: 'Mới' } });
  });
  it('PATCH không đổi gì -> không ghi', () => {
    expect(buildUpdatedAuditDiff(base, { ...base })).toBeNull();
  });
  it('chỉ giữ trường đổi (không còn lưu cả ảnh chụp 14 trường); null/undefined coi như nhau', () => {
    expect(buildUpdatedAuditDiff(base, { ...base, note: 'ghi chú' })).toEqual({ oldData: { note: null }, newData: { note: 'ghi chú' } });
    expect(changedAuditKeys({ a: null }, { a: undefined })).toEqual([]);
    expect(changedAuditKeys(null, { a: 1 })).toEqual(['a']);
  });
});
