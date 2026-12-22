import { TypeOrmSyncStore } from './typeorm-sync.store';
import { Guide } from '../../../database/entities/guide.entity';
import { RoleEntity } from '../../../database/entities/role.entity';
import { GuideSpec } from './guide-file.parser';

describe('TypeOrmSyncStore (review N6)', () => {
  const loadedAt = new Date('2026-12-20T03:00:00.000Z');
  const guideRow = {
    id: 3,
    title: 'Khách hàng',
    slug: 'khach-hang',
    sortOrder: 0,
    isPublished: true,
    content: '# A',
    sourceHash: 'h',
    updatedAt: loadedAt,
    guideRoles: [],
    guidePositions: [],
    guideDepartments: [],
    guidePermissions: [],
  };
  const spec: GuideSpec = {
    title: 'Khách hàng',
    slug: 'khach-hang',
    sortOrder: 0,
    published: true,
    roles: ['employee'],
    positions: [],
    departments: [],
    excludeRoles: [],
    excludePositions: [],
    excludeDepartments: [],
    permissions: [],
    content: '# B',
  };
  const build = () => {
    const repos = new Map<unknown, { find: jest.Mock }>([
      [Guide, { find: jest.fn().mockResolvedValue([guideRow]) }],
      [
        RoleEntity,
        { find: jest.fn().mockResolvedValue([{ id: 4, code: 'employee' }]) },
      ],
    ]);
    const ds = {
      getRepository: jest.fn(
        (e: unknown) =>
          repos.get(e) ?? { find: jest.fn().mockResolvedValue([]) },
      ),
    };
    const guides = {
      update: jest.fn().mockResolvedValue({}),
      create: jest.fn(),
    };
    const store = new TypeOrmSyncStore(ds as never, guides as never, {
      id: 1,
      role: 'admin',
      isRootAdmin: true,
    });
    return { store, guides };
  };

  it('update gửi expectedUpdatedAt = updated_at lúc lập kế hoạch -> bài bị sửa tay giữa chừng không bị ghi đè', async () => {
    const { store, guides } = build();
    await store.loadDbGuides();
    await store.assertRefsExist(spec);
    await store.update(3, spec);
    expect(guides.update).toHaveBeenCalledWith(
      3,
      expect.objectContaining({
        content: '# B',
        roleIds: [4],
        expectedUpdatedAt: loadedAt.toISOString(),
      }),
      expect.anything(),
    );
  });
});
