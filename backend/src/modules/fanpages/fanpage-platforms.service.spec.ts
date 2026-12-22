import { ConflictException } from '@nestjs/common';
import { FanpagePlatformsService } from './fanpage-platforms.service';

type Row = { id: number; name: string };

function build(rows: Record<number, Row> = {}) {
  const repo = {
    findOne: jest.fn(({ where }: { where: { id?: number; name?: string } }) =>
      Promise.resolve(
        where.id != null
          ? rows[where.id]
            ? { ...rows[where.id] }
            : null
          : (Object.values(rows).find((r) => r.name === where.name) ?? null),
      ),
    ),
    create: jest.fn((x: Partial<Row>) => x),
    save: jest.fn((x: Partial<Row>) =>
      Promise.resolve({ id: x.id ?? 50, ...x }),
    ),
  };
  const audit = { logActionAsync: jest.fn() };
  return {
    svc: new FanpagePlatformsService(repo as never, audit as never),
    repo,
    audit,
  };
}
const dup = () =>
  Object.assign(new Error('Duplicate entry'), {
    code: 'ER_DUP_ENTRY',
    errno: 1062,
  });

describe('FanpagePlatformsService - bấm đúp "Thêm" / đổi tên song song (UNIQUE name)', () => {
  it('create: tên trùng (đã có) -> 409', async () => {
    const { svc } = build({ 1: { id: 1, name: 'Facebook' } });
    await expect(svc.create({ name: 'Facebook' }, 7)).rejects.toBeInstanceOf(
      ConflictException,
    );
  });
  it('create: 2 request cùng qua assertNameFree, save thứ 2 dính ER_DUP_ENTRY -> 409 (không phải 500), không ghi audit', async () => {
    const { svc, repo, audit } = build();
    repo.save.mockRejectedValueOnce(dup());
    await expect(svc.create({ name: 'TikTok' }, 7)).rejects.toBeInstanceOf(
      ConflictException,
    );
    expect(audit.logActionAsync).not.toHaveBeenCalled();
  });
  it('update: đổi tên trùng dòng vừa tạo song song -> 409', async () => {
    const { svc, repo } = build({ 2: { id: 2, name: 'Zalo' } });
    repo.save.mockRejectedValueOnce(dup());
    await expect(svc.update(2, { name: 'TikTok' }, 7)).rejects.toBeInstanceOf(
      ConflictException,
    );
  });
  it('lỗi khác giữ nguyên', async () => {
    const { svc, repo } = build();
    repo.save.mockRejectedValueOnce(new Error('boom'));
    await expect(svc.create({ name: 'X' }, 7)).rejects.toThrow('boom');
  });
});
