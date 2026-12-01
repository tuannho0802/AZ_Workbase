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
});
