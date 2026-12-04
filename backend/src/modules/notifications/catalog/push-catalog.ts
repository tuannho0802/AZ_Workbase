/**
 * Danh mục KHOÁ ĐẨY theo Module (PLAN_PUSH_NOTIFICATIONS mục 5) - người dùng bật/tắt từng khoá trong
 * Cài đặt > Thông báo đẩy. Lưu "cái TẮT" (`push_settings.disabled_keys`) -> khoá mới thêm sau mặc định BẬT.
 * `module:<key>` trong danh sách tắt = tắt cả Module. Module chỉ hiện / chỉ đẩy khi người dùng có `permission`.
 *
 * Khoá thường = `event_type`. Riêng `task.checklist_changed` (trong app GỘP 1 dòng) tách thành 5 khoá con qua
 * `params.pushKey` do `PeriodicTaskChecklistItemsService` truyền vào.
 */
export type PushModuleKey = 'customer' | 'task' | 'fanpage' | 'manual';

export interface PushKeyDef {
  key: string;
  label: string;
}
export interface PushGroupDef {
  label: string;
  keys: PushKeyDef[];
}
export interface PushModuleDef {
  key: PushModuleKey;
  label: string;
  /** Quyền cần có để thấy / nhận Module này (null = mọi người). */
  permission: string | null;
  /** Cảnh báo khi tắt (vd thông báo từ quản lý). */
  warnOff?: string;
  groups: PushGroupDef[];
}

export const CHECKLIST_PUSH_KEYS = [
  'task.checklist.added',
  'task.checklist.updated',
  'task.checklist.removed',
  'task.checklist.checked',
  'task.checklist.unchecked',
] as const;
export type ChecklistPushKey = (typeof CHECKLIST_PUSH_KEYS)[number];

export const PUSH_MODULES: readonly PushModuleDef[] = [
  {
    key: 'task',
    label: 'Công việc định kỳ',
    permission: 'periodic_tasks.view',
    groups: [
      {
        label: 'Giao việc',
        keys: [
          { key: 'task.created', label: 'Tạo & giao Task cho bạn' },
          { key: 'task.primary_changed', label: 'Đổi người phụ trách chính' },
          { key: 'task.secondary_added', label: 'Thêm người phụ trách phụ' },
          { key: 'task.secondary_removed', label: 'Gỡ người phụ trách phụ' },
        ],
      },
      {
        label: 'Trạng thái',
        keys: [{ key: 'task.status_changed', label: 'Đổi trạng thái' }],
      },
      {
        label: 'Nội dung',
        keys: [
          { key: 'task.updated', label: 'Cập nhật thông tin Task' },
          { key: 'task.customer_linked', label: 'Liên kết khách hàng' },
          { key: 'task.customer_unlinked', label: 'Gỡ liên kết khách hàng' },
        ],
      },
      {
        label: 'Checklist',
        keys: [
          { key: 'task.checklist.added', label: 'Thêm mục checklist' },
          {
            key: 'task.checklist.updated',
            label: 'Sửa nội dung mục checklist',
          },
          { key: 'task.checklist.removed', label: 'Xoá mục checklist' },
          { key: 'task.checklist.checked', label: 'Tick mục checklist' },
          { key: 'task.checklist.unchecked', label: 'Bỏ tick mục checklist' },
        ],
      },
      {
        label: 'Feedback',
        keys: [{ key: 'task.feedback_added', label: 'Feedback mới' }],
      },
      {
        label: 'Khoá & xoá',
        keys: [
          { key: 'task.locked', label: 'Khoá Task' },
          { key: 'task.unlocked', label: 'Mở khoá Task' },
          { key: 'task.deleted', label: 'Xoá Task' },
        ],
      },
      {
        label: 'Nhắc hạn',
        keys: [
          {
            key: 'task.deadline_reminder',
            label: 'Nhắc Task sắp đến hạn (18:00)',
          },
        ],
      },
    ],
  },
  {
    key: 'customer',
    label: 'Khách hàng',
    permission: 'customers.view',
    groups: [
      {
        label: 'Giao khách',
        keys: [
          {
            key: 'customer.created',
            label: 'Khách mới được tạo & giao cho bạn',
          },
          { key: 'customer.assigned', label: 'Được giao khách hàng' },
          {
            key: 'customer.assignment_changed',
            label: 'Đổi người phụ trách khách',
          },
          { key: 'customer.assignment_reclaimed', label: 'Khách bị thu hồi' },
          { key: 'customer.owner_changed', label: 'Đổi Marketing phụ trách' },
        ],
      },
      {
        label: 'Nội dung',
        keys: [
          { key: 'customer.updated', label: 'Thông tin khách được cập nhật' },
          { key: 'customer.note_created', label: 'Ghi chú mới trên khách' },
          { key: 'customer.deleted', label: 'Khách bị xoá' },
        ],
      },
    ],
  },
  {
    key: 'fanpage',
    label: 'Fanpage',
    permission: 'fanpages.view',
    groups: [
      {
        label: 'Nhắc việc',
        keys: [
          { key: 'fanpage.silent', label: 'Page im lặng nhiều ngày' },
          {
            key: 'fanpage.weekly_at_risk',
            label: 'Nguy cơ không đạt KPI tuần',
          },
        ],
      },
    ],
  },
  {
    key: 'manual',
    label: 'Thông báo từ quản lý',
    permission: null,
    warnOff:
      'Tắt mục này bạn có thể bỏ lỡ thông báo quan trọng từ quản lý (vẫn xem được trong chuông thông báo).',
    groups: [
      {
        label: 'Thông báo',
        keys: [
          { key: 'manual.broadcast', label: 'Thông báo quản lý gửi tới bạn' },
        ],
      },
    ],
  },
];

const MODULE_OF_KEY = new Map<string, PushModuleKey>();
for (const m of PUSH_MODULES)
  for (const g of m.groups)
    for (const k of g.keys) MODULE_OF_KEY.set(k.key, m.key);
export const ALL_PUSH_KEYS: ReadonlySet<string> = new Set(MODULE_OF_KEY.keys());
const MODULE_KEYS: ReadonlySet<string> = new Set(
  PUSH_MODULES.map((m) => m.key),
);

export const moduleToken = (m: PushModuleKey) => `module:${m}`;

/** Khoá đẩy của 1 thông báo. Checklist không rõ khoá con (dữ liệu cũ) -> null (xem `isPushAllowed`). */
export function pushKeyFor(
  eventType: string,
  params?: Record<string, unknown> | null,
): string | null {
  if (eventType === 'task.checklist_changed') {
    const k = params?.pushKey;
    return typeof k === 'string' &&
      (CHECKLIST_PUSH_KEYS as readonly string[]).includes(k)
      ? k
      : null;
  }
  return eventType;
}

/** Module của sự kiện; sự kiện mới chưa có trong danh mục -> đoán theo tiền tố (`task.` / `customer.`...) để vẫn xét quyền. */
export function moduleOfEvent(eventType: string): PushModuleKey | null {
  if (eventType === 'task.checklist_changed') return 'task';
  const known = MODULE_OF_KEY.get(eventType);
  if (known) return known;
  const prefix = eventType.split('.')[0];
  return MODULE_KEYS.has(prefix) ? (prefix as PushModuleKey) : null;
}

/**
 * Khoá này có được đẩy theo danh sách tắt không. `key = null` cho checklist không rõ khoá con: đẩy nếu CÒN ÍT NHẤT 1
 * khoá checklist bật. Sự kiện không có trong danh mục (mới thêm ở BE, chưa phân loại) -> theo Module của nó, mặc định bật.
 */
export function isPushAllowed(
  disabledKeys: readonly string[] | null | undefined,
  eventType: string,
  key: string | null,
): boolean {
  const off = new Set(disabledKeys ?? []);
  const mod = moduleOfEvent(eventType);
  if (mod && off.has(moduleToken(mod))) return false;
  if (key === null && eventType === 'task.checklist_changed')
    return CHECKLIST_PUSH_KEYS.some((k) => !off.has(k));
  return !off.has(key ?? eventType);
}

/** Chỉ giữ khoá / `module:*` hợp lệ, bỏ trùng (giới hạn 200). */
export function sanitizeDisabledKeys(input: unknown): string[] {
  if (!Array.isArray(input)) return [];
  const out = new Set<string>();
  for (const v of input) {
    if (typeof v !== 'string') continue;
    if (
      ALL_PUSH_KEYS.has(v) ||
      (v.startsWith('module:') && MODULE_KEYS.has(v.slice(7)))
    )
      out.add(v);
    if (out.size >= 200) break;
  }
  return [...out];
}

/** Module người dùng được thấy theo quyền. */
export function visiblePushModules(
  can: (permission: string) => boolean,
): PushModuleDef[] {
  return PUSH_MODULES.filter((m) => !m.permission || can(m.permission));
}
