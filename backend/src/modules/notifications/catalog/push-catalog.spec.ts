import { EVENT_CATALOG, RecipientRelation } from './event-catalog';
import {
  ALL_PUSH_KEYS,
  CHECKLIST_PUSH_KEYS,
  isPushAllowed,
  moduleOfEvent,
  PUSH_MODULES,
  pushKeyFor,
  pushTargetFor,
  SUPERVISOR_PUSH_KEY_OF,
  isPushTargetAllowed,
  sanitizeDisabledKeys,
  visiblePushModules,
} from './push-catalog';

describe('push-catalog', () => {
  it('HỢP ĐỒNG: mọi sự kiện trong EVENT_CATALOG đều có khoá đẩy (checklist tách 5 khoá con; người giám sát có khoá riêng)', () => {
    for (const [type, def] of Object.entries(EVENT_CATALOG)) {
      const nonSupervisor = def.relations.filter((r) => r !== RecipientRelation.TASK_SUPERVISOR);
      if (type === 'task.checklist_changed') {
        for (const k of CHECKLIST_PUSH_KEYS) expect(ALL_PUSH_KEYS.has(k)).toBe(true);
      } else if (nonSupervisor.length) {
        expect({ type, has: ALL_PUSH_KEYS.has(type) }).toEqual({ type, has: true });
      }
      if (def.relations.includes(RecipientRelation.TASK_SUPERVISOR)) {
        const key = SUPERVISOR_PUSH_KEY_OF[type];
        expect({ type, key: !!key && ALL_PUSH_KEYS.has(key) }).toEqual({ type, key: true });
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

  it('người giám sát: thông báo nhận với vai trò giám sát dùng module + khoá riêng', () => {
    const sup = pushTargetFor({ eventType: 'task.status_changed', relation: 'TASK_SUPERVISOR' });
    expect(sup).toEqual({ module: 'supervisor', key: 'supervisor.status' });
    expect(pushTargetFor({ eventType: 'task.status_changed', relation: 'TASK_PRIMARY_ASSIGNEE' })).toEqual({ module: 'task', key: 'task.status_changed' });
    expect(pushTargetFor({ eventType: 'task.brand_new', relation: 'TASK_SUPERVISOR' })).toEqual({ module: 'supervisor', key: 'supervisor.content' });
    // tắt riêng phần giám sát -> vẫn nhận việc của mình
    expect(isPushTargetAllowed(['module:supervisor'], 'task.status_changed', sup)).toBe(false);
    expect(isPushTargetAllowed(['module:supervisor'], 'task.status_changed', pushTargetFor({ eventType: 'task.status_changed' }))).toBe(true);
    expect(isPushTargetAllowed(['supervisor.status'], 'task.status_changed', sup)).toBe(false);
    expect(isPushTargetAllowed(['task.status_changed'], 'task.status_changed', sup)).toBe(true);
  });

  it('Module "Giám sát Công việc" chỉ hiện cho người đang là người giám sát', () => {
    expect(visiblePushModules(() => true).map((m) => m.key)).not.toContain('supervisor');
    expect(visiblePushModules(() => true, { isSupervisor: true }).map((m) => m.key)).toContain('supervisor');
    expect(visiblePushModules(() => false, { isSupervisor: true }).map((m) => m.key)).toEqual(['manual']);
  });
});
