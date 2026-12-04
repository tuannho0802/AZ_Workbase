import { describe, expect, it } from 'vitest';
import { DEFAULT_SIDEBAR_GROUPS, MAX_FAVORITES, OTHER_GROUP_ID, groupItems, newGroupId, normalizeSidebarConfig, orderItems, resolveSidebar, toggleFavorite } from './sidebar';
import { NAV_ITEMS } from '../nav-config';

const items = (keys: string[]) => keys.map((key) => ({ key }));

describe('sidebar - danh sách phẳng', () => {
  it('chưa cấu hình -> giữ nguyên thứ tự mặc định', () => {
    const src = items(['a', 'b', 'c']);
    expect(resolveSidebar(src, null)).toEqual({ mode: 'flat', items: src, favorites: [] });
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

describe('v2: ẩn mục + Yêu thích (GĐ D)', () => {
  const its = (keys: string[]) => keys.map((key) => ({ key }));
  it('mục ẩn biến mất khỏi Sidebar; cai-dat không ẩn được', () => {
    const r = resolveSidebar(its(['customers', 'users', 'cai-dat']), { order: [], groupsEnabled: false, groups: null, hidden: ['users', 'cai-dat'] });
    expect(r.mode === 'flat' && r.items.map((i) => i.key)).toEqual(['customers', 'cai-dat']);
  });
  it('mục ghim lên nhóm Yêu thích theo thứ tự ghim, không lặp lại bên dưới; ghim thắng ẩn', () => {
    const r = resolveSidebar(its(['customers', 'users', 'reports']), {
      order: [],
      groupsEnabled: false,
      groups: null,
      favorites: ['reports', 'customers'],
      hidden: ['customers'],
    });
    expect(r.favorites.map((i) => i.key)).toEqual(['reports', 'customers']);
    expect(r.mode === 'flat' && r.items.map((i) => i.key)).toEqual(['users']);
  });
  it('ghim mục KHÔNG có quyền (không nằm trong items) -> bị bỏ', () => {
    const r = resolveSidebar(its(['customers']), { order: [], groupsEnabled: false, groups: null, favorites: ['phan-quyen', 'customers'] });
    expect(r.favorites.map((i) => i.key)).toEqual(['customers']);
  });
  it('nhóm hết mục sau khi ẩn/ghim -> không hiện nhóm', () => {
    const r = resolveSidebar(its(['customers', 'chia-data', 'users']), {
      order: [],
      groupsEnabled: true,
      groups: null,
      hidden: ['chia-data'],
      favorites: ['customers'],
    });
    expect(r.mode === 'groups' && r.groups.map((g) => g.id)).toEqual(['org']);
  });
  it('cấu hình v1 (không có hidden/favorites) vẫn đọc được', () => {
    expect(normalizeSidebarConfig({ order: ['a'], groupsEnabled: true, groups: null })).toEqual({ order: ['a'], groupsEnabled: true, groups: null, hidden: [], favorites: [] });
  });
  it('tối đa 8 mục ghim; toggleFavorite thêm/bỏ, đủ 8 thì trả null', () => {
    const eight = Array.from({ length: 8 }, (_, i) => `p${i}`);
    expect(normalizeSidebarConfig({ order: [], groupsEnabled: false, groups: null, favorites: [...eight, 'p9'] }).favorites).toHaveLength(MAX_FAVORITES);
    expect(toggleFavorite({ order: [], groupsEnabled: false, groups: null, favorites: eight }, 'x')).toBeNull();
    expect(toggleFavorite(null, 'users')!.favorites).toEqual(['users']);
    expect(toggleFavorite({ order: [], groupsEnabled: false, groups: null, favorites: ['users'], hidden: [] }, 'users')!.favorites).toEqual([]);
    expect(toggleFavorite({ order: [], groupsEnabled: false, groups: null, hidden: ['users'] }, 'users')!.hidden).toEqual([]);
  });
});
