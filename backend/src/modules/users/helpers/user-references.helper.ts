/**
 * XOÁ CỨNG USER - LƯỚI AN TOÀN cho khoá ngoại tới `users.id` mà `UsersService.hardDeleteUser()` CHƯA xử lý tay.
 *
 * Bối cảnh: hardDeleteUser() xử lý tay từng cột (gán lại cho người xoá / set NULL / xoá lịch sử) theo nghĩa nghiệp vụ. Nhưng:
 *  - Thêm bảng mới có FK tới users mà quên cập nhật danh sách -> DELETE ném lỗi FK -> 500 "Internal server error", tài khoản kẹt
 *    mãi trong thùng rác.
 *  - Schema thật có thể KHÁC migration (vd `users.deleted_by_id`: migration khai ON DELETE SET NULL nhưng DB tạo bằng đồng bộ
 *    entity lại là NO ACTION) -> User từng xoá mềm người khác thì KHÔNG xoá cứng được (tái hiện 14/12 trên MySQL thật).
 *
 * Hàm này đọc information_schema (đúng DB đang chạy) mọi FK tới users.id có ON DELETE NO ACTION / RESTRICT, rồi với từng cột
 * còn trỏ tới user bị xoá: cho NULL được -> SET NULL; NOT NULL -> gán cho người xoá (giống quy tắc audit trail NOT NULL đã có);
 * gán bị trùng khoá UNIQUE (bảng nối) -> xoá các dòng nối đó (người xoá đã có dòng tương đương). Chạy SAU các bước xử lý tay,
 * TRƯỚC lệnh DELETE, trong cùng transaction. Trả danh sách `bảng.cột` đã xử lý (để ghi cảnh báo - nên bổ sung xử lý tay).
 */
export interface QueryRunnerLike {
  query: (sql: string, params?: unknown[]) => Promise<any>;
}

/** Tên bảng / cột lấy từ information_schema - vẫn kiểm tra trước khi ghép vào SQL. */
const SAFE_IDENT = /^[A-Za-z0-9_]+$/;

export interface UserFkRef {
  table: string;
  column: string;
  nullable: boolean;
}

/** Các FK tới users.id có ON DELETE NO ACTION / RESTRICT (chặn xoá) của DB đang chạy. */
export async function blockingUserForeignKeys(manager: QueryRunnerLike): Promise<UserFkRef[]> {
  const rows: Array<{ t: string; c: string; n: string }> = await manager.query(
    `SELECT k.TABLE_NAME AS t, k.COLUMN_NAME AS c, col.IS_NULLABLE AS n
       FROM information_schema.KEY_COLUMN_USAGE k
       JOIN information_schema.REFERENTIAL_CONSTRAINTS r
         ON r.CONSTRAINT_SCHEMA = k.CONSTRAINT_SCHEMA AND r.CONSTRAINT_NAME = k.CONSTRAINT_NAME AND r.TABLE_NAME = k.TABLE_NAME
       JOIN information_schema.COLUMNS col
         ON col.TABLE_SCHEMA = k.TABLE_SCHEMA AND col.TABLE_NAME = k.TABLE_NAME AND col.COLUMN_NAME = k.COLUMN_NAME
      WHERE k.TABLE_SCHEMA = DATABASE()
        AND k.REFERENCED_TABLE_NAME = 'users' AND k.REFERENCED_COLUMN_NAME = 'id'
        AND r.DELETE_RULE IN ('NO ACTION', 'RESTRICT')`,
  );
  return (Array.isArray(rows) ? rows : [])
    .filter((r) => SAFE_IDENT.test(String(r.t)) && SAFE_IDENT.test(String(r.c)))
    .map((r) => ({ table: String(r.t), column: String(r.c), nullable: String(r.n).toUpperCase() === 'YES' }));
}

const isDuplicate = (e: any) => e?.code === 'ER_DUP_ENTRY' || e?.errno === 1062;

/** Gỡ mọi tham chiếu còn lại tới `targetId` (xem JSDoc đầu file). */
export async function releaseRemainingUserReferences(manager: QueryRunnerLike, targetId: number, callerId: number): Promise<string[]> {
  const handled: string[] = [];
  for (const fk of await blockingUserForeignKeys(manager)) {
    const t = `\`${fk.table}\``;
    const c = `\`${fk.column}\``;
    const [cnt] = await manager.query(`SELECT COUNT(*) AS n FROM ${t} WHERE ${c} = ?`, [targetId]);
    if (!Number(cnt?.n)) continue;
    if (fk.nullable) {
      await manager.query(`UPDATE ${t} SET ${c} = NULL WHERE ${c} = ?`, [targetId]);
    } else {
      try {
        await manager.query(`UPDATE ${t} SET ${c} = ? WHERE ${c} = ?`, [callerId, targetId]);
      } catch (e) {
        if (!isDuplicate(e)) throw e;
        await manager.query(`DELETE FROM ${t} WHERE ${c} = ?`, [targetId]);
      }
    }
    handled.push(`${fk.table}.${fk.column}`);
  }
  return handled;
}

/** Lỗi MySQL "Cannot delete or update a parent row" -> bảng đang giữ tham chiếu (để báo lỗi rõ thay vì 500). */
export function referencedTableOf(e: any): string | null {
  if (!(e?.code === 'ER_ROW_IS_REFERENCED_2' || e?.code === 'ER_ROW_IS_REFERENCED' || e?.errno === 1451 || e?.errno === 1217)) return null;
  const m = String(e?.sqlMessage ?? e?.message ?? '').match(/`[^`]+`\.`([^`]+)`/);
  return m ? m[1] : 'không rõ';
}
