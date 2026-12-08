/**
 * Danh mục KHOÁ ĐẨY theo Module (PLAN_PUSH_NOTIFICATIONS mục 5) - người dùng bật/tắt từng khoá trong
 * Cài đặt > Thông báo đẩy. Lưu "cái TẮT" (`push_settings.disabled_keys`) -> khoá mới thêm sau mặc định BẬT.
 * `module:<key>` trong danh sách tắt = tắt cả Module. Module chỉ hiện / chỉ đẩy khi người dùng có `permission`.
 *
 * Khoá thường = `event_type`. Riêng `task.checklist_changed` (trong app GỘP 1 dòng) tách thành 5 khoá con qua
 * `params.pushKey` do `PeriodicTaskChecklistItemsService` truyền vào. Thông báo nhận với vai trò NGƯỜI GIÁM SÁT dùng
 * module `supervisor` riêng (xem `SUPERVISOR_PUSH_KEY_OF`) -> tắt riêng phần giám sát, vẫn nhận việc của chính mình.
 */
export type PushModuleKey =
  | 'customer'
  | 'task'
  | 'fanpage'
  | 'manual'
  | 'supervisor';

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
  /** Chỉ hiện cho người đang là NGƯỜI GIÁM SÁT Task (có cấu hình giám sát đang bật). */
  onlySupervisors?: boolean;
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
        keys: [
          { key: 'task.feedback_added', label: 'Feedback mới' },
          { key: 'task.feedback_updated', label: 'Sửa feedback' },
          { key: 'task.feedback_deleted', label: 'Xoá feedback' },
        ],
      },
      {
        label: 'Liên kết Task',
        keys: [
          { key: 'task.parent_linked', label: 'Liên kết vào Task cha' },
          { key: 'task.parent_unlinked', label: 'Gỡ khỏi Task cha' },
        ],
      },
      {
        label: 'Khoá & xoá',
        keys: [
          {
            key: 'task.locked',
            label: 'Khoá Task (kể cả tự khoá khi quá hạn)',
          },
          { key: 'task.unlocked', label: 'Mở khoá Task' },
          { key: 'task.deleted', label: 'Xoá Task' },
          { key: 'task.restored', label: 'Khôi phục Task từ thùng rác' },
        ],
      },
      {
        label: 'Hạn & quá hạn',
        keys: [
          {
            key: 'task.deadline_reminder',
            label: 'Nhắc Task sắp đến hạn (18:00)',
          },
          { key: 'task.deadline_passed', label: 'Task vừa hết hạn mà chưa xong' },
          { key: 'task.overdue', label: 'Task bị đánh dấu quá hạn' },
        ],
      },
    ],
  },
  {
    key: 'supervisor',
    label: 'Giám sát Công việc',
    permission: 'periodic_tasks.view',
    onlySupervisors: true,
    groups: [
      {
        label: 'Thông báo với vai trò người giám sát',
        keys: [
          {
            key: 'supervisor.assignment',
            label: 'Tạo Task, đổi người phụ trách, chuyển phòng ban',
          },
          { key: 'supervisor.status', label: 'Đổi trạng thái' },
          {
            key: 'supervisor.content',
            label: 'Nội dung, checklist, feedback, liên kết',
          },
          { key: 'supervisor.deadline', label: 'Nhắc hạn & quá hạn' },
          {
            key: 'supervisor.lifecycle',
            label: 'Khoá, mở khoá, xoá, khôi phục',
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
          {
            key: 'customer.bulk_status_changed',
            label: 'Đổi trạng thái hàng loạt',
          },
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
      {
        label: 'Bot KPI Fanpage',
        keys: [
          { key: 'fanpage_kpi.bot_account', label: 'Tài khoản Facebook của bot bị đăng xuất / bắt xác minh' },
          { key: 'fanpage_kpi.bot_alert', label: 'Sự cố bot: mất liên lạc, lỡ lịch quét, lượt quét lỗi' },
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

/** Quan hệ "người giám sát" (khớp `RecipientRelation.TASK_SUPERVISOR` - không import để tránh vòng phụ thuộc). */
export const SUPERVISOR_RELATION = 'TASK_SUPERVISOR';

/** Sự kiện Task -> khoá đẩy khi nhận với vai trò NGƯỜI GIÁM SÁT. Sự kiện Task mới chưa phân loại -> `supervisor.content`. */
export const SUPERVISOR_PUSH_KEY_OF: Readonly<Record<string, string>> = {
  'task.created': 'supervisor.assignment',
  'task.primary_changed': 'supervisor.assignment',
  'task.secondary_added': 'supervisor.assignment',
  'task.secondary_removed': 'supervisor.assignment',
  'task.department_changed': 'supervisor.assignment',
  'task.status_changed': 'supervisor.status',
  'task.updated': 'supervisor.content',
  'task.customer_linked': 'supervisor.content',
  'task.customer_unlinked': 'supervisor.content',
  'task.checklist_changed': 'supervisor.content',
  'task.feedback_added': 'supervisor.content',
  'task.feedback_updated': 'supervisor.content',
  'task.feedback_deleted': 'supervisor.content',
  'task.parent_linked': 'supervisor.content',
  'task.parent_unlinked': 'supervisor.content',
  'task.deadline_reminder': 'supervisor.deadline',
  'task.deadline_passed': 'supervisor.deadline',
  'task.overdue': 'supervisor.deadline',
  'task.locked': 'supervisor.lifecycle',
  'task.unlocked': 'supervisor.lifecycle',
  'task.deleted': 'supervisor.lifecycle',
  'task.restored': 'supervisor.lifecycle',
};

/** Khoá đẩy của 1 thông báo. Checklist không rõ khoá con (dữ liệu cũ) -> null (xem `isPushTargetAllowed`). */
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

export interface PushTarget {
  module: PushModuleKey | null;
  /** null = checklist không rõ khoá con (dữ liệu cũ / đã gộp nhiều lần) - xem `isPushTargetAllowed`. */
  key: string | null;
}

/**
 * Module + khoá đẩy của 1 thông báo đã giao: theo sự kiện, khoá con checklist (`pushKey`) và VAI TRÒ người nhận
 * (`relation` = TASK_SUPERVISOR -> module `supervisor`). `pushKey` không truyền -> tính từ `eventType`.
 */
export function pushTargetFor(n: {
  eventType: string;
  pushKey?: string | null;
  relation?: string | null;
}): PushTarget {
  if (n.relation === SUPERVISOR_RELATION && n.eventType.startsWith('task.')) {
    return {
      module: 'supervisor',
      key: SUPERVISOR_PUSH_KEY_OF[n.eventType] ?? 'supervisor.content',
    };
  }
  return {
    module: moduleOfEvent(n.eventType),
    key: n.pushKey !== undefined ? n.pushKey : pushKeyFor(n.eventType),
  };
}

/**
 * Được đẩy theo danh sách TẮT không: `module:<m>` tắt cả Module; khoá bị tắt; checklist không rõ khoá con -> đẩy nếu
 * CÒN ÍT NHẤT 1 khoá checklist bật. Sự kiện chưa có trong danh mục -> theo Module của nó, mặc định bật.
 */
export function isPushTargetAllowed(
  disabledKeys: readonly string[] | null | undefined,
  eventType: string,
  target: PushTarget,
): boolean {
  const off = new Set(disabledKeys ?? []);
  if (target.module && off.has(moduleToken(target.module))) return false;
  if (target.key === null) {
    return eventType === 'task.checklist_changed'
      ? CHECKLIST_PUSH_KEYS.some((k) => !off.has(k))
      : true;
  }
  return !off.has(target.key);
}

/** Dạng rút gọn cho người nhận KHÔNG phải người giám sát (giữ tương thích). */
export function isPushAllowed(
  disabledKeys: readonly string[] | null | undefined,
  eventType: string,
  key: string | null,
): boolean {
  return isPushTargetAllowed(disabledKeys, eventType, {
    module: moduleOfEvent(eventType),
    key,
  });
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

/** Module người dùng được thấy theo quyền (Module "Giám sát Công việc" chỉ cho người đang là người giám sát). */
export function visiblePushModules(
  can: (permission: string) => boolean,
  opts: { isSupervisor?: boolean } = {},
): PushModuleDef[] {
  return PUSH_MODULES.filter(
    (m) =>
      (!m.permission || can(m.permission)) &&
      (!m.onlySupervisors || opts.isSupervisor === true),
  );
}
