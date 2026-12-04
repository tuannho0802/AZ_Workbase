import { EVENT_CATALOG } from './event-catalog';
import {
  ALL_PUSH_KEYS,
  CHECKLIST_PUSH_KEYS,
  isPushAllowed,
  moduleOfEvent,
  PUSH_MODULES,
  pushKeyFor,
  sanitizeDisabledKeys,
  visiblePushModules,
} from './push-catalog';

describe('push-catalog', () => {
  it('HỢP ĐỒNG: mọi sự kiện trong EVENT_CATALOG đều có khoá đẩy (checklist tách 5 khoá con)', () => {
    for (const type of Object.keys(EVENT_CATALOG)) {
      if (type === 'task.checklist_changed') {
        for (const k of CHECKLIST_PUSH_KEYS) expect(ALL_PUSH_KEYS.has(k)).toBe(true);
      } else {
        expect({ type, has: ALL_PUSH_KEYS.has(type) }).toEqual({ type, has: true });
      }
    }
  });

  it('không trùng khoá giữa các Module', () => {
    const all = PUSH_MODULES.flatMap((m) => m.groups.flatMap((g) => g.keys.map((k) => k.key)));
    expect(new Set(all).size).toBe(all.length);
  });

  it('pushKeyFor: checklist lấy params.pushKey hợp lệ, sai -> null', () => {
    expect(pushKeyFor('task.status_changed')).toBe('task.status_changed');
    expect(pushKeyFor('task.checklist_changed', { pushKey: 'task.checklist.checked' })).toBe('task.checklist.checked');
    expect(pushKeyFor('task.checklist_changed', { pushKey: 'xxx' })).toBeNull();
    expect(pushKeyFor('task.checklist_changed')).toBeNull();
  });

  it('moduleOfEvent', () => {
    expect(moduleOfEvent('customer.updated')).toBe('customer');
    expect(moduleOfEvent('task.checklist_changed')).toBe('task');
    expect(moduleOfEvent('fanpage.silent')).toBe('fanpage');
    expect(moduleOfEvent('manual.broadcast')).toBe('manual');
    expect(moduleOfEvent('unknown.event')).toBeNull();
    expect(moduleOfEvent('task.brand_new_event')).toBe('task'); // chưa có trong danh mục -> theo tiền tố
  });

  it('isPushAllowed: mặc định bật; tắt khoá; tắt cả Module', () => {
    expect(isPushAllowed([], 'task.status_changed', 'task.status_changed')).toBe(true);
    expect(isPushAllowed(null, 'task.status_changed', 'task.status_changed')).toBe(true);
    expect(isPushAllowed(['task.status_changed'], 'task.status_changed', 'task.status_changed')).toBe(false);
    expect(isPushAllowed(['module:task'], 'task.locked', 'task.locked')).toBe(false);
    expect(isPushAllowed(['module:task'], 'customer.updated', 'customer.updated')).toBe(true);
  });

  it('isPushAllowed checklist: tắt riêng tick; không rõ khoá con -> còn khoá checklist nào bật là đẩy', () => {
    const off = ['task.checklist.checked'];
    expect(isPushAllowed(off, 'task.checklist_changed', 'task.checklist.checked')).toBe(false);
    expect(isPushAllowed(off, 'task.checklist_changed', 'task.checklist.added')).toBe(true);
    expect(isPushAllowed(off, 'task.checklist_changed', null)).toBe(true);
    expect(isPushAllowed([...CHECKLIST_PUSH_KEYS], 'task.checklist_changed', null)).toBe(false);
    expect(isPushAllowed(['module:task'], 'task.checklist_changed', null)).toBe(false);
  });

  it('sanitizeDisabledKeys: bỏ khoá lạ / trùng / không phải chuỗi', () => {
    expect(sanitizeDisabledKeys(['task.locked', 'task.locked', 'module:task', 'module:hack', 'x', 5, null])).toEqual(['task.locked', 'module:task']);
    expect(sanitizeDisabledKeys('task.locked')).toEqual([]);
  });

  it('visiblePushModules theo quyền (Thông báo từ quản lý luôn có)', () => {
    expect(visiblePushModules(() => false).map((m) => m.key)).toEqual(['manual']);
    expect(visiblePushModules((p) => p === 'customers.view').map((m) => m.key)).toEqual(['customer', 'manual']);
    expect(visiblePushModules(() => true)).toHaveLength(4);
  });
});
