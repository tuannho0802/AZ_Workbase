import { BadRequestException, ConflictException } from '@nestjs/common';
import { FanpageTeamsService } from './fanpage-teams.service';

/** Dựng service với: Page đang phụ trách chính theo user (`owners`), thành viên team hiện có (`members`), user đang hoạt động. */
function build(owners: Record<number, number>, members: Array<{ teamId: number; userId: number }>, users: Array<{ id: number; name: string }>) {
    const qb: Record<string, jest.Mock> = {};
    for (const m of ['select', 'addSelect', 'where', 'andWhere', 'groupBy']) qb[m] = jest.fn(() => qb);
    qb.getRawMany = jest.fn().mockResolvedValue(Object.entries(owners).map(([userId, c]) => ({ userId, c })));
    const fanpageRepo = { createQueryBuilder: jest.fn(() => qb) };
    const memberRepo = { find: jest.fn().mockResolvedValue(members), delete: jest.fn(), insert: jest.fn() };
    const userRepo = {
        find: jest.fn(async ({ where }: { where: { id: { _value: number[] } } }) => users.filter((u) => where.id._value.includes(u.id))),
    };
    const teamRepo = { find: jest.fn().mockResolvedValue([]), findOne: jest.fn().mockResolvedValue({ id: 1, name: 'Team A', color: '#1', sortOrder: 1 }), save: jest.fn(), create: jest.fn((x: unknown) => x) };
    const dataSource = {
        transaction: jest.fn(async (fn: (em: unknown) => unknown) => fn({ getRepository: (e: { name: string }) => (e.name === 'FanpageTeam' ? teamRepo : memberRepo) })),
    };
    const audit = { logActionAsync: jest.fn() };
    const svc = new FanpageTeamsService(teamRepo as never, memberRepo as never, fanpageRepo as never, userRepo as never, dataSource as never, audit as never);
    return { svc, memberRepo, userRepo, teamRepo };
}

describe('FanpageTeamsService - chỉ người phụ trách CHÍNH Page mới vào team', () => {
    it('userOptions: chỉ người phụ trách chính Page (kèm số Page) + thành viên hiện có; người không có Page bị bỏ', async () => {
        const { svc, userRepo } = build({ 10: 2 }, [{ teamId: 1, userId: 11 }], [
            { id: 10, name: 'An' },
            { id: 11, name: 'Bình' },
            { id: 12, name: 'Chi' },
        ]);
        const out = await svc.userOptions();
        expect(userRepo.find.mock.calls[0][0].where.id._value.sort()).toEqual([10, 11]);
        expect(out).toEqual([
            { id: 10, name: 'An', employeeCode: null, teamId: null, pageCount: 2, ownsPage: true },
            { id: 11, name: 'Bình', employeeCode: null, teamId: 1, pageCount: 0, ownsPage: false },
        ]);
    });

    it('lưu team với người không phụ trách chính Page nào -> 400; thành viên cũ của chính team vẫn được giữ', async () => {
        const users = [
            { id: 10, name: 'An' },
            { id: 11, name: 'Bình' },
            { id: 12, name: 'Chi' },
        ];
        const bad = build({ 10: 1 }, [{ teamId: 1, userId: 11 }], users);
        await expect(bad.svc.update(1, { memberIds: [10, 12] }, 7)).rejects.toThrow(new BadRequestException('Chi không phụ trách chính Page nào nên không phân vào team được.'));
        expect(bad.memberRepo.insert).not.toHaveBeenCalled();

        const ok = build({ 10: 1 }, [{ teamId: 1, userId: 11 }], users);
        await ok.svc.update(1, { memberIds: [10, 11] }, 7).catch(() => undefined); // view() sau khi lưu không quan trọng ở test này
        expect(ok.memberRepo.insert).toHaveBeenCalledWith([
            { teamId: 1, userId: 10 },
            { teamId: 1, userId: 11 },
        ]);
    });
});

describe('FanpageTeamsService - bấm đúp / 2 người lưu cùng lúc (UNIQUE chặn người sau)', () => {
    const users = [{ id: 10, name: 'An' }];
    const dup = Object.assign(new Error("Duplicate entry 'Team A' for key 'UQ_fanpage_teams_name'"), { code: 'ER_DUP_ENTRY', errno: 1062 });

    it('create: 2 request cùng tên đều qua assertNameFree, INSERT thứ 2 dính ER_DUP_ENTRY -> 409 (không phải 500)', async () => {
        const t = build({ 10: 1 }, [], users);
        t.teamRepo.findOne.mockResolvedValue(null); // assertNameFree: chưa có team trùng tên (request kia chưa commit)
        t.teamRepo.save.mockRejectedValueOnce(dup);
        await expect(t.svc.create({ name: 'Team A', memberIds: [10] }, 7)).rejects.toBeInstanceOf(ConflictException);
    });

    it('update: nhân sự vừa được request khác phân vào team khác (UNIQUE user_id) -> 409', async () => {
        const t = build({ 10: 1 }, [], users);
        t.memberRepo.insert.mockRejectedValueOnce(Object.assign(new Error('dup'), { code: 'ER_DUP_ENTRY' }));
        await expect(t.svc.update(1, { memberIds: [10] }, 7)).rejects.toBeInstanceOf(ConflictException);
    });

    it('lỗi khác giữ nguyên (không nuốt thành 409)', async () => {
        const t = build({ 10: 1 }, [], users);
        t.memberRepo.insert.mockRejectedValueOnce(new Error('boom'));
        await expect(t.svc.update(1, { memberIds: [10] }, 7)).rejects.toThrow('boom');
    });
});
