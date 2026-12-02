import { FanpagePostsService } from './fanpage-posts.service';

const user = { id: 7, role: 'admin', isRootAdmin: true } as never;

describe('FanpagePostsService - bài đăng CHỈ XEM', () => {
    it('chỉ có danh sách; không còn thêm / dán nhiều link / sửa / xoá bài (kể cả Root Admin)', () => {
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
});
