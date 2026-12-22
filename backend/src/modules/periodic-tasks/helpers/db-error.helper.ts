/**
 * Nhận diện lỗi MySQL hay gặp khi 2 request ghi CÙNG LÚC (double-click, 2 tab, 2 máy chủ serverless).
 * TypeORM bọc lỗi driver trong `QueryFailedError` nhưng vẫn giữ `code`/`errno` (cả ở `driverError`).
 */
function readCode(err: unknown): { code?: string; errno?: number } {
  const e = err as {
    code?: string;
    errno?: number;
    driverError?: { code?: string; errno?: number };
  } | null;
  return {
    code: e?.code ?? e?.driverError?.code,
    errno: e?.errno ?? e?.driverError?.errno,
  };
}

/** Trùng khoá UNIQUE (ER_DUP_ENTRY / 1062) - request song song đã chèn đúng bản ghi này trước. */
export function isDuplicateEntryError(err: unknown): boolean {
  const { code, errno } = readCode(err);
  return code === 'ER_DUP_ENTRY' || errno === 1062;
}

/** Xoá dòng còn bị FK RESTRICT tham chiếu (ER_ROW_IS_REFERENCED_2 / 1451). */
export function isRowReferencedError(err: unknown): boolean {
  const { code, errno } = readCode(err);
  return (
    code === 'ER_ROW_IS_REFERENCED_2' ||
    code === 'ER_ROW_IS_REFERENCED' ||
    errno === 1451 ||
    errno === 1217
  );
}
