/** Audit 14/12/2026 - PAGE-LIMIT-01 / SORT-01 (AZ-Workbase Skills/SYSTEM_AUDIT_CASES.md). */
import { safeLimit, safePage, safeSortOrder } from './pagination.util';

describe('pagination.util', () => {
  it('safePage: âm / 0 / chữ / rỗng -> mặc định 1 (trước đây OFFSET âm/NaN -> 500)', () => {
    expect(safePage('-1')).toBe(1);
    expect(safePage('0')).toBe(1);
    expect(safePage('abc')).toBe(1);
    expect(safePage(undefined)).toBe(1);
    expect(safePage('3')).toBe(3);
    expect(safePage(4)).toBe(4);
  });

  it('safeLimit: chặn trần, giá trị rác về mặc định', () => {
    expect(safeLimit('100000')).toBe(100);
    expect(safeLimit('100000', 20, 500)).toBe(500);
    expect(safeLimit('0')).toBe(20);
    expect(safeLimit('abc', 15)).toBe(15);
    expect(safeLimit('50')).toBe(50);
  });

  it('safeSortOrder: nhận asc/desc chữ thường, giá trị lạ về mặc định (trước đây TypeORMError 500)', () => {
    expect(safeSortOrder('asc')).toBe('ASC');
    expect(safeSortOrder('Desc')).toBe('DESC');
    expect(safeSortOrder('__proto__')).toBe('DESC');
    expect(safeSortOrder(undefined, 'ASC')).toBe('ASC');
  });
});
