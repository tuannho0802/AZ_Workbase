import { pushKeyFor } from './catalog/push-catalog';
import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, IsNull, Not, Repository } from 'typeorm';
import { waitUntil } from '@vercel/functions';
import { Notification } from '../../database/entities/notification.entity';
import { NotificationPreference } from '../../database/entities/notification-preference.entity';
import { User } from '../../database/entities/user.entity';
import {
  EVENT_CATALOG,
  NotificationEntityType,
  NotificationEventType,
  renderNotification,
  sanitizeParams,
} from './catalog/event-catalog';
import {
  RecipientContext,
  resolveRecipients,
} from './catalog/recipient-resolvers';
import { ListNotificationsDto, NotificationBulkAction } from './dto/list-notifications.dto';

/**
 * Dữ liệu 1 lần phát sự kiện TỰ ĐỘNG. Call site đã có sẵn entity nên truyền
 * thẳng ngữ cảnh (PLAN 6.2) - `emit()` KHÔNG tự query lại quan hệ.
 */
export interface EmitInput {
  type: NotificationEventType;
  /** Người thực hiện (bị loại khỏi danh sách nhận); null = hệ thống */
  actorId: number | null;
  /** Tên hiển thị của actor. Thiếu → tự tra 1 query cùng lượt kiểm tra user */
  actorName?: string;
  /** `id = null` cho thông báo gộp nhiều bản ghi (batch, đích là danh sách) */
  entity: { type: NotificationEntityType; id: number | null };
  subEntity?: { type: string; id: number };
  /** Tên khách hàng / tiêu đề task - KHÔNG chứa SĐT/email/số tiền */
  entityName: string;
  /** Số lượng bản ghi (batch), mặc định 1 */
  count?: number;
  recipients: RecipientContext;
  /** Bị lọc qua allowlist trước khi lưu (xem `sanitizeParams`) */
  params?: Record<string, unknown>;
  /** Khoá chống trùng cho sự kiện KHÔNG gộp (vd `updatedAt` ms); mặc định = now */
  dedupeSuffix?: string | number;
  /**
   * Bỏ qua bộ bổ sung người nhận (vd người giám sát) - dùng khi người gọi ĐÃ tự tính đủ người nhận cho thông báo
   * GỘP (đợt quá hạn tự động: mỗi người 1 thông báo "N công việc", đã chia sẵn ai là phụ trách / ai là giám sát).
   */
  skipEnrichment?: boolean;
}

/**
 * Bộ bổ sung người nhận theo loại entity (vd `periodic_task` -> người giám sát Task). Module nghiệp vụ tự đăng ký lúc
 * khởi động (`registerRecipientEnricher`) -> `NotificationsService` không phụ thuộc ngược module đó, và MỌI call site
 * hiện có tự hưởng mà không phải sửa. Trả ngữ cảnh người nhận MỚI (không sửa object truyền vào).
 */
export type RecipientEnricher = (input: EmitInput) => Promise<RecipientContext>;

/** 1 thông báo vừa vào hộp thư của 1 người - gửi cho kênh giao thêm (thông báo đẩy - PLAN_PUSH_NOTIFICATIONS). */
export interface DeliveredNotification {
  userId: number;
  eventType: string;
  category: string;
  entityType: string | null;
  entityId: number | null;
  title: string;
  body?: string | null;
  important?: boolean;
  /** Khoá đẩy (PLAN_PUSH mục 5) - để người dùng tắt riêng từng loại. null = checklist không rõ khoá con. */
  pushKey?: string | null;
  /** Vai trò người nhận (`RecipientRelation`) - TASK_SUPERVISOR dùng nhóm đẩy "Giám sát Công việc" riêng. */
  relation?: string | null;
}

/** Kênh giao thêm (vd Web Push) - nhận danh sách SAU KHI đã ghi hộp thư; lỗi của kênh không ảnh hưởng hộp thư. */
export type DeliveryListener = (
  items: DeliveredNotification[],
) => Promise<void>;

export interface NotificationResponse {
  id: number;
  eventType: string;
  category: string;
  relation: string;
  actorId: number | null;
  entityType: string | null;
  entityId: number | null;
  subEntityType: string | null;
  subEntityId: number | null;
  broadcastId: number | null;
  title: string;
  body: string | null;
  params: Record<string, unknown> | null;
  occurrences: number;
  isRead: boolean;
  readAt: Date | null;
  createdAt: Date;
  sortAt: Date;
}

const NOTIFICATION_INSERT_COLUMNS = [
  'recipient_id',
  'actor_id',
  'event_type',
  'category',
  'relation',
  'entity_type',
  'entity_id',
  'sub_entity_type',
  'sub_entity_id',
  'title',
  'body',
  'params',
  'coalesce_key',
  'dedupe_key',
  'created_at',
  'sort_at',
] as const;

/**
 * NƠI DUY NHẤT đánh dấu "đã đọc": set `read_at` (nguồn sự thật) + `is_read`
 * (cột phái sinh, giữ đồng bộ) + `coalesce_key = NULL` (để sự kiện kế tiếp tạo
 * dòng mới thay vì gộp vào dòng đã đọc). Mọi chỗ ghi trạng thái đọc (kể cả cron
 * dọn dẹp / broadcast sau này) PHẢI dùng hàm này.
 */
export function buildReadPatch(now: Date = new Date()) {
  return { readAt: now, isRead: true, coalesceKey: null };
}

/**
 * [AUDIT C-NOTI-1] "Ẩn" 1 thông báo: set `dismissed_at` + nhả `coalesce_key`. Trước đây CHỈ set `dismissed_at` -> dòng
 * đã ẩn (chưa đọc) vẫn giữ `coalesce_key` -> sự kiện GỘP kế tiếp của cùng entity (vd "cập nhật khách hàng X") bị
 * `ON DUPLICATE KEY` nhét vào chính dòng đang ẩn: occurrences++ nhưng KHÔNG hiện ở hộp thư, không tính vào số chưa đọc
 * (poll lọc `dismissed_at IS NULL`) -> người dùng mất hẳn thông báo mới. Nhả khoá = sự kiện kế tiếp tạo dòng MỚI (đúng
 * như sau khi đã đọc). Khôi phục (restore) không cần đặt lại khoá: dòng cũ hiện lại như 1 thông báo độc lập.
 */
export function buildHidePatch(now: Date = new Date()) {
  return { dismissedAt: now, coalesceKey: null };
}

/** Cursor = base64url("<sortAtMs>.<id>") - opaque với client */
export function encodeCursor(sortAt: Date, id: number): string {
  return Buffer.from(`${sortAt.getTime()}.${id}`).toString('base64url');
}

export function decodeCursor(cursor: string): { sortAt: Date; id: number } {
  const decoded = Buffer.from(cursor, 'base64url').toString('utf8');
  const match = /^(\d{1,16})\.(\d{1,10})$/.exec(decoded);
  if (!match) throw new BadRequestException('Cursor không hợp lệ');
  const ms = Number(match[1]);
  const id = Number(match[2]);
  const sortAt = new Date(ms);
  if (Number.isNaN(sortAt.getTime()))
    throw new BadRequestException('Cursor không hợp lệ');
  return { sortAt, id };
}

@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);

  constructor(
    @InjectRepository(Notification)
    private readonly notificationRepository: Repository<Notification>,
    @InjectRepository(NotificationPreference)
    private readonly preferenceRepository: Repository<NotificationPreference>,
    @InjectRepository(User)
    private readonly userRepository: Repository<User>,
  ) {}

  /**
   * Feature flag (PLAN mục 10): mặc định TẮT cho tới khi migration
   * `CreateNotifications` đã chạy và chủ dự án bật `NOTIFICATIONS_ENABLED=true`.
   * Tắt → `emit()` no-op, list/poll trả rỗng (không chạm bảng chưa tồn tại).
   */
  private readonly recipientEnrichers = new Map<NotificationEntityType, RecipientEnricher>();
  private readonly deliveryListeners: DeliveryListener[] = [];

  /** Đăng ký kênh giao thêm (gọi 1 lần lúc module khởi động - vd PushDispatchService). */
  registerDeliveryListener(listener: DeliveryListener): void {
    this.deliveryListeners.push(listener);
  }

  /**
   * Báo cho các kênh giao thêm (đẩy...) - gọi SAU khi đã ghi hộp thư. Không bao giờ throw: lỗi kênh chỉ ghi log.
   * Dùng cho cả `emitNow()` và thông báo thủ công (`NotificationBroadcastsService`).
   */
  async notifyDelivered(items: DeliveredNotification[]): Promise<void> {
    if (!items.length || !this.deliveryListeners.length) return;
    for (const listener of this.deliveryListeners) {
      try {
        await listener(items);
      } catch (error) {
        const err = error as Error;
        this.logger.error(`Kênh giao thông báo lỗi: ${err?.message}`, err?.stack);
      }
    }
  }

  /** Đăng ký bộ bổ sung người nhận cho 1 loại entity (gọi 1 lần lúc module khởi động). */
  registerRecipientEnricher(entityType: NotificationEntityType, enricher: RecipientEnricher): void {
    this.recipientEnrichers.set(entityType, enricher);
  }

  /** Lỗi ở bộ bổ sung KHÔNG được làm mất thông báo của người nhận chính -> dùng ngữ cảnh gốc. */
  /**
   * Người nhận sau khi chạy bộ bổ sung (vd `recipients.task.supervisorIds`) - KHÔNG throw. Public để luồng gửi GỘP
   * (đợt quá hạn tự động) tự chia người nhận theo từng Task trước khi gom "N công việc" cho mỗi người.
   */
  async enrichRecipients(input: EmitInput): Promise<RecipientContext> {
    if (input.skipEnrichment) return input.recipients;
    const enricher = this.recipientEnrichers.get(input.entity.type);
    if (!enricher) return input.recipients;
    try {
      return await enricher(input);
    } catch (error) {
      const err = error as Error;
      this.logger.error(`Bổ sung người nhận thất bại (type=${input.type}): ${err?.message}`, err?.stack);
      return input.recipients;
    }
  }

  isEnabled(): boolean {
    return process.env.NOTIFICATIONS_ENABLED === 'true';
  }

  // ───────────────────────────── GHI (tự động) ─────────────────────────────

  /**
   * Phát sự kiện, KHÔNG chặn request (fire-and-forget qua `waitUntil` như
   * `AuditService.logActionAsync`). KHÔNG BAO GIỜ throw (nguyên tắc 1) - chỉ
   * gọi SAU KHI đã ghi DB nghiệp vụ thành công (nguyên tắc 2).
   */
  emit(input: EmitInput): void {
    const task = this.emitNow(input);
    try {
      waitUntil(task);
    } catch {
      // Ngoài môi trường Vercel: promise vẫn chạy, không cần waitUntil.
    }
  }

  /**
   * Trả về tập `entity.id` ĐÃ có dòng thông báo với đúng `(eventType, dedupe_key)`
   * `${eventType}:${id}:${dedupeSuffix}` - để cron lặp (Uptime) bỏ qua Task đã nhắc
   * TRƯỚC khi gọi `emitNow` (tránh 2 query user/preference + INSERT vô ích mỗi Task).
   * Lọc theo `idx_entity (entity_type, entity_id)` nên không quét cả bảng.
   * Chỉ là tối ưu: lỗi/tắt feature → trả tập rỗng, `emitNow` vẫn tự dedupe bằng
   * `uk_recipient_dedupe` nên KHÔNG bao giờ gửi trùng.
   */
  async findEmittedEntityIds(
    eventType: NotificationEventType,
    entityType: string,
    entityIds: number[],
    dedupeSuffix: string | number,
  ): Promise<Set<number>> {
    if (!this.isEnabled() || entityIds.length === 0) return new Set();
    try {
      const rows = await this.notificationRepository
        .createQueryBuilder('n')
        .select('DISTINCT n.entityId', 'entityId')
        .where('n.entityType = :entityType', { entityType })
        .andWhere('n.entityId IN (:...entityIds)', { entityIds })
        .andWhere('n.eventType = :eventType', { eventType })
        .andWhere('n.dedupeKey IN (:...keys)', {
          keys: entityIds.map((id) => `${eventType}:${id}:${dedupeSuffix}`),
        })
        .getRawMany<{ entityId: number | string }>();
      return new Set(rows.map((r) => Number(r.entityId)));
    } catch (error) {
      this.logger.warn(`Tra thông báo đã gửi thất bại, bỏ qua tối ưu: ${(error as Error)?.message}`);
      return new Set();
    }
  }

  /** Bản `await` được của `emit()` - dùng cho test; cũng KHÔNG bao giờ throw. */
  async emitNow(input: EmitInput): Promise<void> {
    try {
      if (!this.isEnabled()) return;

      const def = EVENT_CATALOG[input.type];
      if (!def || !def.emittable) {
        this.logger.warn(
          `Bỏ qua emit: event "${input.type}" không hợp lệ hoặc không emit được`,
        );
        return;
      }

      // (2) Ai nhận theo quan hệ  (3a) loại chính người thực hiện
      const candidates = resolveRecipients(input.type, await this.enrichRecipients(input)).filter(
        (r) => r.userId !== input.actorId,
      );
      if (candidates.length === 0) return;

      // (3b) Chỉ user đang hoạt động; tra luôn tên actor nếu thiếu (1 query)
      const lookupIds = candidates.map((c) => c.userId);
      const needActorName = !input.actorName && input.actorId !== null;
      if (needActorName) lookupIds.push(input.actorId as number);
      const users = await this.userRepository.find({
        where: { id: In(lookupIds) },
        select: { id: true, name: true, isActive: true },
      });
      const userById = new Map(users.map((u) => [u.id, u]));
      let recipients = candidates.filter(
        (c) => !!userById.get(c.userId)?.isActive,
      );
      if (recipients.length === 0) return;

      // (4) Preference - event `mandatory` bỏ qua hoàn toàn (không cần query)
      if (!def.mandatory) {
        const prefs = await this.preferenceRepository.find({
          where: {
            userId: In(recipients.map((r) => r.userId)),
            eventType: input.type,
          },
        });
        const prefByUser = new Map(prefs.map((p) => [p.userId, p.enabled]));
        recipients = recipients.filter(
          (r) => prefByUser.get(r.userId) ?? def.defaultEnabled,
        );
        if (recipients.length === 0) return;
      }

      // (5) Render + (6) ghi 1 lần cho cả danh sách
      const actorName =
        input.actorName ??
        (input.actorId !== null
          ? userById.get(input.actorId)?.name
          : undefined) ??
        'Hệ thống';
      // ⚠️ `entityName` đã có sẵn trong PARAM_ALLOWLIST nhưng trước đây KHÔNG
      // BAO GIỜ được gộp vào `params` thực tế (chỉ dùng để render `title`
      // rồi mất) - FE cần giá trị này để highlight tên khách hàng/task trong
      // dòng thông báo (không suy ngược từ `title` vì actorName có thể trùng
      // 1 phần chuỗi). Bỏ qua chuỗi rỗng (batch `entityName: ''`).
      // ⚠️ MỚI (2026-09-23, yêu cầu chủ dự án) - `actorName` cũng gộp vào
      // `params` theo ĐÚNG lý do trên: FE (`highlight-entity-name.tsx`) giờ
      // thay chỗ tô `<mark>` tên actor bằng component `UserMiniCard` dùng
      // chung (Avatar + tên, bỏ Tag Vai trò) - cần giá trị THẬT (không suy
      // ngược từ `title`) để tìm đúng vị trí thay thế. Actor "Hệ thống" (actor
      // null) KHÔNG gộp vào (không phải user thật, không có gì để render
      // UserMiniCard).
      const params = sanitizeParams({
        ...input.params,
        ...(input.entityName ? { entityName: input.entityName } : {}),
        ...(input.actorId !== null ? { actorName } : {}),
      });
      const paramsJson = params ? JSON.stringify(params) : null;
      const now = new Date();
      const coalesceKey = def.coalesce
        ? `${input.type}:${input.entity.type}:${input.entity.id ?? 'batch'}`
        : null;
      const dedupeKey = def.coalesce
        ? null
        : `${input.type}:${input.entity.id ?? 'batch'}:${input.dedupeSuffix ?? now.getTime()}`;

      const values: unknown[] = [];
      const delivered: DeliveredNotification[] = [];
      for (const r of recipients) {
        const text = renderNotification(def, r.relation, {
          actorName,
          entityName: input.entityName,
          count: input.count ?? 1,
          params: params ?? {},
        });
        delivered.push({
          userId: r.userId,
          eventType: input.type,
          category: def.category,
          entityType: input.entity.type,
          entityId: input.entity.id,
          title: text.title,
          body: text.body ?? null,
          important:
            def.mandatory ||
            input.type === 'task.deadline_reminder' ||
            input.type === 'task.deadline_passed' ||
            input.type === 'task.overdue' ||
            input.type === 'fanpage_kpi.bot_account' ||
            (input.type === 'fanpage_kpi.bot_alert' && params?.kind !== 'online'),
          pushKey: pushKeyFor(input.type, params),
          relation: r.relation,
        });
        values.push(
          r.userId,
          input.actorId,
          input.type,
          def.category,
          r.relation,
          input.entity.type,
          input.entity.id,
          input.subEntity?.type ?? null,
          input.subEntity?.id ?? null,
          text.title,
          text.body ?? null,
          paramsJson,
          coalesceKey,
          dedupeKey,
          now,
          now,
        );
      }

      const insertResult: unknown = await this.notificationRepository.query(
        this.buildInsertSql(recipients.length, def.coalesce),
        values,
      );
      // [AUDIT C-NOTI-3] Sự kiện KHÔNG gộp + có `dedupeSuffix` (nhắc hạn, quá hạn, nhắc Page...) gọi lặp
      // (2 lượt cron chồng nhau, Uptime + Vercel Cron, gọi tay) -> mọi dòng đều trùng `dedupe_key` nên INSERT là
      // no-op (`id = id`, affectedRows = 0): hộp thư không nhân đôi nhưng trước đây vẫn ĐẨY lại lần 2.
      // Chỉ bỏ qua khi CHẮC CHẮN không dòng nào mới (affectedRows = 0); trùng một phần vẫn đẩy như cũ.
      const affectedRows = (insertResult as { affectedRows?: number } | null)
        ?.affectedRows;
      if (
        !def.coalesce &&
        input.dedupeSuffix !== undefined &&
        affectedRows === 0
      ) {
        return;
      }
      // Kênh giao thêm (thông báo đẩy) - SAU khi đã ghi hộp thư; tự nuốt lỗi.
      await this.notifyDelivered(delivered);
    } catch (error) {
      const err = error as Error;
      this.logger.error(
        `Ghi thông báo thất bại (type=${input.type}, entity=${input.entity.type}:${input.entity.id}): ${err?.message}`,
        err?.stack,
      );
    }
  }

  /**
   * - Gộp (coalesce): trùng `(recipient_id, coalesce_key)` = đang có dòng CHƯA
   *   ĐỌC → tăng `occurrences`, đẩy lên đầu, cập nhật nội dung mới nhất.
   *   (Dòng đã đọc có `coalesce_key = NULL` nên KHÔNG bị gộp - tạo dòng mới.)
   * - Không gộp: trùng `(recipient_id, dedupe_key)` = gọi lặp cùng sự kiện →
   *   no-op (`id = id`). Cố ý KHÔNG dùng `INSERT IGNORE` để lỗi khác (FK...)
   *   không bị nuốt thành warning.
   */
  private buildInsertSql(rowCount: number, coalesce: boolean): string {
    const placeholder = `(${NOTIFICATION_INSERT_COLUMNS.map(() => '?').join(', ')})`;
    const rows = Array.from({ length: rowCount }, () => placeholder).join(', ');
    const onDuplicate = coalesce
      ? `occurrences = occurrences + 1,
         sort_at = VALUES(sort_at),
         actor_id = VALUES(actor_id),
         relation = VALUES(relation),
         title = VALUES(title),
         body = VALUES(body),
         params = VALUES(params)`
      : 'id = id';
    return `INSERT INTO notifications (${NOTIFICATION_INSERT_COLUMNS.join(', ')})
            VALUES ${rows}
            ON DUPLICATE KEY UPDATE ${onDuplicate}`;
  }

  // ───────────────────────── ĐỌC (hộp thư cá nhân) ─────────────────────────

  async list(userId: number, dto: ListNotificationsDto) {
    if (!this.isEnabled())
      return { data: [] as NotificationResponse[], nextCursor: null };

    const limit = dto.limit ?? 20;
    const qb = this.notificationRepository
      .createQueryBuilder('n')
      // Chỉ nạp `body` của broadcast (KHÔNG nạp audience_params - chứa danh sách
      // người nhận khác, không được lộ cho người nhận).
      .leftJoin('n.broadcast', 'b')
      .addSelect(['b.id', 'b.body'])
      .where('n.recipientId = :userId', { userId })
      .andWhere(dto.dismissed ? 'n.dismissedAt IS NOT NULL' : 'n.dismissedAt IS NULL');

    if (dto.unreadOnly) qb.andWhere('n.readAt IS NULL');
    if (dto.category)
      qb.andWhere('n.category = :category', { category: dto.category });

    if (dto.cursor) {
      const { sortAt, id } = decodeCursor(dto.cursor);
      qb.andWhere(
        '(n.sortAt < :cursorSortAt OR (n.sortAt = :cursorSortAt AND n.id < :cursorId))',
        {
          cursorSortAt: sortAt,
          cursorId: id,
        },
      );
    }

    const rows = await qb
      .orderBy('n.sortAt', 'DESC')
      .addOrderBy('n.id', 'DESC')
      .limit(limit + 1)
      .getMany();

    const hasMore = rows.length > limit;
    const page = hasMore ? rows.slice(0, limit) : rows;
    const last = page[page.length - 1];

    return {
      data: page.map((n) => this.toResponse(n)),
      nextCursor: hasMore && last ? encodeCursor(last.sortAt, last.id) : null,
    };
  }

  /** Endpoint gọi nhiều nhất: 1 query có index. */
  async poll(userId: number): Promise<{ unread: number; version: number }> {
    if (!this.isEnabled()) return { unread: 0, version: 0 };

    // [AGENT] OLD CODE (giữ lại để rollback): 2 query riêng - count({recipientId, readAt: IsNull(), dismissedAt: IsNull()})
    // + MAX(sortAt). Endpoint poll gọi nhiều nhất nên gộp 1 query để bớt 1 lượt DB mỗi lần.
    // [AGENT] NEW CODE: 1 query - unread = đếm dòng chưa đọc (read_at IS NULL), version = MAX(sort_at) trên mọi dòng chưa ẩn.
    const raw = await this.notificationRepository
      .createQueryBuilder('n')
      .select('COUNT(CASE WHEN n.readAt IS NULL THEN 1 END)', 'unread')
      .addSelect('MAX(n.sortAt)', 'version')
      .where('n.recipientId = :userId', { userId })
      .andWhere('n.dismissedAt IS NULL')
      .getRawOne<{ unread: string | number | null; version: Date | string | null }>();

    const unread = Number(raw?.unread ?? 0);
    const version = raw?.version ? new Date(raw.version).getTime() : 0;
    return { unread, version: Number.isNaN(version) ? 0 : version };
  }

  /**
   * Idempotent: chỉ set `read_at` LẦN ĐẦU (giữ nguyên thời điểm đọc cũ) và
   * `coalesce_key = NULL` để sự kiện kế tiếp tạo dòng mới thay vì gộp vào dòng đã đọc.
   * Không phải của mình → 404 (không lộ sự tồn tại của thông báo người khác).
   */
  async markRead(
    userId: number,
    id: number,
  ): Promise<{ id: number; isRead: true }> {
    const result = await this.notificationRepository.update(
      { id, recipientId: userId, readAt: IsNull() },
      buildReadPatch(),
    );
    if (!result.affected) {
      const exists = await this.notificationRepository.exists({
        where: { id, recipientId: userId },
      });
      if (!exists) throw new NotFoundException('Không tìm thấy thông báo');
    }
    return { id, isRead: true };
  }

  /** Mặc định CÓ đánh dấu cả thông báo thủ công (PLAN 11.15). */
  async markAllRead(
    userId: number,
    category?: 'customer' | 'task' | 'manual',
  ): Promise<{ updated: number }> {
    if (!this.isEnabled()) return { updated: 0 };
    const result = await this.notificationRepository.update(
      {
        recipientId: userId,
        readAt: IsNull(),
        dismissedAt: IsNull(),
        ...(category ? { category } : {}),
      },
      buildReadPatch(),
    );
    return { updated: result.affected ?? 0 };
  }

  /**
   * Luôn CHỈ set `dismissed_at` - "ẩn" khỏi hộp thư, KHÔNG xoá cứng dòng nào,
   * bất kể tự động (`broadcast_id IS NULL`) hay thủ công. "Ẩn" khác "xoá":
   * người dùng xem lại + khôi phục ở tab "Đã ẩn" (`/thong-bao`); với thông
   * báo thủ công còn thêm lý do người gửi cần số liệu đã đọc/chưa đọc không
   * bị lệch (nguyên tắc 13) - nay áp dụng chung cho MỌI loại.
   *
   * ⚠️ ĐỔI (2026-09-22, phản hồi chủ dự án): trước đây tự động bị xoá cứng
   * ngay khi bấm "Xoá" → tab "Đã ẩn" không có gì để xem lại cho Khách hàng/
   * Công việc (đúng phản ánh lỗi thật). Dọn rác định kỳ (nếu có ở Phase sau)
   * sẽ tự xoá cứng các dòng đã ẩn quá hạn, không cần xoá ngay tại đây.
   */
  async remove(
    userId: number,
    id: number,
  ): Promise<{ id: number; removed: true }> {
    const row = await this.notificationRepository.findOne({
      where: { id, recipientId: userId },
      select: { id: true, broadcastId: true },
    });
    if (!row) throw new NotFoundException('Không tìm thấy thông báo');

    await this.notificationRepository.update(
      { id, recipientId: userId, dismissedAt: IsNull() },
      buildHidePatch(),
    );
    return { id, removed: true };
  }

  /**
   * Khôi phục 1 thông báo THỦ CÔNG đã ẩn (đảo ngược `remove()` cho trường
   * hợp `broadcastId != null`) - tab "Đã ẩn" ở trang `/thong-bao` (PLAN 7.1
   * mở rộng). Thông báo TỰ ĐỘNG không có khái niệm này (đã xoá cứng, không
   * còn dòng để khôi phục) - route chỉ có ý nghĩa với thủ công, nhưng vẫn
   * chấp nhận gọi cho tự động (không match `dismissedAt IS NOT NULL` nào →
   * `affected = 0` → 404, không cần nhánh check riêng theo `broadcastId`).
   */
  async restore(
    userId: number,
    id: number,
  ): Promise<{ id: number; restored: true }> {
    const result = await this.notificationRepository.update(
      { id, recipientId: userId, dismissedAt: Not(IsNull()) },
      { dismissedAt: null },
    );
    if (!result.affected) {
      const exists = await this.notificationRepository.exists({
        where: { id, recipientId: userId },
      });
      if (!exists) throw new NotFoundException('Không tìm thấy thông báo');
      // Tồn tại nhưng không match `dismissedAt IS NOT NULL` - đã ở trạng
      // thái hiện sẵn (không phải lỗi, giữ idempotent như `markRead`).
    }
    return { id, restored: true };
  }

  /**
   * Xoá THẬT (hard delete, không thể khôi phục) - hành động BƯỚC 2 trong tab
   * "Đã ẩn" (`/thong-bao`), sau khi `remove()` đã "ẩn" (bước 1). Áp dụng
   * chung cho MỌI loại (tự động lẫn thủ công) - khác `remove()` ở chỗ đây
   * xoá dòng thật, không set `dismissed_at`.
   *
   * ⚠️ CHỈ cho xoá dòng ĐANG ẩn (`dismissed_at IS NOT NULL`) - chặn xoá
   * "tắt" 1 thông báo đang hiện mà chưa qua bước Ẩn (gọi thẳng API, bỏ qua
   * UI) - tránh người dùng bấm nhầm mất luôn thông báo chưa kịp đọc.
   */
  async purge(
    userId: number,
    id: number,
  ): Promise<{ id: number; purged: true }> {
    const result = await this.notificationRepository.delete({
      id,
      recipientId: userId,
      dismissedAt: Not(IsNull()),
    });
    if (!result.affected) {
      const exists = await this.notificationRepository.exists({
        where: { id, recipientId: userId },
      });
      throw new NotFoundException(
        exists
          ? 'Chỉ xoá vĩnh viễn được thông báo đã ẩn - hãy ẩn thông báo trước'
          : 'Không tìm thấy thông báo',
      );
    }
    return { id, purged: true };
  }

  /**
   * THAO TÁC HÀNG LOẠT (v1.2.1) trên hộp thư của CHÍNH người dùng (mọi điều kiện luôn kèm `recipientId`):
   *  - read: đánh dấu đã đọc (thông báo đang hiện);
   *  - hide: ẩn ("xoá" khỏi hộp thư - khôi phục được ở tab "Đã ẩn");
   *  - restore: khôi phục thông báo đã ẩn;
   *  - purge: XOÁ VĨNH VIỄN - chỉ thông báo ĐÃ ẨN (giữ nguyên quy tắc 2 bước như `purge()`).
   * `ids` = các mục được chọn; `all` = mọi mục của tab đang xem (lọc theo `category`). Trả số dòng bị ảnh hưởng.
   */
  async bulk(
    userId: number,
    input: { action: NotificationBulkAction; ids?: number[]; all?: boolean; category?: 'customer' | 'task' | 'manual' },
  ): Promise<{ action: NotificationBulkAction; affected: number }> {
    const { action } = input;
    if (!this.isEnabled()) return { action, affected: 0 };
    const ids = [...new Set((input.ids ?? []).filter((n) => Number.isInteger(n) && n > 0))].slice(0, 500);
    if (!input.all && !ids.length) throw new BadRequestException('Chọn ít nhất 1 thông báo (hoặc chọn tất cả)');
    // Phạm vi: read / hide áp cho thông báo ĐANG HIỆN, restore / purge cho thông báo ĐÃ ẨN.
    const hiddenScope = action === 'restore' || action === 'purge';
    const where = {
      recipientId: userId,
      dismissedAt: hiddenScope ? Not(IsNull()) : IsNull(),
      ...(input.all ? {} : { id: In(ids) }),
      ...(input.category ? { category: input.category } : {}),
      ...(action === 'read' ? { readAt: IsNull() } : {}),
    };
    let affected = 0;
    if (action === 'read') affected = (await this.notificationRepository.update(where, buildReadPatch())).affected ?? 0;
    else if (action === 'hide') affected = (await this.notificationRepository.update(where, buildHidePatch())).affected ?? 0;
    else if (action === 'restore') affected = (await this.notificationRepository.update(where, { dismissedAt: null })).affected ?? 0;
    else affected = (await this.notificationRepository.delete(where)).affected ?? 0;
    return { action, affected };
  }

  // ───────────────────────────── helpers ─────────────────────────────

  private toResponse(n: Notification): NotificationResponse {
    return {
      id: n.id,
      eventType: n.eventType,
      category: n.category,
      relation: n.relation,
      actorId: n.actorId,
      entityType: n.entityType,
      entityId: n.entityId,
      subEntityType: n.subEntityType,
      subEntityId: n.subEntityId,
      broadcastId: n.broadcastId,
      title: n.title,
      // Thủ công: nội dung đầy đủ nằm ở broadcast (dòng notifications.body = NULL)
      body: n.broadcastId !== null ? (n.broadcast?.body ?? null) : n.body,
      params: n.params,
      occurrences: n.occurrences,
      // Suy từ read_at (nguồn sự thật) - không phụ thuộc cột phái sinh is_read
      isRead: n.readAt !== null && n.readAt !== undefined,
      readAt: n.readAt,
      createdAt: n.createdAt,
      sortAt: n.sortAt,
    };
  }
}
