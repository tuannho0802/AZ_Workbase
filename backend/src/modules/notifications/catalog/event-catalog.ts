/**
 * DANH MỤC SỰ KIỆN THÔNG BÁO (PLAN_NOTIFICATION_SYSTEM.md mục 4).
 *
 * Nguồn sự thật DUY NHẤT cho: event nào tồn tại, thuộc miền nào, gửi cho
 * những quan hệ (relation) nào, có "bắt buộc" (người dùng không tắt được) hay
 * "gộp khi chưa đọc" (coalesce) không, và câu chữ theo từng relation.
 *
 * ⚠️ PII: template CHỈ được dùng tên người thực hiện, tên khách/tiêu đề task,
 * số lượng, tên trạng thái. CẤM SĐT, email, số tiền (nguyên tắc 4). `params`
 * cũng bị lọc qua allowlist ở `sanitizeParams()`.
 *
 * Text thuần - FE render `white-space: pre-wrap`, không HTML/markdown.
 */

export enum NotificationCategory {
  CUSTOMER = 'customer',
  TASK = 'task',
  MANUAL = 'manual',
}

export enum RecipientRelation {
  // Customer
  CUSTOMER_PRIMARY_SALES = 'CUSTOMER_PRIMARY_SALES',
  CUSTOMER_MARKETING_OWNER = 'CUSTOMER_MARKETING_OWNER',
  CUSTOMER_SHARED_SALES = 'CUSTOMER_SHARED_SALES',
  CUSTOMER_CREATOR = 'CUSTOMER_CREATOR',
  ASSIGNEE_NEW = 'ASSIGNEE_NEW',
  ASSIGNEE_PREVIOUS = 'ASSIGNEE_PREVIOUS',
  // Task
  TASK_PRIMARY_ASSIGNEE = 'TASK_PRIMARY_ASSIGNEE',
  TASK_SECONDARY_ASSIGNEE = 'TASK_SECONDARY_ASSIGNEE',
  TASK_CREATOR = 'TASK_CREATOR',
  TASK_ASSIGNEE_NEW = 'TASK_ASSIGNEE_NEW',
  TASK_ASSIGNEE_PREVIOUS = 'TASK_ASSIGNEE_PREVIOUS',
  /**
   * Người GIÁM SÁT (bảng `periodic_task_supervisors`): nhận thông báo thay đổi của Task KHÔNG phải của mình theo phạm vi
   * (toàn hệ thống / N phòng ban / N người). Luôn đứng CUỐI danh sách relation -> ai vừa là người phụ trách vừa là
   * người giám sát chỉ nhận 1 thông báo, theo câu chữ của người phụ trách.
   */
  TASK_SUPERVISOR = 'TASK_SUPERVISOR',
  // Fanpage (nhắc việc tự động - GĐ3): TẤT CẢ người phụ trách Page
  FANPAGE_OWNER = 'FANPAGE_OWNER',
  // Manual (Phase M1)
  MANUAL_RECIPIENT = 'MANUAL_RECIPIENT',
}

export type NotificationEntityType = 'customer' | 'periodic_task' | 'fanpage';

export const NOTIFICATION_EVENT_TYPES = [
  // Customer
  'customer.created',
  'customer.assigned',
  'customer.assignment_changed',
  'customer.assignment_reclaimed',
  'customer.owner_changed',
  'customer.updated',
  'customer.note_created',
  'customer.deleted',
  // Task
  'task.created',
  'task.primary_changed',
  'task.secondary_added',
  'task.secondary_removed',
  'task.status_changed',
  'task.updated',
  'task.customer_linked',
  'task.customer_unlinked',
  'task.checklist_changed',
  'task.feedback_added',
  'task.locked',
  'task.unlocked',
  'task.deleted',
  'task.deadline_reminder',
  // Fanpage (nhắc việc do cron Uptime gọi, actor = Hệ thống)
  'fanpage.silent',
  'fanpage.weekly_at_risk',
  // Manual (không đi qua emit(); do notification-broadcasts ghi ở Phase M1)
  'manual.broadcast',
] as const;

export type NotificationEventType = (typeof NOTIFICATION_EVENT_TYPES)[number];

/** Dữ liệu điền vào câu chữ. Chỉ chứa thông tin KHÔNG nhạy cảm. */
export interface TemplateInput {
  actorName: string;
  /** Tên khách hàng / tiêu đề task */
  entityName: string;
  /** Số lượng (batch), mặc định 1 */
  count: number;
  params: Record<string, unknown>;
}

export interface RenderedText {
  title: string;
  body?: string;
}

type Template = (input: TemplateInput) => RenderedText;

export interface EventDefinition {
  type: NotificationEventType;
  category: NotificationCategory;
  entityType: NotificationEntityType | null;
  /** Người dùng KHÔNG tắt được (bỏ qua notification_preferences) */
  mandatory: boolean;
  /** Gộp vào dòng CHƯA ĐỌC cùng (event, entity) thay vì tạo dòng mới */
  coalesce: boolean;
  /** Bật mặc định khi người dùng chưa cấu hình gì */
  defaultEnabled: boolean;
  /** Có đi qua emit() không (manual.broadcast thì không) */
  emittable: boolean;
  /**
   * Các relation nhận thông báo, THEO THỨ TỰ ƯU TIÊN: 1 user khớp nhiều
   * relation chỉ nhận 1 thông báo, ứng với relation đứng TRƯỚC.
   */
  relations: RecipientRelation[];
  /** Câu chữ theo relation; `default` là fallback bắt buộc. */
  templates: Partial<Record<RecipientRelation, Template>> & {
    default: Template;
  };
}

const R = RecipientRelation;

const CUSTOMER_STAKEHOLDERS: RecipientRelation[] = [
  R.CUSTOMER_PRIMARY_SALES,
  R.CUSTOMER_MARKETING_OWNER,
  R.CUSTOMER_SHARED_SALES,
];
const TASK_STAKEHOLDERS: RecipientRelation[] = [
  R.TASK_PRIMARY_ASSIGNEE,
  R.TASK_SECONDARY_ASSIGNEE,
];

/** Số hữu hạn từ `params` (an toàn khi thiếu/kiểu lạ) - template KHÔNG bao giờ in "undefined". */
const numParam = (v: unknown): number | null =>
  typeof v === 'number' && Number.isFinite(v) ? v : null;

const t =
  (title: (i: TemplateInput) => string): Template =>
  (i) => ({
    title: title(i),
  });

export const EVENT_CATALOG: Record<NotificationEventType, EventDefinition> = {
  // ─────────────────────────── CUSTOMER ───────────────────────────
  'customer.created': {
    type: 'customer.created',
    category: NotificationCategory.CUSTOMER,
    entityType: 'customer',
    mandatory: true,
    coalesce: false,
    defaultEnabled: true,
    emittable: true,
    relations: [R.CUSTOMER_PRIMARY_SALES, R.CUSTOMER_MARKETING_OWNER],
    templates: {
      [R.CUSTOMER_PRIMARY_SALES]: t(
        (i) =>
          `${i.actorName} vừa tạo khách hàng ${i.entityName} và giao cho bạn phụ trách.`,
      ),
      [R.CUSTOMER_MARKETING_OWNER]: t(
        (i) =>
          `${i.actorName} vừa tạo khách hàng ${i.entityName} (Marketing phụ trách: bạn).`,
      ),
      default: t((i) => `${i.actorName} vừa tạo khách hàng ${i.entityName}.`),
    },
  },
  'customer.assigned': {
    type: 'customer.assigned',
    category: NotificationCategory.CUSTOMER,
    entityType: 'customer',
    mandatory: true,
    coalesce: false,
    defaultEnabled: true,
    emittable: true,
    relations: [R.ASSIGNEE_NEW],
    templates: {
      default: (i) => {
        const role =
          i.params.isPrimary === true
            ? 'Sales phụ trách chính'
            : 'Sales được chia';
        return {
          title:
            i.count > 1
              ? `${i.actorName} chia cho bạn ${i.count} khách hàng (${role}).`
              : `${i.actorName} chia cho bạn khách hàng ${i.entityName} (${role}).`,
        };
      },
    },
  },
  'customer.assignment_changed': {
    type: 'customer.assignment_changed',
    category: NotificationCategory.CUSTOMER,
    entityType: 'customer',
    mandatory: true,
    coalesce: false,
    defaultEnabled: true,
    emittable: true,
    relations: [R.ASSIGNEE_NEW, R.ASSIGNEE_PREVIOUS, R.CUSTOMER_PRIMARY_SALES],
    templates: {
      [R.ASSIGNEE_NEW]: t(
        (i) => `${i.actorName} chuyển khách hàng ${i.entityName} cho bạn.`,
      ),
      [R.ASSIGNEE_PREVIOUS]: t(
        (i) =>
          `${i.actorName} đã chuyển khách hàng ${i.entityName} khỏi danh sách của bạn.`,
      ),
      default: t(
        (i) =>
          `${i.actorName} thay đổi người được chia khách hàng ${i.entityName}.`,
      ),
    },
  },
  'customer.assignment_reclaimed': {
    type: 'customer.assignment_reclaimed',
    category: NotificationCategory.CUSTOMER,
    entityType: 'customer',
    mandatory: true,
    coalesce: false,
    defaultEnabled: true,
    emittable: true,
    relations: [R.ASSIGNEE_PREVIOUS],
    templates: {
      default: t(
        (i) =>
          `${i.actorName} đã thu hồi lượt chia khách hàng ${i.entityName} của bạn.`,
      ),
    },
  },
  'customer.owner_changed': {
    type: 'customer.owner_changed',
    category: NotificationCategory.CUSTOMER,
    entityType: 'customer',
    mandatory: true,
    coalesce: false,
    defaultEnabled: true,
    emittable: true,
    relations: [R.ASSIGNEE_NEW, R.ASSIGNEE_PREVIOUS],
    templates: {
      [R.ASSIGNEE_NEW]: t(
        (i) =>
          `${i.actorName} giao khách hàng ${i.entityName} cho bạn phụ trách.`,
      ),
      [R.ASSIGNEE_PREVIOUS]: t(
        (i) =>
          `${i.actorName} đã đổi người phụ trách khách hàng ${i.entityName} (không còn là bạn).`,
      ),
      default: t(
        (i) => `${i.actorName} đổi người phụ trách khách hàng ${i.entityName}.`,
      ),
    },
  },
  'customer.updated': {
    type: 'customer.updated',
    category: NotificationCategory.CUSTOMER,
    entityType: 'customer',
    mandatory: false,
    coalesce: true,
    defaultEnabled: true,
    emittable: true,
    relations: CUSTOMER_STAKEHOLDERS,
    templates: {
      default: t(
        (i) => `${i.actorName} vừa cập nhật khách hàng ${i.entityName}.`,
      ),
    },
  },
  'customer.note_created': {
    type: 'customer.note_created',
    category: NotificationCategory.CUSTOMER,
    entityType: 'customer',
    mandatory: false,
    coalesce: true,
    defaultEnabled: true,
    emittable: true,
    relations: CUSTOMER_STAKEHOLDERS,
    templates: {
      default: t(
        (i) =>
          `${i.actorName} vừa thêm ghi chú cho khách hàng ${i.entityName}.`,
      ),
    },
  },
  'customer.deleted': {
    type: 'customer.deleted',
    category: NotificationCategory.CUSTOMER,
    entityType: 'customer',
    mandatory: false,
    coalesce: false,
    defaultEnabled: true,
    emittable: true,
    relations: CUSTOMER_STAKEHOLDERS,
    templates: {
      default: t((i) => `${i.actorName} đã xoá khách hàng ${i.entityName}.`),
    },
  },

  // ───────────────────────────── TASK ─────────────────────────────
  'task.created': {
    type: 'task.created',
    category: NotificationCategory.TASK,
    entityType: 'periodic_task',
    mandatory: true,
    coalesce: false,
    defaultEnabled: true,
    emittable: true,
    relations: [R.TASK_PRIMARY_ASSIGNEE],
    templates: {
      default: t(
        (i) =>
          `${i.actorName} vừa tạo công việc ${i.entityName} và giao cho bạn phụ trách.`,
      ),
    },
  },
  'task.primary_changed': {
    type: 'task.primary_changed',
    category: NotificationCategory.TASK,
    entityType: 'periodic_task',
    mandatory: true,
    coalesce: false,
    defaultEnabled: true,
    emittable: true,
    relations: [R.TASK_ASSIGNEE_NEW, R.TASK_ASSIGNEE_PREVIOUS],
    templates: {
      [R.TASK_ASSIGNEE_NEW]: t(
        (i) =>
          `${i.actorName} giao công việc ${i.entityName} cho bạn phụ trách.`,
      ),
      [R.TASK_ASSIGNEE_PREVIOUS]: t(
        (i) =>
          `${i.actorName} đã đổi người phụ trách công việc ${i.entityName} (không còn là bạn).`,
      ),
      default: t(
        (i) => `${i.actorName} đổi người phụ trách công việc ${i.entityName}.`,
      ),
    },
  },
  'task.secondary_added': {
    type: 'task.secondary_added',
    category: NotificationCategory.TASK,
    entityType: 'periodic_task',
    mandatory: true,
    coalesce: false,
    defaultEnabled: true,
    emittable: true,
    relations: [R.TASK_ASSIGNEE_NEW],
    templates: {
      default: t(
        (i) =>
          `${i.actorName} thêm bạn làm người phụ công việc ${i.entityName}.`,
      ),
    },
  },
  'task.secondary_removed': {
    type: 'task.secondary_removed',
    category: NotificationCategory.TASK,
    entityType: 'periodic_task',
    mandatory: true,
    coalesce: false,
    defaultEnabled: true,
    emittable: true,
    relations: [R.TASK_ASSIGNEE_PREVIOUS],
    templates: {
      default: t(
        (i) => `${i.actorName} đã gỡ bạn khỏi công việc ${i.entityName}.`,
      ),
    },
  },
  'task.status_changed': {
    type: 'task.status_changed',
    category: NotificationCategory.TASK,
    entityType: 'periodic_task',
    mandatory: false,
    coalesce: false,
    defaultEnabled: true,
    emittable: true,
    relations: [...TASK_STAKEHOLDERS, R.TASK_CREATOR],
    templates: {
      default: (i) => {
        const to =
          typeof i.params.toStatus === 'string' ? i.params.toStatus : null;
        return {
          title: to
            ? `${i.actorName} chuyển công việc ${i.entityName} sang "${to}".`
            : `${i.actorName} đổi trạng thái công việc ${i.entityName}.`,
        };
      },
    },
  },
  'task.updated': {
    type: 'task.updated',
    category: NotificationCategory.TASK,
    entityType: 'periodic_task',
    mandatory: false,
    coalesce: true,
    defaultEnabled: true,
    emittable: true,
    relations: TASK_STAKEHOLDERS,
    templates: {
      default: t(
        (i) => `${i.actorName} vừa cập nhật công việc ${i.entityName}.`,
      ),
    },
  },
  'task.customer_linked': {
    type: 'task.customer_linked',
    category: NotificationCategory.TASK,
    entityType: 'periodic_task',
    mandatory: false,
    coalesce: true,
    defaultEnabled: true,
    emittable: true,
    relations: TASK_STAKEHOLDERS,
    templates: {
      default: t(
        (i) =>
          `${i.actorName} vừa liên kết khách hàng vào công việc ${i.entityName}.`,
      ),
    },
  },
  'task.customer_unlinked': {
    type: 'task.customer_unlinked',
    category: NotificationCategory.TASK,
    entityType: 'periodic_task',
    mandatory: false,
    coalesce: true,
    defaultEnabled: true,
    emittable: true,
    relations: TASK_STAKEHOLDERS,
    templates: {
      default: t(
        (i) =>
          `${i.actorName} vừa gỡ liên kết khách hàng khỏi công việc ${i.entityName}.`,
      ),
    },
  },
  'task.checklist_changed': {
    type: 'task.checklist_changed',
    category: NotificationCategory.TASK,
    entityType: 'periodic_task',
    mandatory: false,
    coalesce: true,
    defaultEnabled: true,
    emittable: true,
    relations: TASK_STAKEHOLDERS,
    templates: {
      default: t(
        (i) =>
          `${i.actorName} vừa thay đổi checklist của công việc ${i.entityName}.`,
      ),
    },
  },
  'task.feedback_added': {
    type: 'task.feedback_added',
    category: NotificationCategory.TASK,
    entityType: 'periodic_task',
    mandatory: false,
    coalesce: false,
    defaultEnabled: true,
    emittable: true,
    relations: TASK_STAKEHOLDERS,
    templates: {
      default: t(
        (i) =>
          `${i.actorName} vừa gửi feedback cho công việc ${i.entityName}.`,
      ),
    },
  },
  'task.locked': {
    type: 'task.locked',
    category: NotificationCategory.TASK,
    entityType: 'periodic_task',
    mandatory: false,
    coalesce: false,
    defaultEnabled: true,
    emittable: true,
    relations: TASK_STAKEHOLDERS,
    templates: {
      default: t((i) => `${i.actorName} đã khoá công việc ${i.entityName}.`),
    },
  },
  'task.unlocked': {
    type: 'task.unlocked',
    category: NotificationCategory.TASK,
    entityType: 'periodic_task',
    mandatory: false,
    coalesce: false,
    defaultEnabled: true,
    emittable: true,
    relations: TASK_STAKEHOLDERS,
    templates: {
      default: t((i) => `${i.actorName} đã mở khoá công việc ${i.entityName}.`),
    },
  },
  'task.deleted': {
    type: 'task.deleted',
    category: NotificationCategory.TASK,
    entityType: 'periodic_task',
    mandatory: false,
    coalesce: false,
    defaultEnabled: true,
    emittable: true,
    relations: [...TASK_STAKEHOLDERS, R.TASK_CREATOR],
    templates: {
      default: t((i) => `${i.actorName} đã xoá công việc ${i.entityName}.`),
    },
  },
  // Nhắc hạn TỰ ĐỘNG (Hiệu suất công việc - xem `PeriodicTaskRemindersService`,
  // `helpers/deadline-reminder.helper.ts`). `actorId=null` -> "Hệ thống".
  // `coalesce=false` + `dedupeSuffix=<ngày VN>` (đặt ở call site) đảm bảo mỗi
  // Task chỉ nhận ĐÚNG 1 dòng nhắc / ngày dù cron gọi lặp lại nhiều lần.
  'task.deadline_reminder': {
    type: 'task.deadline_reminder',
    category: NotificationCategory.TASK,
    entityType: 'periodic_task',
    mandatory: false,
    coalesce: false,
    defaultEnabled: true,
    emittable: true,
    relations: TASK_STAKEHOLDERS,
    templates: {
      default: t((i) => `${i.actorName} nhắc bạn: công việc ${i.entityName} sắp đến hạn, kiểm tra và hoàn thành trước khi hết hạn nhé.`),
    },
  },

  // ─────────────────────────── FANPAGE ───────────────────────────
  // Nhắc việc tự động (FanpageRemindersService). Dùng category TASK (nhóm "Công việc" ở FE) để KHÔNG phải thêm
  // category/migration mới. Không bắt buộc, không gộp: mỗi mốc/tuần là 1 thông báo riêng (dedupe bằng dedupeSuffix).
  'fanpage.silent': {
    type: 'fanpage.silent',
    category: NotificationCategory.TASK,
    entityType: 'fanpage',
    mandatory: false,
    coalesce: false,
    defaultEnabled: true,
    emittable: true,
    relations: [R.FANPAGE_OWNER],
    templates: {
      default: (i) => {
        const days = numParam(i.params.days);
        return {
          title:
            days != null
              ? `Page ${i.entityName} đã ${days} ngày chưa có bài đăng mới, vào đăng bài nhé.`
              : `Page ${i.entityName} đang im lặng, chưa có bài đăng mới - vào đăng bài nhé.`,
        };
      },
    },
  },

  'fanpage.weekly_at_risk': {
    type: 'fanpage.weekly_at_risk',
    category: NotificationCategory.TASK,
    entityType: 'fanpage',
    mandatory: false,
    coalesce: false,
    defaultEnabled: true,
    emittable: true,
    relations: [R.FANPAGE_OWNER],
    templates: {
      default: (i) => {
        const done = numParam(i.params.weekCount);
        const target = numParam(i.params.target);
        return {
          title:
            done != null && target != null
              ? `Page ${i.entityName} mới đăng ${done}/${target} bài tuần này, cần đăng đều mỗi ngày còn lại để kịp mục tiêu.`
              : `Page ${i.entityName} có nguy cơ không đạt mục tiêu đăng bài tuần này.`,
        };
      },
    },
  },

  // ──────────────────────────── MANUAL ────────────────────────────
  // Không đi qua emit(): dòng được ghi trực tiếp bởi notification-broadcasts
  // (Phase M1, đồng bộ trong transaction). Khai ở đây để: (1) trang Tuỳ chọn
  // biết `manual.broadcast` là bắt buộc, (2) resolve-link/FE dùng chung enum.
  'manual.broadcast': {
    type: 'manual.broadcast',
    category: NotificationCategory.MANUAL,
    entityType: null,
    mandatory: true,
    coalesce: false,
    defaultEnabled: true,
    emittable: false,
    relations: [R.MANUAL_RECIPIENT],
    templates: {
      default: t((i) => i.entityName),
    },
  },
};

export function isNotificationEventType(
  value: string,
): value is NotificationEventType {
  return (NOTIFICATION_EVENT_TYPES as readonly string[]).includes(value);
}

// ───────────────────────── Giới hạn độ dài ─────────────────────────
export const AUTO_TITLE_MAX = 200;
export const AUTO_BODY_MAX = 500;
/** `params.entityIds` (batch) tối đa 50 phần tử (PLAN 6.4) */
export const PARAMS_ENTITY_IDS_MAX = 50;

/** Cắt chuỗi theo số ký tự, thêm "…" khi bị cắt. */
export function truncate(value: string, max: number): string {
  if (value.length <= max) return value;
  return value.slice(0, Math.max(0, max - 1)) + '…';
}

/** Field khách hàng được phép liệt kê trong params.changedFields (allowlist PLAN 4.3) */
export const CUSTOMER_UPDATE_ALLOWLIST = [
  'status',
  'salesUserId',
  'marketingUserId',
  'closedDate',
  'departmentId',
] as const;

/**
 * ⚠️ ALLOWLIST tham số lưu vào `notifications.params` - chốt chặn PII cuối
 * cùng: key lạ (phone, email, amount, ...) bị VỨT, dù call site lỡ truyền vào.
 */
const PARAM_ALLOWLIST = new Set([
  'count',
  'entityIds',
  'isPrimary',
  'changedFields',
  'fromStatus',
  'toStatus',
  'unavailable',
  'senderName',
  'actorName',
  'entityName',
  // Thông báo đẩy: khoá con của sự kiện gộp (vd checklist tick / bỏ tick / thêm / sửa / xoá) - PLAN_PUSH mục 5
  'pushKey',
  // Fanpage nhắc việc: số ngày im lặng / tiến độ tuần (chỉ số, không PII)
  'days',
  'weekCount',
  'target',
]);

export function sanitizeParams(
  params: Record<string, unknown> | undefined,
): Record<string, unknown> | null {
  if (!params) return null;
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(params)) {
    if (!PARAM_ALLOWLIST.has(key)) continue;
    if (key === 'entityIds') {
      if (!Array.isArray(value)) continue;
      out.entityIds = value
        .filter((v): v is number => Number.isInteger(v))
        .slice(0, PARAMS_ENTITY_IDS_MAX);
    } else if (key === 'changedFields') {
      if (!Array.isArray(value)) continue;
      out.changedFields = value
        .filter((v): v is string => typeof v === 'string')
        .filter((v) =>
          (CUSTOMER_UPDATE_ALLOWLIST as readonly string[]).includes(v),
        );
    } else if (typeof value === 'string') {
      out[key] = truncate(value, 100);
    } else if (typeof value === 'number' || typeof value === 'boolean') {
      out[key] = value;
    }
  }
  return Object.keys(out).length > 0 ? out : null;
}

export function renderNotification(
  def: EventDefinition,
  relation: RecipientRelation,
  input: TemplateInput,
): RenderedText {
  const template = def.templates[relation] ?? def.templates.default;
  const rendered = template(input);
  return {
    title: truncate(rendered.title, AUTO_TITLE_MAX),
    body: rendered.body ? truncate(rendered.body, AUTO_BODY_MAX) : undefined,
  };
}
// ─────────────── NGƯỜI GIÁM SÁT TASK (relation TASK_SUPERVISOR) ───────────────
// Gắn THÊM relation `TASK_SUPERVISOR` (đứng cuối) cho mọi sự kiện THAY ĐỔI của Task - câu chữ riêng, mở đầu
// "[Giám sát]" và KHÔNG xưng "bạn" (người giám sát không phải người làm). `task.deadline_reminder` cố ý KHÔNG gắn
// (nhắc hạn là lời nhắc người làm, không phải thay đổi). Danh sách người giám sát do
// `PeriodicTaskSupervisorsService` bổ sung vào `recipients.task.supervisorIds` ngay trước khi gửi.
const statusTo = (i: TemplateInput) => (typeof i.params.toStatus === 'string' ? i.params.toStatus : null);
export const SUPERVISOR_TASK_TITLES: Partial<Record<NotificationEventType, (i: TemplateInput) => string>> = {
  'task.created': (i) => `${i.actorName} vừa tạo công việc ${i.entityName}.`,
  'task.primary_changed': (i) => `${i.actorName} đổi người phụ trách chính công việc ${i.entityName}.`,
  'task.secondary_added': (i) => `${i.actorName} thêm người phụ cho công việc ${i.entityName}.`,
  'task.secondary_removed': (i) => `${i.actorName} gỡ người phụ khỏi công việc ${i.entityName}.`,
  'task.status_changed': (i) =>
    statusTo(i)
      ? `${i.actorName} chuyển công việc ${i.entityName} sang "${statusTo(i)}".`
      : `${i.actorName} đổi trạng thái công việc ${i.entityName}.`,
  'task.updated': (i) => `${i.actorName} vừa cập nhật công việc ${i.entityName}.`,
  'task.customer_linked': (i) => `${i.actorName} vừa liên kết khách hàng vào công việc ${i.entityName}.`,
  'task.customer_unlinked': (i) => `${i.actorName} vừa gỡ liên kết khách hàng khỏi công việc ${i.entityName}.`,
  'task.checklist_changed': (i) => `${i.actorName} vừa thay đổi checklist của công việc ${i.entityName}.`,
  'task.feedback_added': (i) => `${i.actorName} vừa gửi feedback cho công việc ${i.entityName}.`,
  'task.locked': (i) => `${i.actorName} đã khoá công việc ${i.entityName}.`,
  'task.unlocked': (i) => `${i.actorName} đã mở khoá công việc ${i.entityName}.`,
  'task.deleted': (i) => `${i.actorName} đã xoá công việc ${i.entityName}.`,
};
for (const [type, title] of Object.entries(SUPERVISOR_TASK_TITLES) as [NotificationEventType, (i: TemplateInput) => string][]) {
  const def = EVENT_CATALOG[type];
  def.relations = [...def.relations.filter((r) => r !== R.TASK_SUPERVISOR), R.TASK_SUPERVISOR];
  def.templates[R.TASK_SUPERVISOR] = t((i) => `[Giám sát] ${title(i)}`);
}
