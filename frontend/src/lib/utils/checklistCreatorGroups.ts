/** Người phụ trách của Task (đủ để xác định vai trò người tạo checklist). */
export interface TaskPeople {
    primaryAssigneeId: number;
    secondaryAssignees?: { id: number }[] | null;
}

export type CreatorRole = 'primary' | 'secondary' | 'other';

/** Có chia vùng checklist theo người tạo không: trang có >= 2 người tạo, HOẶC Task có >= 2 người phụ trách. */
export function shouldGroupChecklistByCreator(distinctCreators: number, task: TaskPeople | null | undefined): boolean {
    const people = task ? 1 + (task.secondaryAssignees?.length ?? 0) : 0;
    return distinctCreators >= 2 || people >= 2;
}

export function creatorRoleInTask(creatorId: number | null, task: TaskPeople | null | undefined): CreatorRole | null {
    if (creatorId == null || !task) return null;
    if (creatorId === task.primaryAssigneeId) return 'primary';
    if (task.secondaryAssignees?.some((u) => u.id === creatorId)) return 'secondary';
    return 'other';
}

export const CREATOR_ROLE_TAG: Record<CreatorRole, { label: string; color: string }> = {
    primary: { label: 'Phụ trách chính', color: 'blue' },
    secondary: { label: 'Phụ trách phụ', color: 'cyan' },
    other: { label: 'Người khác', color: 'default' },
};

/** Thứ tự vùng ổn định: Phụ trách chính -> Phụ trách phụ -> người khác -> 'unknown' (giữ thứ tự xuất hiện trong cùng hạng). */
export function orderCreatorGroups<T>(groups: Map<string, T>, task: TaskPeople | null | undefined): [string, T][] {
    const rank = (key: string) => {
        if (key === 'unknown') return 3;
        const r = creatorRoleInTask(Number(key), task);
        return r === 'primary' ? 0 : r === 'secondary' ? 1 : 2;
    };
    return [...groups.entries()].sort(([a], [b]) => rank(a) - rank(b));
}
