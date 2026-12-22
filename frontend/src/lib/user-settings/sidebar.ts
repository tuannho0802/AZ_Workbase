/**
 * Cấu hình Sidebar cá nhân (trang Cài đặt > Sidebar) - logic THUẦN, dùng chung cho Sidebar thật (dashboard layout)
 * và màn kéo thả ở trang Cài đặt. Dữ liệu lưu ở BE (`user_preferences.sidebar_config`).
 *
 * - Nhóm TẮT (mặc định): 1 danh sách phẳng, thứ tự theo `order` (mục chưa có trong `order` - vd trang mới thêm sau -
 *   giữ thứ tự mặc định và nối vào cuối).
 * - Nhóm BẬT: các nhóm theo `groups` (null = nhóm mặc định hệ thống `DEFAULT_SIDEBAR_GROUPS`). Mục không thuộc nhóm
 *   nào được gom vào nhóm "Khác" ở cuối. Nhóm rỗng (do user không có quyền xem mục nào trong nhóm) bị ẩn.
 * Quyền xem từng mục vẫn do `getVisibleNavItems` quyết định - cấu hình ở đây chỉ SẮP XẾP, không làm lộ mục bị ẩn.
 *
 * v2 (PLAN_USER_SETTINGS_V2 GĐ D):
 * - `hidden`: mục ẩn khỏi Sidebar (vẫn có ở Trang chủ + Ctrl+K). `cai-dat` không bao giờ bị ẩn.
 * - `favorites`: mục ghim (≤ 8, theo thứ tự) - hiện ở nhóm "Yêu thích" ngay dưới Trang chủ, KHÔNG lặp lại bên dưới
 *   (antd Menu không cho trùng key). Ghim thắng ẩn. Mục ghim mà user không còn quyền -> tự biến mất.
 */
export interface SidebarGroupConfig {
  id: string;
  name: string;
  keys: string[];
}

export interface SidebarConfig {
  order: string[];
  groupsEnabled: boolean;
  groups: SidebarGroupConfig[] | null;
  /** v2 - bản lưu trước GĐ D không có (đọc như rỗng). */
  v?: 2;
  hidden?: string[];
  favorites?: string[];
}

export type NormalizedSidebarConfig = Required<Omit<SidebarConfig, 'v'>> & { groups: SidebarGroupConfig[] | null };

export const EMPTY_SIDEBAR_CONFIG: NormalizedSidebarConfig = { order: [], groupsEnabled: false, groups: null, hidden: [], favorites: [] };

export const MAX_FAVORITES = 8;
/** Mục không được ẩn - luôn còn đường quay lại trang Cài đặt để hiện lại. */
export const UNHIDEABLE_KEYS: readonly string[] = ['cai-dat'];
export const canHide = (key: string) => !UNHIDEABLE_KEYS.includes(key);

export const OTHER_GROUP_ID = 'other';
export const OTHER_GROUP_NAME = 'Khác';

/** Nhóm mặc định của hệ thống (theo vùng chức năng). */
export const DEFAULT_SIDEBAR_GROUPS: SidebarGroupConfig[] = [
  { id: 'market', name: 'Thị trường', keys: ['tin-tuc'] },
  { id: 'data', name: 'Khách hàng & Data', keys: ['customers', 'chia-data', 'trash-can'] },
  { id: 'work', name: 'Công việc', keys: ['cong-viec-dinh-ky', 'lich-su-cong-viec', 'hieu-suat-cong-viec', 'quan-ly-trang-thai-cong-viec'] },
  { id: 'leave', name: 'Nhân sự & Nghỉ phép', keys: ['nghi-phep', 'duyet-phep', 'quan-ly-loai-phep', 'attendance-device'] },
  { id: 'notify', name: 'Thông báo', keys: ['thong-bao', 'thong-bao-gui', 'thong-bao-da-gui'] },
  { id: 'reports', name: 'Báo cáo', keys: ['reports', 'bao-cao-kpi-fanpage', 'invalid-data-report'] },
  { id: 'marketing', name: 'Fanpage & Marketing', keys: ['fanpage', 'quan-ly-utm', 'nguon-media', 'nhom-lien-ket'] },
  { id: 'org', name: 'Tổ chức', keys: ['users', 'phong-ban', 'vi-tri', 'quan-ly-phu-trach', 'phan-quyen', 'quan-ly-status-khach'] },
  { id: 'system', name: 'Hệ thống', keys: ['audit-logs', 'security-activity', 'system-health', 'storage-img'] },
  { id: 'tools', name: 'Công cụ', keys: ['cong-cu-tai-lieu'] },
  { id: 'personal', name: 'Cá nhân', keys: ['profile', 'nhom-toi-quan-ly', 'huong-dan', 'cai-dat'] },
];

const strArr = (v: unknown): string[] => (Array.isArray(v) ? v.filter((k): k is string => typeof k === 'string') : []);

export function normalizeSidebarConfig(raw: Partial<SidebarConfig> | null | undefined): NormalizedSidebarConfig {
  if (!raw) return { ...EMPTY_SIDEBAR_CONFIG };
  const favorites = [...new Set(strArr(raw.favorites))].slice(0, MAX_FAVORITES);
  return {
    order: strArr(raw.order),
    groupsEnabled: raw.groupsEnabled === true,
    groups: Array.isArray(raw.groups) ? raw.groups : null,
    favorites,
    hidden: [...new Set(strArr(raw.hidden))].filter((k) => canHide(k) && !favorites.includes(k)),
  };
}

/** Sắp xếp danh sách phẳng theo `order`; mục không có trong `order` giữ thứ tự gốc, nối vào cuối. */
export function orderItems<T extends { key: string }>(items: T[], order: string[]): T[] {
  const pos = new Map(order.map((k, i) => [k, i]));
  const known = items.filter((i) => pos.has(i.key)).sort((a, b) => pos.get(a.key)! - pos.get(b.key)!);
  const rest = items.filter((i) => !pos.has(i.key));
  return [...known, ...rest];
}

export interface ResolvedGroup<T> {
  id: string;
  name: string;
  items: T[];
}

/**
 * Chia các mục (ĐÃ lọc quyền) vào nhóm. `keepEmpty` = giữ cả nhóm rỗng (dùng ở màn chỉnh sửa để còn kéo mục vào).
 * Mục không thuộc nhóm nào -> nhóm "Khác" (luôn ở cuối, chỉ hiện khi có mục, trừ khi keepEmpty và đã có trong config).
 */
export function groupItems<T extends { key: string }>(
  items: T[],
  groups: SidebarGroupConfig[] | null,
  keepEmpty = false,
): ResolvedGroup<T>[] {
  const src = groups ?? DEFAULT_SIDEBAR_GROUPS;
  const byKey = new Map(items.map((i) => [i.key, i]));
  const used = new Set<string>();
  const out: ResolvedGroup<T>[] = [];
  for (const g of src) {
    if (g.id === OTHER_GROUP_ID) continue;
    const gi: T[] = [];
    for (const k of g.keys) {
      const it = byKey.get(k);
      if (it && !used.has(k)) {
        used.add(k);
        gi.push(it);
      }
    }
    if (gi.length || keepEmpty) out.push({ id: g.id, name: g.name, items: gi });
  }
  const otherCfg = src.find((g) => g.id === OTHER_GROUP_ID);
  const otherOrdered = otherCfg ? orderItems(items.filter((i) => !used.has(i.key)), otherCfg.keys) : items.filter((i) => !used.has(i.key));
  if (otherOrdered.length || (keepEmpty && otherCfg)) {
    out.push({ id: OTHER_GROUP_ID, name: otherCfg?.name || OTHER_GROUP_NAME, items: otherOrdered });
  }
  return out;
}

export type ResolvedSidebar<T> = ({ mode: 'flat'; items: T[] } | { mode: 'groups'; groups: ResolvedGroup<T>[] }) & {
  /** Mục ghim (đã lọc quyền), theo thứ tự ghim. */
  favorites: T[];
};

/**
 * `items` = các mục ĐÃ lọc quyền. Bỏ mục ẩn + mục ghim khỏi phần thân (mục ghim nằm ở `favorites`); nhóm hết mục
 * (do ẩn/ghim hết) thì không hiện.
 */
export function resolveSidebar<T extends { key: string }>(items: T[], config: SidebarConfig | null | undefined): ResolvedSidebar<T> {
  const cfg = normalizeSidebarConfig(config);
  const byKey = new Map(items.map((i) => [i.key, i]));
  const favorites = cfg.favorites.map((k) => byKey.get(k)).filter((i): i is T => !!i);
  const skip = new Set([...cfg.hidden, ...favorites.map((i) => i.key)]);
  const body = items.filter((i) => !skip.has(i.key));
  if (!cfg.groupsEnabled) return { mode: 'flat', items: orderItems(body, cfg.order), favorites };
  return { mode: 'groups', groups: groupItems(body, cfg.groups), favorites };
}

/** Ghim/bỏ ghim 1 mục (dùng ở Ctrl+K). Trả về cấu hình mới, hoặc null khi đã đủ 8 mục ghim. */
export function toggleFavorite(config: SidebarConfig | null | undefined, key: string): SidebarConfig | null {
  const cfg = normalizeSidebarConfig(config);
  if (cfg.favorites.includes(key)) return { v: 2, ...cfg, favorites: cfg.favorites.filter((k) => k !== key) };
  if (cfg.favorites.length >= MAX_FAVORITES) return null;
  return { v: 2, ...cfg, favorites: [...cfg.favorites, key], hidden: cfg.hidden.filter((k) => k !== key) };
}

/** Tạo id nhóm mới không trùng. */
export function newGroupId(existing: { id: string }[]): string {
  let n = existing.length + 1;
  const ids = new Set(existing.map((g) => g.id));
  while (ids.has(`g${n}`)) n++;
  return `g${n}`;
}
