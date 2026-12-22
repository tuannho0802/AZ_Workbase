import { EntityManager, In } from 'typeorm';
import { User } from '../../database/entities/user.entity';

type PersonRelation = 'salesUser' | 'marketingUser' | 'createdBy';
const PERSON_FIELDS: ReadonlyArray<
  [PersonRelation, 'salesUserId' | 'marketingUserId' | 'createdById']
> = [
  ['salesUser', 'salesUserId'],
  ['marketingUser', 'marketingUserId'],
  ['createdBy', 'createdById'],
];

/**
 * `leftJoinAndSelect('customer.salesUser' | 'customer.marketingUser' | 'customer.createdBy')` của TypeORM TỰ thêm
 * `deleted_at IS NULL` cho bảng users -> nhân viên đã nghỉ (xoá mềm) ra relation = null dù khoá ngoại vẫn còn,
 * Mini Table/modal báo cáo hiện "chưa có Sales/Marketing" (sai lịch sử). Hàm này nạp bù đúng các user bị thiếu
 * (withDeleted, 1 query cho cả trang, KHÔNG query nếu không thiếu ai) rồi gắn lại vào relation.
 */
export async function backfillDeletedPeople(
  manager: EntityManager,
  entities: object[],
): Promise<void> {
  const rows = entities as Array<Record<string, unknown>>;
  const missing = new Set<number>();
  for (const row of rows) {
    for (const [rel, fk] of PERSON_FIELDS) {
      const id = row[fk];
      if (typeof id === 'number' && id > 0 && !row[rel]) missing.add(id);
    }
  }
  if (missing.size === 0) return;

  const users = await manager.getRepository(User).find({
    where: { id: In([...missing]) },
    relations: { department: true },
    withDeleted: true,
  });
  const byId = new Map(users.map((u) => [u.id, u]));
  for (const row of rows) {
    for (const [rel, fk] of PERSON_FIELDS) {
      const id = row[fk];
      if (typeof id === 'number' && !row[rel] && byId.has(id))
        row[rel] = byId.get(id);
    }
  }
}
