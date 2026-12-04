import { beforeEach, describe, expect, it } from 'vitest';
import { clearSidebarOpenState, ensureGroupOpen, nextOpenGroups, readOpenGroups, writeOpenGroups } from './sidebar-open';

describe('nhớ nhóm Sidebar đang mở (#8)', () => {
  beforeEach(() => localStorage.clear());
  it('lưu/đọc theo từng user; xoá khi đăng xuất', () => {
    expect(readOpenGroups(1)).toBeNull();
    writeOpenGroups(1, ['data', 'work']);
    writeOpenGroups(2, ['org']);
    expect(readOpenGroups(1)).toEqual(['data', 'work']);
    expect(readOpenGroups(2)).toEqual(['org']);
    localStorage.setItem('khac', '1');
    clearSidebarOpenState();
    expect(readOpenGroups(1)).toBeNull();
    expect(localStorage.getItem('khac')).toBe('1');
  });
  it('dữ liệu hỏng -> null', () => {
    localStorage.setItem('az-sidebar-open:1', '{x');
    expect(readOpenGroups(1)).toBeNull();
  });
  it('accordion: chỉ giữ nhóm vừa mở', () => {
    expect(nextOpenGroups(['a'], ['a', 'b'], false)).toEqual(['a', 'b']);
    expect(nextOpenGroups(['a'], ['a', 'b'], true)).toEqual(['b']);
    expect(nextOpenGroups(['a'], [], true)).toEqual([]);
  });
  it('vào trang ở nhóm đang đóng -> mở thêm nhóm đó', () => {
    expect(ensureGroupOpen(['a'], 'b', false)).toEqual(['a', 'b']);
    expect(ensureGroupOpen(['a'], 'b', true)).toEqual(['b']);
    expect(ensureGroupOpen(['a'], 'a', false)).toEqual(['a']);
    expect(ensureGroupOpen(['a'], undefined, false)).toEqual(['a']);
  });
});
