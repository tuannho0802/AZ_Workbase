/**
 * #8 Nhớ nhóm Sidebar đang mở (PLAN_USER_SETTINGS_V2 GĐ D). Lưu localStorage THEO THIẾT BỊ + theo user
 * (`az-sidebar-open:<userId>` = mảng id nhóm) - không gửi BE để bấm mở/đóng không phát sinh request.
 * Đăng xuất -> `clearSidebarOpenState()` (máy dùng chung không giữ trạng thái người trước).
 */
const PREFIX = 'az-sidebar-open:';

const ls = (): Storage | null => {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    return null;
  }
};

export function readOpenGroups(userId: number): string[] | null {
  try {
    const raw = ls()?.getItem(PREFIX + userId);
    if (!raw) return null;
    const v = JSON.parse(raw);
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').slice(0, 40) : null;
  } catch {
    return null;
  }
}

export function writeOpenGroups(userId: number, ids: string[]) {
  try {
    ls()?.setItem(PREFIX + userId, JSON.stringify(ids));
  } catch {
    // hết dung lượng / chế độ riêng tư - bỏ qua, chỉ là tiện ích
  }
}

export function clearSidebarOpenState() {
  const s = ls();
  if (!s) return;
  try {
    for (let i = s.length - 1; i >= 0; i--) {
      const k = s.key(i);
      if (k?.startsWith(PREFIX)) s.removeItem(k);
    }
  } catch {
    // bỏ qua
  }
}

/** antd Menu báo danh sách nhóm mở mới -> áp chế độ "Chỉ mở 1 nhóm" (giữ nhóm vừa mở). */
export function nextOpenGroups(prev: string[], next: string[], accordion: boolean): string[] {
  if (!accordion) return next;
  const added = next.filter((k) => !prev.includes(k));
  return added.length ? [added[added.length - 1]] : next.slice(-1);
}

/** Vào trang thuộc nhóm đang đóng -> mở thêm nhóm đó (accordion: chỉ còn nhóm đó). */
export function ensureGroupOpen(open: string[], groupId: string | undefined, accordion: boolean): string[] {
  if (!groupId || open.includes(groupId)) return open;
  return accordion ? [groupId] : [...open, groupId];
}
