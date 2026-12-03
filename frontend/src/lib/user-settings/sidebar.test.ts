import { describe, expect, it } from 'vitest';
import { DEFAULT_SIDEBAR_GROUPS, OTHER_GROUP_ID, groupItems, newGroupId, orderItems, resolveSidebar } from './sidebar';
import { NAV_ITEMS } from '../nav-config';

const items = (keys: string[]) => keys.map((key) => ({ key }));

describe('sidebar - danh sách phẳng', () => {
  it('chưa cấu hình -> giữ nguyên thứ tự mặc định', () => {
    const src = items(['a', 'b', 'c']);
    expect(resolveSidebar(src, null)).toEqual({ mode: 'flat', items: src });
  });
  it('sắp theo order; mục mới (không có trong order) nối vào cuối; key lạ trong order bị bỏ qua', () => {
    expect(orderItems(items(['a', 'b', 'c', 'd']), ['c', 'zzz', 'a']).map((i) => i.key)).toEqual(['c', 'a', 'b', 'd']);
  });
  it('mục bị ẩn do thiếu quyền KHÔNG xuất hiện dù có trong order (cấu hình chỉ sắp xếp)', () => {
    expect(orderItems(items(['a']), ['secret', 'a']).map((i) => i.key)).toEqual(['a']);
  });
});

describe('sidebar - nhóm', () => {
  it('groupsEnabled=false (mặc định) -> không chia nhóm', () => {
    expect(resolveSidebar(items(['customers']), { order: [], groupsEnabled: false, groups: null }).mode).toBe('flat');
  });
  it('nhóm mặc định hệ thống: ẩn nhóm rỗng, mục không thuộc nhóm nào vào "Khác"', () => {
    const r = resolveSidebar(items(['customers', 'users', 'new-page']), { order: [], groupsEnabled: true, groups: null });
    expect(r.mode).toBe('groups');
    if (r.mode !== 'groups') return;
    expect(r.groups.map((g) => [g.id, g.items.map((i) => i.key)])).toEqual([
      ['data', ['customers']],
      ['org', ['users']],
      [OTHER_GROUP_ID, ['new-page']],
    ]);
  });
  it('nhóm tuỳ chỉnh: đúng thứ tự nhóm + thứ tự mục; 1 mục chỉ ở nhóm đầu tiên chứa nó', () => {
    const g = groupItems(items(['a', 'b', 'c']), [
      { id: 'x', name: 'X', keys: ['c', 'a'] },
      { id: 'y', name: 'Y', keys: ['a', 'b'] },
    ]);
    expect(g.map((x) => [x.name, x.items.map((i) => i.key)])).toEqual([
      ['X', ['c', 'a']],
      ['Y', ['b']],
    ]);
  });
  it('keepEmpty giữ nhóm rỗng cho màn chỉnh sửa', () => {
    expect(groupItems(items(['a']), [{ id: 'x', name: 'X', keys: [] }], true).map((g) => g.id)).toEqual(['x', OTHER_GROUP_ID]);
  });
  it('mọi trang trong menu đều thuộc 1 nhóm mặc định (thêm trang mới -> thêm vào DEFAULT_SIDEBAR_GROUPS)', () => {
    const grouped = new Set(DEFAULT_SIDEBAR_GROUPS.flatMap((g) => g.keys));
    expect(NAV_ITEMS.map((i) => i.key).filter((k) => !grouped.has(k))).toEqual([]);
  });
  it('newGroupId không trùng', () => {
    expect(newGroupId([{ id: 'g2' }, { id: 'g3' }])).toBe('g4');
  });
});
