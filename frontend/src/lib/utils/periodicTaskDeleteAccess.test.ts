import { describe, expect, it } from 'vitest';
import { periodicTaskDeleteAccess } from './periodicTaskDeleteAccess';

const task = { createdById: 5, primaryAssigneeId: 6, departmentId: 30 };
const base = { hasPermission: true, userId: 12, isAdminRole: false };

describe('periodicTaskDeleteAccess - mirror BE PeriodicTasksService.remove()', () => {
    it('không có quyền xoá -> ẩn nút', () => {
        expect(periodicTaskDeleteAccess(task, { ...base, hasPermission: false, scope: 'all' })).toBe(false);
    });
    it('Admin / scope all -> xoá được mọi Task', () => {
        expect(periodicTaskDeleteAccess(task, { ...base, isAdminRole: true, scope: 'own' })).toBe(true);
        expect(periodicTaskDeleteAccess(task, { ...base, scope: 'all' })).toBe(true);
    });
    it('scope own: chỉ người tạo / Phụ trách chính; người khác thấy nút mờ + lý do', () => {
        expect(periodicTaskDeleteAccess(task, { ...base, userId: 5, scope: 'own' })).toBe(true);
        expect(periodicTaskDeleteAccess(task, { ...base, userId: 6, scope: 'own' })).toBe(true);
        expect(periodicTaskDeleteAccess(task, { ...base, scope: 'own' })).toMatch(/"Của mình"/);
    });
    it('scope department: CHỈ Task thuộc phòng ban mình ở / quản lý (trước đây FE cho hiện ở MỌI Task rồi BE báo lỗi)', () => {
        expect(periodicTaskDeleteAccess(task, { ...base, scope: 'department', scopeDepartmentIds: [30] })).toBe(true);
        expect(periodicTaskDeleteAccess(task, { ...base, scope: 'department', scopeDepartmentIds: [7] })).toMatch(/"Phòng ban"/);
        expect(periodicTaskDeleteAccess(task, { ...base, scope: 'department' })).toMatch(/Đang kiểm tra/);
    });
});
