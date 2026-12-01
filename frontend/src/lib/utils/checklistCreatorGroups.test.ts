import { describe, expect, it } from 'vitest';
import { creatorRoleInTask, orderCreatorGroups, shouldGroupChecklistByCreator } from './checklistCreatorGroups';

const task = { primaryAssigneeId: 1, secondaryAssignees: [{ id: 2 }, { id: 3 }] };

describe('checklistCreatorGroups', () => {
    it('Task có >= 2 người phụ trách -> luôn chia vùng, kể cả khi chỉ 1 người tạo', () => {
        expect(shouldGroupChecklistByCreator(1, task)).toBe(true);
        expect(shouldGroupChecklistByCreator(1, { primaryAssigneeId: 1, secondaryAssignees: [] })).toBe(false);
        expect(shouldGroupChecklistByCreator(2, { primaryAssigneeId: 1 })).toBe(true);
    });
    it('vai trò người tạo trong Task', () => {
        expect(creatorRoleInTask(1, task)).toBe('primary');
        expect(creatorRoleInTask(3, task)).toBe('secondary');
        expect(creatorRoleInTask(9, task)).toBe('other');
        expect(creatorRoleInTask(null, task)).toBeNull();
    });
    it('thứ tự vùng: chính -> phụ -> khác -> không xác định', () => {
        const m = new Map<string, number>([['unknown', 0], ['9', 0], ['3', 0], ['1', 0]]);
        expect(orderCreatorGroups(m, task).map(([k]) => k)).toEqual(['1', '3', '9', 'unknown']);
    });
});
