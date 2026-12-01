import { describe, expect, it } from 'vitest';
import { DELETED_USER_NAME, isDeletedRequester, normalizeLeave } from './leave-requests.api';

describe('normalizeLeave - người gửi đã bị xoá tài khoản', () => {
    it('requester null (BE bản cũ) -> điền người gửi giữ chỗ, đọc .email/.name/.department không crash', () => {
        const r = normalizeLeave({ id: 1, requesterId: 77, requester: null as unknown as { id: number } });
        const req = r.requester as unknown as { id: number; name: string; email: string; department?: unknown };
        expect(req).toMatchObject({ id: 77, name: DELETED_USER_NAME, email: '' });
        expect(req.department).toBeUndefined();
        expect(isDeletedRequester(r as never)).toBe(true);
    });
    it('requester bình thường -> giữ nguyên; BE trả deletedAt -> nhận ra đã xoá', () => {
        const ok = { id: 2, requester: { id: 5, name: 'Lan', email: 'lan@x.vn' } };
        expect(normalizeLeave(ok)).toBe(ok);
        expect(isDeletedRequester(ok as never)).toBe(false);
        expect(isDeletedRequester({ requester: { deletedAt: '2026-11-20T00:00:00.000Z' } })).toBe(true);
    });
    it('người gửi bị XOÁ CỨNG (requesterId null) -> dựng lại từ snapshot; người duyệt xoá cứng -> tên snapshot', () => {
        const r = normalizeLeave({
            id: 3,
            requesterId: null,
            requester: null,
            requesterSnapshotId: 41,
            requesterSnapshotName: 'Bình',
            requesterSnapshotEmail: 'binh@x.vn',
            requesterSnapshotDepartmentId: 4,
            requesterSnapshotDepartmentName: 'Kế toán',
            approverId: null,
            approver: null,
            approverSnapshotName: 'Sếp cũ',
        });
        expect(r.requester).toMatchObject({ id: 41, name: 'Bình', email: 'binh@x.vn', department: { id: 4, name: 'Kế toán' } });
        expect(r.approver).toMatchObject({ name: 'Sếp cũ' });
        expect(isDeletedRequester(r as never)).toBe(true);
    });
});

