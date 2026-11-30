import { changedFields, FANPAGE_ACTIVITY_PAGE_SIZE, FanpageActivityService, postLabel, vnDate } from './fanpage-activity.service';

describe('fanpage-activity helpers', () => {
  it('vnDate đổi YYYY-MM-DD -> DD/MM/YYYY, không có ngày -> "chưa có ngày"', () => {
    expect(vnDate('2026-11-30')).toBe('30/11/2026');
    expect(vnDate(null)).toBe('chưa có ngày');
  });
  it('postLabel ưu tiên tiêu đề, rồi link, cắt dài', () => {
    expect(postLabel({ title: 'Clip A', url: 'https://x' })).toBe('"Clip A"');
    expect(postLabel({ title: null, url: 'https://x' })).toBe('"https://x"');
    expect(postLabel({ title: 'a'.repeat(100) }).length).toBeLessThan(70);
  });
  it('changedFields chỉ trả trường có trong `after` và thật sự đổi', () => {
    const labels = { name: 'Tên', url: 'Link' };
    expect(changedFields({ name: 'A', url: 'u' }, { name: 'B', url: 'u' }, labels)).toEqual(['Tên']);
    expect(changedFields({ name: 'A' }, {}, labels)).toEqual([]);
  });
});

describe('FanpageActivityService', () => {
  const makeQb = (rows: any[]) => {
    const qb: any = {
      leftJoin: jest.fn().mockReturnThis(),
      addSelect: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      orderBy: jest.fn().mockReturnThis(),
      take: jest.fn().mockReturnThis(),
      getMany: jest.fn().mockResolvedValue(rows),
    };
    return qb;
  };
  const row = (id: number, source: 'manual' | 'bot') => ({ id, source, action: 'X', summary: `s${id}`, data: null, user: source === 'bot' ? null : { id: 1, name: 'Lan' }, createdAt: new Date() });

  it('kiểm quyền xem đúng Page trước khi đọc; lọc nguồn + con trỏ before; bot không có actor', async () => {
    const qb = makeQb([row(5, 'bot'), row(4, 'manual')]);
    const repo: any = { createQueryBuilder: jest.fn().mockReturnValue(qb) };
    const access: any = { assertPageAccess: jest.fn().mockResolvedValue(undefined) };
    const svc = new FanpageActivityService(repo, access);
    const res = await svc.list(9, { id: 1 } as any, { source: 'bot', before: 10 });
    expect(access.assertPageAccess).toHaveBeenCalledWith({ id: 1 }, 'fanpages.view', 9, expect.any(String));
    expect(qb.andWhere).toHaveBeenCalledWith('a.source = :source', { source: 'bot' });
    expect(qb.andWhere).toHaveBeenCalledWith('a.id < :before', { before: 10 });
    expect(res.items[0].actor).toBeNull();
    expect(res.items[1].actor).toEqual({ id: 1, name: 'Lan' });
    expect(res.nextBefore).toBeNull();
  });

  it('nguồn lạ bị bỏ qua; dư 1 dòng -> có trang kế (nextBefore = id dòng cuối)', async () => {
    const rows = Array.from({ length: FANPAGE_ACTIVITY_PAGE_SIZE + 1 }, (_, i) => row(100 - i, 'manual'));
    const qb = makeQb(rows);
    const svc = new FanpageActivityService({ createQueryBuilder: () => qb } as any, { assertPageAccess: jest.fn() } as any);
    const res = await svc.list(1, { id: 1 } as any, { source: 'hack' });
    expect(qb.andWhere).not.toHaveBeenCalled();
    expect(res.items).toHaveLength(FANPAGE_ACTIVITY_PAGE_SIZE);
    expect(res.nextBefore).toBe(res.items[res.items.length - 1].id);
  });
});
