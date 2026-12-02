import { FanpagePostsService } from './fanpage-posts.service';

const user = { id: 7, role: 'admin', isRootAdmin: true } as never;

describe('FanpagePostsService - bài đăng CHỈ XEM', () => {
    it('chỉ có danh sách + sửa ghi chú; không còn thêm / dán nhiều link / sửa / xoá bài (kể cả Root Admin)', () => {
        const proto = FanpagePostsService.prototype as unknown as Record<string, unknown>;
        for (const m of ['create', 'bulkCreate', 'update', 'remove']) expect(proto[m]).toBeUndefined();
        expect(typeof proto.list).toBe('function');
    });

    it('list kiểm quyền xem Page rồi trả bài mới nhất trước', async () => {
        const qb: Record<string, jest.Mock> = {};
        for (const m of ['leftJoin', 'addSelect', 'where', 'orderBy', 'addOrderBy']) qb[m] = jest.fn(() => qb);
        qb.getMany = jest.fn().mockResolvedValue([{ id: 1 }]);
        const repo = { createQueryBuilder: jest.fn(() => qb) };
        const access = { assertPageAccess: jest.fn().mockResolvedValue({}) };
        const svc = new FanpagePostsService(repo as never, access as never);
        await expect(svc.list(5, user)).resolves.toEqual([{ id: 1 }]);
        expect(access.assertPageAccess).toHaveBeenCalledWith(user, 'fanpages.view', 5, expect.any(String));
        expect(qb.orderBy).toHaveBeenCalledWith('p.postedDate', 'DESC');
    });

    describe('updateNote - chỉ sửa ghi chú, không đụng số liệu / nguồn', () => {
        const build = (post: Record<string, unknown> | null) => {
            const qb: Record<string, jest.Mock> = {};
            for (const m of ['leftJoin', 'addSelect', 'where']) qb[m] = jest.fn(() => qb);
            qb.getOne = jest.fn().mockResolvedValue(post ? { ...post, note: 'mới' } : null);
            const repo = { findOne: jest.fn().mockResolvedValue(post), update: jest.fn(), createQueryBuilder: jest.fn(() => qb) };
            const access = { assertPageAccess: jest.fn().mockResolvedValue({}) };
            const activity = { log: jest.fn() };
            return { svc: new FanpagePostsService(repo as never, access as never, activity as never), repo, access, activity };
        };

        it('kiểm quyền ghi chú, chỉ update cột note + người sửa, ghi nhật ký', async () => {
            const { svc, repo, access, activity } = build({ id: 9, fanpageId: 5, title: 'T', url: 'u', note: null });
            await svc.updateNote(5, 9, '  mới  ', user);
            expect(access.assertPageAccess).toHaveBeenCalledWith(user, 'fanpage_notes.manage', 5, expect.any(String));
            expect(repo.update).toHaveBeenCalledWith(9, { note: 'mới', updatedById: 7 });
            expect(activity.log).toHaveBeenCalledWith(expect.objectContaining({ action: 'UPDATE_POST_NOTE', source: 'manual' }));
        });

        it('không đổi thì không ghi; chuỗi rỗng = xoá; bài không thuộc Page -> 404', async () => {
            const same = build({ id: 9, fanpageId: 5, note: 'x' });
            await same.svc.updateNote(5, 9, 'x', user);
            expect(same.repo.update).not.toHaveBeenCalled();
            const clear = build({ id: 9, fanpageId: 5, note: 'x' });
            await clear.svc.updateNote(5, 9, '   ', user);
            expect(clear.repo.update).toHaveBeenCalledWith(9, { note: null, updatedById: 7 });
            await expect(build(null).svc.updateNote(5, 9, 'a', user)).rejects.toThrow('Không tìm thấy bài đăng');
        });
    });
});
