import { blockingUserForeignKeys, referencedTableOf, releaseRemainingUserReferences } from './user-references.helper';

/** DB giả: information_schema trả các FK, mỗi bảng có số dòng trỏ tới user bị xoá; ghi lại câu lệnh đã chạy. */
function fakeDb(fks: Array<{ t: string; c: string; n: 'YES' | 'NO' }>, counts: Record<string, number>, dupOn: string[] = []) {
  const ran: Array<{ sql: string; params?: unknown[] }> = [];
  return {
    ran,
    query: jest.fn(async (sql: string, params?: unknown[]) => {
      ran.push({ sql, params });
      if (sql.includes('information_schema')) return fks;
      const m = sql.match(/FROM `(\w+)` WHERE `(\w+)`/) ?? sql.match(/UPDATE `(\w+)` SET `(\w+)`/);
      const key = m ? `${m[1]}.${m[2]}` : '';
      if (sql.startsWith('SELECT COUNT')) return [{ n: counts[key] ?? 0 }];
      if (sql.startsWith('UPDATE') && dupOn.includes(key) && !sql.includes('= NULL')) {
        throw Object.assign(new Error('Duplicate entry'), { code: 'ER_DUP_ENTRY', errno: 1062 });
      }
      return { affectedRows: counts[key] ?? 0 };
    }),
  };
}

describe('[US-3] user-references.helper - lưới an toàn khi XOÁ CỨNG user', () => {
  it('chỉ lấy FK chặn xoá hợp lệ, bỏ tên bảng / cột lạ', async () => {
    const db = fakeDb(
      [
        { t: 'users', c: 'deleted_by_id', n: 'YES' },
        { t: 'bad`;DROP', c: 'x', n: 'YES' },
        { t: 'new_table', c: 'owner_id', n: 'NO' },
      ],
      {},
    );
    expect(await blockingUserForeignKeys(db)).toEqual([
      { table: 'users', column: 'deleted_by_id', nullable: true },
      { table: 'new_table', column: 'owner_id', nullable: false },
    ]);
    expect(db.ran[0].sql).toContain("DELETE_RULE IN ('NO ACTION', 'RESTRICT')");
    expect(db.ran[0].sql).toContain('DATABASE()');
  });

  it('cột NULL được -> SET NULL; NOT NULL -> gán người xoá; trùng UNIQUE -> xoá dòng nối; không còn dòng -> bỏ qua', async () => {
    const db = fakeDb(
      [
        { t: 'users', c: 'deleted_by_id', n: 'YES' },
        { t: 'reports', c: 'created_by_id', n: 'NO' },
        { t: 'team_members', c: 'user_id', n: 'NO' },
        { t: 'empty_table', c: 'user_id', n: 'NO' },
      ],
      { 'users.deleted_by_id': 3, 'reports.created_by_id': 10, 'team_members.user_id': 2 },
      ['team_members.user_id'],
    );
    const handled = await releaseRemainingUserReferences(db, 7, 1);
    expect(handled).toEqual(['users.deleted_by_id', 'reports.created_by_id', 'team_members.user_id']);
    const sqls = db.ran.map((r) => `${r.sql} ${JSON.stringify(r.params ?? [])}`);
    expect(sqls).toContain('UPDATE `users` SET `deleted_by_id` = NULL WHERE `deleted_by_id` = ? [7]');
    expect(sqls).toContain('UPDATE `reports` SET `created_by_id` = ? WHERE `created_by_id` = ? [1,7]');
    expect(sqls).toContain('DELETE FROM `team_members` WHERE `user_id` = ? [7]');
    expect(sqls.some((x) => x.startsWith('UPDATE `empty_table`') || x.startsWith('DELETE FROM `empty_table`'))).toBe(false);
  });

  it('lỗi khác trùng khoá -> ném ra (transaction rollback, không xoá dở)', async () => {
    const db = fakeDb([{ t: 'x', c: 'user_id', n: 'NO' }], { 'x.user_id': 1 });
    db.query.mockImplementation(async (sql: string) => {
      if (sql.includes('information_schema')) return [{ t: 'x', c: 'user_id', n: 'NO' }];
      if (sql.startsWith('SELECT COUNT')) return [{ n: 1 }];
      throw Object.assign(new Error('lock wait timeout'), { code: 'ER_LOCK_WAIT_TIMEOUT' });
    });
    await expect(releaseRemainingUserReferences(db, 7, 1)).rejects.toThrow('lock wait timeout');
  });

  it('nhận ra lỗi FK "Cannot delete or update a parent row" và tên bảng', () => {
    const e = Object.assign(new Error('x'), {
      code: 'ER_ROW_IS_REFERENCED_2',
      sqlMessage:
        'Cannot delete or update a parent row: a foreign key constraint fails (`azworkbase`.`users`, CONSTRAINT `FK_x` FOREIGN KEY (`deleted_by_id`) REFERENCES `users` (`id`))',
    });
    expect(referencedTableOf(e)).toBe('users');
    expect(referencedTableOf(new Error('khác'))).toBeNull();
  });
});
