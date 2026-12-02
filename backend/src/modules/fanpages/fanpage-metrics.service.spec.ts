import { BadRequestException } from '@nestjs/common';
import { FanpageMetricsService } from './fanpage-metrics.service';

jest.mock('../../common/utils/date-vn.util', () => ({ todayVnStr: () => '2026-11-12' }));

const user = { id: 7, role: 'employee', departmentId: 3 } as never;
const T2 = new Date('2026-11-12T04:00:00.000Z');

function build(opts: { existing?: Record<string, unknown> | null; prevFollowers?: number | null; scopedPages?: Array<Record<string, unknown>> } = {}) {
    const existing = opts.existing === undefined ? null : opts.existing;
    const repo = {
        findOne: jest.fn().mockResolvedValue(existing),
        create: jest.fn((x) => ({ id: 50, updatedAt: T2, ...x })),
        save: jest.fn(async (x) => ({ id: 50, updatedAt: T2, ...x })),
        query: jest.fn().mockResolvedValue(opts.prevFollowers == null ? [] : [{ followers: opts.prevFollowers }]),
        createQueryBuilder: jest.fn(),
        delete: jest.fn(),
    };
    const targetRepo = { findOne: jest.fn(), save: jest.fn(), create: jest.fn((x) => x), delete: jest.fn(), update: jest.fn(), find: jest.fn() };
    const page = { id: 1, name: 'P', archivedAt: null };
    const access = {
        assertPageAccess: jest.fn().mockResolvedValue(page),
        scopesForKey: jest.fn().mockResolvedValue({ view: 'own', flagScopes: {}, managed: [] }),
    };
    const tracked = (id: number) => ({ id, name: `P${id}`, url: 'u', archivedAt: null, healthStatus: null, platform: { id: 1, name: 'FB', color: 'blue' } });
    const scoped = { load: jest.fn().mockResolvedValue(opts.scopedPages ?? [tracked(1), tracked(2)]) };
    const audit = { logActionAsync: jest.fn() };
    const svc = new FanpageMetricsService(repo as never, targetRepo as never, access as never, scoped as never, audit as never);
    return { svc, repo, targetRepo, access, scoped, audit, page };
}

describe('FanpageMetricsService - số liệu CHỈ XEM', () => {
    it('không còn hàm nhập / sửa / xoá / lưới nhập số liệu (kể cả Admin cũng không sửa được)', () => {
        const { svc } = build();
        for (const m of ['upsert', 'remove', 'grid', 'bulk', 'saveRow']) expect((svc as unknown as Record<string, unknown>)[m]).toBeUndefined();
    });
});

describe('FanpageMetricsService.setTarget', () => {
    it('null -> xoá mục tiêu hiện có; tháng sai định dạng -> 400', async () => {
        const { svc, targetRepo } = build();
        targetRepo.findOne.mockResolvedValue({ id: 5, targetFollowerGain: 100 });
        await svc.setTarget(1, '2026-11', { targetFollowerGain: null }, user);
        expect(targetRepo.delete).toHaveBeenCalledWith(5);
        await expect(svc.setTarget(1, '2026-13', { targetFollowerGain: 1 }, user)).rejects.toBeInstanceOf(BadRequestException);
    });
});

describe('FanpageMetricsService.followerSeries/latestFollowers với Page chưa có số liệu', () => {
    it('Page không có dòng nào KHÔNG xuất hiện trong Map (để tổng không coi là 0)', async () => {
        const { svc, repo } = build();
        repo.query
            .mockResolvedValueOnce([{ fanpageId: 1, d: '2026-11-10', v: '120' }])
            .mockResolvedValueOnce([{ fanpageId: 1, d: '2026-10-01', v: '100' }]);
        const m = await svc.followerSeries([1, 2], '2026-10-14', '2026-11-12');
        expect([...m.keys()]).toEqual([1]);
        expect(m.get(1)).toEqual([
            { date: '2026-10-01', value: 100 },
            { date: '2026-11-10', value: 120 },
        ]);
    });
    it('latestFollowers: 1 lần nhập -> chưa có delta; 2 lần -> delta + số ngày', async () => {
        const { svc, repo } = build();
        repo.query.mockResolvedValue([
            { fanpageId: 1, d: '2026-11-08', v: '130', rn: '1' },
            { fanpageId: 1, d: '2026-11-01', v: '100', rn: '2' },
            { fanpageId: 2, d: '2026-11-08', v: '50', rn: '1' },
        ]);
        const m = await svc.latestFollowers([1, 2, 3]);
        expect(m.get(1)).toEqual({ date: '2026-11-08', followers: 130, delta: 30, deltaDays: 7 });
        expect(m.get(2)).toEqual({ date: '2026-11-08', followers: 50, delta: null, deltaDays: null });
        expect(m.has(3)).toBe(false);
    });
});
