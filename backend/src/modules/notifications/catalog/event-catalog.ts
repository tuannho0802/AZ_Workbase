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
  /**
   * Người TỪNG gửi feedback trên Task (trừ người đang gửi) - để trao đổi feedback 2 chiều không bị sót: người phụ trách
   * phản hồi lại feedback của quản lý thì quản lý được báo dù không phụ trách / không giám sát Task.
   */
  TASK_FEEDBACK_PARTICIPANT = 'TASK_FEEDBACK_PARTICIPANT',
  // Fanpage (nhắc việc tự động - GĐ3): TẤT CẢ người phụ trách Page
  FANPAGE_OWNER = 'FANPAGE_OWNER',
  /** Người có quyền quản lý Báo cáo KPI Fanpage (`fanpage_kpi.manage`) - nhận báo tình trạng tài khoản Facebook của bot. */
  FANPAGE_KPI_MANAGER = 'FANPAGE_KPI_MANAGER',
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
  'customer.bulk_status_changed',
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
  'task.feedback_updated',
  'task.feedback_deleted',
  'task.parent_linked',
  'task.parent_unlinked',
  'task.department_changed',
  'task.locked',
  'task.unlocked',
  'task.deleted',
  'task.restored',
  'task.deadline_reminder',
  'task.deadline_passed',
  'task.overdue',
  // Fanpage (nhắc việc do cron Uptime gọi, actor = Hệ thống)
  'fanpage.silent',
  'fanpage.weekly_at_risk',
  // Bot KPI Fanpage: tài khoản Facebook của bot bị đăng xuất / bắt xác minh (hoặc đã hoạt động lại)
  'fanpage_kpi.bot_account',
  // Bot KPI Fanpage: sự cố (offline, lỡ lịch quét, lượt lỗi / nhiều Page lỗi, lượt bị treo) + đã hoạt động lại
  'fanpage_kpi.bot_alert',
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

/** Chuỗi không rỗng từ `params` (đã qua sanitizeParams: cắt 100 ký tự) - thiếu/kiểu lạ -> null. */
const strParam = (v: unknown): string | null =>
  typeof v === 'string' && v.trim() ? v.trim() : null;

/** " (hạn 25/09)" - thiếu ngày thì bỏ trống. */
const deadlineText = (i: TemplateInput) => {
  const d = strParam(i.params.deadline);
  return d ? ` (hạn ${d})` : '';
};

/** "từ phòng "A" sang phòng "B"" - thiếu tên thì nói gọn, không in "undefined"/"null". */
function departmentMove(i: TemplateInput): string {
  const from = strParam(i.params.fromDepartment);
  const to = strParam(i.params.toDepartment);
  if (from && to) return `từ phòng "${from}" sang phòng "${to}"`;
  if (to) return `sang phòng "${to}"`;
  if (from) return `ra khỏi phòng "${from}"`;
  return 'sang phòng ban khác';
}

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
  // Đổi trạng thái HÀNG LOẠT (customers-bulk): gộp theo NGƯỜI NHẬN - count > 1 -> "N khách hàng" (mở trang Khách hàng).
  'customer.bulk_status_changed': {
    type: 'customer.bulk_status_changed',
    category: NotificationCategory.CUSTOMER,
    entityType: 'customer',
    mandatory: false,
    coalesce: false,
    defaultEnabled: true,
    emittable: true,
    relations: CUSTOMER_STAKEHOLDERS,
    templates: {
      default: t((i) => {
        const to = strParam(i.params.toStatus);
        const tail = to ? ` sang "${to}"` : '';
        return i.count > 1
          ? `${i.actorName} đổi trạng thái ${i.count} khách hàng bạn phụ trách${tail}.`
          : `${i.actorName} đổi trạng thái khách hàng ${i.entityName}${tail}.`;
      }),
    },
  },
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
    // Người tạo Task + người từng gửi feedback cũng nhận (trao đổi 2 chiều). Người giám sát được gắn cuối ở khối bên dưới.
    relations: [...TASK_STAKEHOLDERS, R.TASK_CREATOR, R.TASK_FEEDBACK_PARTICIPANT],
    templates: {
      default: t(
        (i) =>
          `${i.actorName} vừa gửi feedback cho công việc ${i.entityName}.`,
      ),
    },
  },
  'task.feedback_updated': {
    type: 'task.feedback_updated',
    category: NotificationCategory.TASK,
    entityType: 'periodic_task',
    mandatory: false,
    coalesce: true,
    defaultEnabled: true,
    emittable: true,
    relations: TASK_STAKEHOLDERS,
    templates: {
      default: t((i) => `${i.actorName} vừa sửa feedback của công việc ${i.entityName}.`),
    },
  },
  'task.feedback_deleted': {
    type: 'task.feedback_deleted',
    category: NotificationCategory.TASK,
    entityType: 'periodic_task',
    mandatory: false,
    coalesce: false,
    defaultEnabled: true,
    emittable: true,
    relations: TASK_STAKEHOLDERS,
    templates: {
      default: t((i) => `${i.actorName} vừa xoá 1 feedback của công việc ${i.entityName}.`),
    },
  },
  'task.parent_linked': {
    type: 'task.parent_linked',
    category: NotificationCategory.TASK,
    entityType: 'periodic_task',
    mandatory: false,
    coalesce: false,
    defaultEnabled: true,
    emittable: true,
    relations: TASK_STAKEHOLDERS,
    templates: {
      default: t((i) =>
        strParam(i.params.parentName)
          ? `${i.actorName} vừa liên kết công việc ${i.entityName} vào công việc cha "${strParam(i.params.parentName)}".`
          : `${i.actorName} vừa liên kết công việc ${i.entityName} vào 1 công việc cha.`,
      ),
    },
  },
  'task.parent_unlinked': {
    type: 'task.parent_unlinked',
    category: NotificationCategory.TASK,
    entityType: 'periodic_task',
    mandatory: false,
    coalesce: false,
    defaultEnabled: true,
    emittable: true,
    relations: TASK_STAKEHOLDERS,
    templates: {
      default: t((i) =>
        strParam(i.params.parentName)
          ? `${i.actorName} vừa gỡ công việc ${i.entityName} khỏi công việc cha "${strParam(i.params.parentName)}".`
          : `${i.actorName} vừa gỡ công việc ${i.entityName} khỏi công việc cha.`,
      ),
    },
  },
  // Đổi phòng ban của Task: người phụ trách CỐ Ý không được báo (PLAN 4.4 - phòng ban/note/màu im lặng); CHỈ người
  // giám sát (phòng CŨ lẫn MỚI) nhận - relation TASK_SUPERVISOR được gắn ở khối "NGƯỜI GIÁM SÁT TASK" bên dưới.
  'task.department_changed': {
    type: 'task.department_changed',
    category: NotificationCategory.TASK,
    entityType: 'periodic_task',
    mandatory: false,
    coalesce: false,
    defaultEnabled: true,
    emittable: true,
    relations: [],
    templates: {
      default: t((i) => `${i.actorName} chuyển công việc ${i.entityName} ${departmentMove(i)}.`),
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
      // count > 1: đợt tự khoá hằng ngày (Task quá ân hạn) gộp theo người nhận.
      default: t((i) =>
        i.count > 1
          ? `${i.actorName} đã khoá ${i.count} công việc quá hạn của bạn.`
          : `${i.actorName} đã khoá công việc ${i.entityName}.`,
      ),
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
  'task.restored': {
    type: 'task.restored',
    category: NotificationCategory.TASK,
    entityType: 'periodic_task',
    mandatory: false,
    coalesce: false,
    defaultEnabled: true,
    emittable: true,
    relations: TASK_STAKEHOLDERS,
    templates: {
      default: t((i) => `${i.actorName} đã khôi phục công việc ${i.entityName} từ thùng rác.`),
    },
  },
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
  // Vượt deadline: sáng hôm sau ngày hết hạn (đợt tự động 09:00 T2-T6), Task chưa xong và CHƯA tới mốc "Quá hạn"
  // (hết hạn + 3 ngày -> `task.overdue`). Mỗi Task 1 lần / kỳ hạn (khoá chống trùng theo ngày hết hạn).
  'task.deadline_passed': {
    type: 'task.deadline_passed',
    category: NotificationCategory.TASK,
    entityType: 'periodic_task',
    mandatory: false,
    coalesce: false,
    defaultEnabled: true,
    emittable: true,
    relations: TASK_STAKEHOLDERS,
    templates: {
      default: t((i) => `${i.actorName} báo: công việc ${i.entityName} đã hết hạn${deadlineText(i)} mà chưa hoàn thành - hãy hoàn thành sớm nhé.`),
    },
  },
  // Quá hạn: đánh dấu THỦ CÔNG (actor = người bấm, 1 Task) hoặc đợt TỰ ĐỘNG hằng ngày (actor = Hệ thống, gộp theo
  // người nhận: count > 1 -> "N công việc", không có entityId -> mở trang Công việc định kỳ).
  'task.overdue': {
    type: 'task.overdue',
    category: NotificationCategory.TASK,
    entityType: 'periodic_task',
    mandatory: false,
    coalesce: false,
    defaultEnabled: true,
    emittable: true,
    relations: TASK_STAKEHOLDERS,
    templates: {
      default: t((i) =>
        i.count > 1
          ? `${i.actorName} đánh dấu ${i.count} công việc của bạn là quá hạn - hãy hoàn thành sớm nhé.`
          : `${i.actorName} đánh dấu công việc ${i.entityName} là quá hạn - hãy hoàn thành sớm nhé.`,
      ),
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

  'fanpage_kpi.bot_account': {
    type: 'fanpage_kpi.bot_account',
    category: NotificationCategory.TASK,
    entityType: 'fanpage',
    mandatory: false,
    coalesce: false,
    defaultEnabled: true,
    emittable: true,
    relations: [R.FANPAGE_KPI_MANAGER],
    templates: {
      default: (i) => {
        const st = strParam(i.params.fbStatus);
        const host = strParam(i.params.host);
        const where = host ? ` (máy ${host})` : '';
        if (st === 'ok') return { title: `Bot KPI Fanpage${where}: tài khoản Facebook đã hoạt động lại, bot quét bình thường.` };
        const what =
          st === 'checkpoint' ? 'đang bị Facebook bắt xác minh' : st === 'missing' ? 'chưa có phiên đăng nhập' : 'đã bị đăng xuất';
        return {
          title: `Bot KPI Fanpage${where}: tài khoản Facebook ${what} - bot dừng quét để giữ số liệu. Mở giao diện bot để đăng nhập / xác minh lại.`,
        };
      },
    },
  },

  'fanpage_kpi.bot_alert': {
    type: 'fanpage_kpi.bot_alert',
    category: NotificationCategory.TASK,
    entityType: 'fanpage',
    mandatory: false,
    coalesce: false,
    defaultEnabled: true,
    emittable: true,
    relations: [R.FANPAGE_KPI_MANAGER],
    templates: {
      default: (i) => {
        const kind = strParam(i.params.kind);
        const host = strParam(i.params.host);
        const where = host ? ` (máy ${host})` : '';
        const msg = strParam(i.params.message);
        const why = msg ? `: ${msg}` : '.';
        const MODE: Record<string, string> = {
          catchup: 'quét sáng (chốt ngày)',
          today: 'quét tối (tạm tính)',
          newpages: 'kéo số liệu Page mới',
          page: 'quét riêng 1 Page',
          date: 'quét lại ngày',
          range: 'quét lại khoảng ngày',
          backfill: 'quét bù số liệu reel',
        };
        const mode = MODE[strParam(i.params.mode) ?? ''] ?? 'quét';
        switch (kind) {
          case 'offline': {
            const min = numParam(i.params.minutes);
            if (i.params.stopped) return { title: `Bot KPI Fanpage${where} đang TẮT (bấm nút nguồn trên máy bot) - bot không tự quét cho tới khi bật lại.` };
            return { title: `Bot KPI Fanpage${where} mất liên lạc${min != null ? ` ${min} phút` : ''} - kiểm tra máy bot (tắt máy / mất mạng / bot bị treo).` };
          }
          case 'online':
            return { title: `Bot KPI Fanpage${where} đã liên lạc lại bình thường.` };
          case 'missed_slot': {
            const slot = strParam(i.params.slot) === 'evening' ? 'tối' : 'sáng';
            const time = strParam(i.params.time);
            return { title: `Bot KPI Fanpage${where} chưa chạy lượt quét ${slot}${time ? ` ${time}` : ''} hôm nay (đã quá 30 phút) - mở giao diện bot để kiểm tra.` };
          }
          case 'pages_failed': {
            const failed = numParam(i.params.failed);
            const pages = strParam(i.params.pages);
            return { title: `Bot KPI Fanpage${where}: lượt ${mode} xong nhưng ${failed ?? 'nhiều'} Page lỗi${pages ? ` (${pages})` : ''}.` };
          }
          case 'stalled':
            return { title: `Bot KPI Fanpage${where}: lượt ${mode} bị dừng giữa chừng${why}` };
          case 'page_hidden': {
            const pages = strParam(i.params.pages);
            return {
              title: `Bot KPI Fanpage${where}: ${pages ?? 'Page'} nghi bị ẩn / đổi link - Page có clip gần đây nhưng bot không thấy video nào nhiều lượt liền. Mở Page kiểm tra (link Page, Page bị ẩn / khoá).`,
            };
          }
          case 'runs_digest': {
            const n = numParam(i.params.count) ?? 0;
            const parts = [
              numParam(i.params.failed) ? `${numParam(i.params.failed)} lượt lỗi` : '',
              numParam(i.params.stalled) ? `${numParam(i.params.stalled)} lượt bị dừng giữa chừng` : '',
              numParam(i.params.pagesFailed) ? `${numParam(i.params.pagesFailed)} lượt nhiều Page lỗi` : '',
            ].filter(Boolean);
            const pages = strParam(i.params.pages);
            const min = numParam(i.params.minutes);
            return {
              title: `Bot KPI Fanpage${where}: ${n} lượt quét gặp sự cố${min ? ` trong ${min} phút qua` : ''}${parts.length ? ` (${parts.join(', ')})` : ''}${pages ? ` - Page: ${pages}` : ''}. Xem Lịch sử chạy ở Báo cáo KPI Fanpage.`,
            };
          }
          default:
            return { title: `Bot KPI Fanpage${where}: lượt ${mode} bị lỗi${why}` };
        }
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
  // Liên kết Task cha / đổi phòng ban (tên hiển thị, không PII) + đợt tự động (quá hạn / tự khoá)
  'parentName',
  'fromDepartment',
  'toDepartment',
  'auto',
  'deadline',
  // Thông báo đẩy: khoá con của sự kiện gộp (vd checklist tick / bỏ tick / thêm / sửa / xoá) - PLAN_PUSH mục 5
  'pushKey',
  // Fanpage nhắc việc: số ngày im lặng / tiến độ tuần (chỉ số, không PII)
  'days',
  'weekCount',
  'target',
  // Bot KPI Fanpage: trạng thái tài khoản Facebook + tên máy chạy bot
  'fbStatus',
  'host',
  // Bot KPI Fanpage - sự cố: loại sự cố, số phút mất liên lạc, lượt lịch (sáng/tối, giờ), chế độ quét, lý do, số Page lỗi
  'kind',
  'minutes',
  'stopped',
  'slot',
  'time',
  'mode',
  'message',
  'failed',
  'ok',
  'pages',
  'stalled',
  'pagesFailed',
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
// "[Giám sát]" và KHÔNG xưng "bạn" (người giám sát không phải người làm). Từ 2026-12-07 gắn cả nhắc hạn + quá hạn
// (trước đây nhắc hạn cố ý không gắn - người giám sát không biết việc trễ). Danh sách người giám sát do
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
  'task.feedback_updated': (i) => `${i.actorName} vừa sửa feedback của công việc ${i.entityName}.`,
  'task.feedback_deleted': (i) => `${i.actorName} vừa xoá 1 feedback của công việc ${i.entityName}.`,
  'task.parent_linked': (i) =>
    strParam(i.params.parentName)
      ? `${i.actorName} vừa liên kết công việc ${i.entityName} vào công việc cha "${strParam(i.params.parentName)}".`
      : `${i.actorName} vừa liên kết công việc ${i.entityName} vào 1 công việc cha.`,
  'task.parent_unlinked': (i) => `${i.actorName} vừa gỡ công việc ${i.entityName} khỏi công việc cha.`,
  'task.department_changed': (i) => `${i.actorName} chuyển công việc ${i.entityName} ${departmentMove(i)}.`,
  'task.locked': (i) =>
    i.count > 1 ? `${i.actorName} đã khoá ${i.count} công việc quá hạn.` : `${i.actorName} đã khoá công việc ${i.entityName}.`,
  'task.unlocked': (i) => `${i.actorName} đã mở khoá công việc ${i.entityName}.`,
  'task.deleted': (i) => `${i.actorName} đã xoá công việc ${i.entityName}.`,
  'task.restored': (i) => `${i.actorName} đã khôi phục công việc ${i.entityName} từ thùng rác.`,
  // Người giám sát cần theo dõi việc TRỄ: nhắc hạn 18:00 + quá hạn (thủ công / đợt tự động gộp "N công việc").
  'task.deadline_reminder': (i) => `${i.actorName} nhắc: công việc ${i.entityName} sắp đến hạn mà chưa hoàn thành.`,
  'task.deadline_passed': (i) => `${i.actorName} báo: công việc ${i.entityName} đã hết hạn${deadlineText(i)} mà chưa hoàn thành.`,
  'task.overdue': (i) =>
    i.count > 1
      ? `${i.actorName} đánh dấu ${i.count} công việc là quá hạn.`
      : `${i.actorName} đánh dấu công việc ${i.entityName} là quá hạn.`,
};
for (const [type, title] of Object.entries(SUPERVISOR_TASK_TITLES) as [NotificationEventType, (i: TemplateInput) => string][]) {
  const def = EVENT_CATALOG[type];
  def.relations = [...def.relations.filter((r) => r !== R.TASK_SUPERVISOR), R.TASK_SUPERVISOR];
  def.templates[R.TASK_SUPERVISOR] = t((i) => `[Giám sát] ${title(i)}`);
}
