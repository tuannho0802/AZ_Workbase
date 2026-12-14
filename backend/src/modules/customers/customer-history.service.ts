import { ForbiddenException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Brackets, Repository, SelectQueryBuilder } from 'typeorm';
import { AuditLog } from '../../database/entities/audit-log.entity';
import { Customer } from '../../database/entities/customer.entity';
import { AuditService } from '../audit/audit.service';
import { UiVisibilityService } from '../ui-visibility/ui-visibility.service';
import { CustomerNotFoundException } from './exceptions/customer.exceptions';
import { CustomerAccessHelper } from './helpers/customer-access.helper';
import { safeLimit, safePage } from '../../common/utils/pagination.util';

/** Người gọi API (lấy từ JWT) - đủ để kiểm phạm vi xem khách + trục ẩn/hiện. */
export interface CustomerHistoryCaller {
  id: number;
  role: string;
  departmentId?: number | null;
  positionId?: number | null;
  isRootAdmin?: boolean;
}

export interface CustomerHistoryQuery {
  page?: unknown;
  limit?: unknown;
  /** Lọc theo người thực hiện (users.id). */
  userId?: unknown;
  /** Lọc theo 1 action (VD UPDATE_CUSTOMER). */
  action?: unknown;
}

export interface CustomerHistoryItem {
  id: number;
  action: string;
  entityType: string;
  entityId: number;
  createdAt: Date;
  user: { id: number; name: string; deleted: boolean } | null;
  oldData: unknown;
  newData: unknown;
}

/**
 * Khoá dữ liệu trong ảnh chụp audit của KHÁCH bị ẩn theo trục UI Visibility - khớp
 * `UiVisibilityService.stripHiddenCustomerFields()` (ẩn ở Chi tiết thì cũng không lộ qua Lịch sử cập nhật).
 */
const HIDDEN_FIELD_SNAPSHOT_KEYS: Record<string, string[]> = {
  'field:sales_assignment': ['salesUser', 'salesUserId', 'activeAssignees'],
  'field:marketing_assignment': ['marketingUser', 'marketingUserId'],
  'field:assigned_date': ['assignedDate'],
  'field:closed_date': ['closedDate'],
};

/** Tab bị ẩn -> loại hẳn nhóm log tương ứng (số tiền nạp / rút, người được chia, nhóm liên kết...). */
const HIDDEN_TAB_ENTITY_TYPES: Record<string, string[]> = {
  'tab:deposits': ['deposit'],
  'tab:withdrawals': ['withdrawal'],
  'tab:assignments': ['customer_assignment'],
};
const HIDDEN_TAB_ACTIONS: Record<string, string[]> = {
  'tab:assignments': ['ASSIGN_CUSTOMER'],
  'tab:groups': ['SET_CUSTOMER_GROUP_MEMBERSHIP'],
};

/** Log con của khách (fallback khi CHƯA chạy migration AddAuditLogsCustomerId - JOIN ngược qua bảng gốc). */
const CHILD_ENTITY_TABLES: Array<[string, string]> = [
  ['customer_note', 'customer_notes'],
  ['deposit', 'deposits'],
  ['withdrawal', 'withdrawals'],
  ['customer_assignment', 'customer_assignments'],
];

/**
 * Tab "Lịch sử cập nhật" trong Chi tiết khách hàng: đọc `audit_logs` (Nhật ký hệ thống) của RIÊNG 1 khách - sửa
 * thông tin, ghi chú, nạp / rút tiền, chia data, nhóm liên kết... kèm người thực hiện và dữ liệu trước / sau.
 *
 * Quyền: ai xem được khách (cùng cổng phạm vi `CustomerAccessHelper.applyViewFilter` như API nạp / rút / chia data)
 * thì xem được lịch sử của khách đó, trừ khi Admin ẩn `tab:history`. Field / tab bị ẩn ở Chi tiết cũng bị lọc khỏi
 * lịch sử để không lộ gián tiếp.
 */
@Injectable()
export class CustomerHistoryService {
  constructor(
    @InjectRepository(AuditLog)
    private readonly auditLogRepository: Repository<AuditLog>,
    @InjectRepository(Customer)
    private readonly customersRepository: Repository<Customer>,
    private readonly auditService: AuditService,
    private readonly uiVisibilityService: UiVisibilityService,
  ) {}

  async getHistory(customerId: number, caller: CustomerHistoryCaller, scope: string | null | undefined, query: CustomerHistoryQuery) {
    await this.assertCustomerAccessible(customerId, caller, scope);

    const hiddenKeys = await this.uiVisibilityService.getHiddenElementKeys(
      caller.role,
      'customers',
      caller.departmentId,
      caller.positionId,
      caller.isRootAdmin,
    );
    if (hiddenKeys.has('tab:history')) {
      throw new ForbiddenException('Bạn không được xem lịch sử cập nhật của khách hàng');
    }

    const page = safePage(query.page);
    const limit = safeLimit(query.limit, 20, 50);
    const userId = safePage(query.userId, 0) || null;
    const action = typeof query.action === 'string' && /^[A-Z_]{1,50}$/.test(query.action) ? query.action : null;
    const hasColumn = await this.auditService.hasCustomerIdColumn();

    const base = () => {
      const qb = this.auditLogRepository.createQueryBuilder('log');
      this.applyCustomerScope(qb, customerId, hasColumn);
      this.applyHiddenTabs(qb, hiddenKeys);
      return qb;
    };

    const listQb = base()
      .leftJoin('log.user', 'user')
      .withDeleted()
      .select([
        'log.id',
        'log.userId',
        'log.action',
        'log.entityType',
        'log.entityId',
        'log.oldData',
        'log.newData',
        'log.createdAt',
        'user.id',
        'user.name',
        'user.deletedAt',
      ]);
    if (userId) listQb.andWhere('log.userId = :filterUserId', { filterUserId: userId });
    if (action) listQb.andWhere('log.action = :filterAction', { filterAction: action });
    listQb
      .orderBy('log.createdAt', 'DESC')
      .addOrderBy('log.id', 'DESC')
      .skip((page - 1) * limit)
      .take(limit);

    const performersQb = base()
      .leftJoin('log.user', 'user')
      .withDeleted()
      .select('log.userId', 'id')
      .addSelect('MAX(user.name)', 'name')
      .addSelect('COUNT(*)', 'count')
      .groupBy('log.userId')
      .orderBy('count', 'DESC');
    const actionsQb = base()
      .select('log.action', 'action')
      .addSelect('COUNT(*)', 'count')
      .groupBy('log.action')
      .orderBy('count', 'DESC');

    const [[rows, total], performers, actions] = await Promise.all([
      listQb.getManyAndCount(),
      performersQb.getRawMany<{ id: number | null; name: string | null; count: string }>(),
      actionsQb.getRawMany<{ action: string; count: string }>(),
    ]);

    const data: CustomerHistoryItem[] = rows.map((log) => {
      const user = (log as AuditLog & { user?: { id: number; name: string; deletedAt?: Date | null } | null }).user;
      return {
        id: log.id,
        action: log.action,
        entityType: log.entityType,
        entityId: log.entityId,
        createdAt: log.createdAt,
        user: user ? { id: user.id, name: user.name, deleted: !!user.deletedAt } : null,
        oldData: log.entityType === 'customer' ? stripHiddenSnapshot(log.oldData, hiddenKeys) : log.oldData,
        newData: log.entityType === 'customer' ? stripHiddenSnapshot(log.newData, hiddenKeys) : log.newData,
      };
    });

    return {
      data,
      total,
      page,
      limit,
      performers: performers
        .filter((p) => p.id != null)
        .map((p) => ({ id: Number(p.id), name: p.name ?? `#${p.id}`, count: Number(p.count) })),
      actions: actions.map((a) => ({ action: a.action, count: Number(a.count) })),
    };
  }

  /**
   * Log thuộc khách: có cột `customer_id` (sau migration) -> 1 điều kiện dùng index. Chưa có cột -> log
   * `entity_type='customer'` của khách + log ghi chú / nạp / rút / chia data còn bản ghi gốc.
   */
  private applyCustomerScope(qb: SelectQueryBuilder<AuditLog>, customerId: number, hasColumn: boolean): void {
    if (hasColumn) {
      qb.where('log.customer_id = :customerId', { customerId });
      return;
    }
    qb.where(
      new Brackets((w) => {
        w.where("(log.entityType = 'customer' AND log.entityId = :customerId)", { customerId });
        for (const [entityType, table] of CHILD_ENTITY_TABLES) {
          w.orWhere(
            `(log.entityType = '${entityType}' AND log.entityId IN (SELECT t.id FROM ${table} t WHERE t.customer_id = :customerId))`,
            { customerId },
          );
        }
      }),
    );
  }

  private applyHiddenTabs(qb: SelectQueryBuilder<AuditLog>, hiddenKeys: Set<string>): void {
    const entityTypes = [...hiddenKeys].flatMap((k) => HIDDEN_TAB_ENTITY_TYPES[k] ?? []);
    const actions = [...hiddenKeys].flatMap((k) => HIDDEN_TAB_ACTIONS[k] ?? []);
    if (entityTypes.length) qb.andWhere('log.entityType NOT IN (:...hiddenEntityTypes)', { hiddenEntityTypes: entityTypes });
    if (actions.length) qb.andWhere('log.action NOT IN (:...hiddenActions)', { hiddenActions: actions });
  }

  private async assertCustomerAccessible(
    customerId: number,
    caller: CustomerHistoryCaller,
    scope: string | null | undefined,
  ): Promise<void> {
    const qb = this.customersRepository
      .createQueryBuilder('customer')
      .select('customer.id')
      .where('customer.id = :id', { id: customerId })
      .andWhere('customer.deletedAt IS NULL');
    CustomerAccessHelper.applyViewFilter(qb, caller.id, caller.role, scope);
    const found = await qb.getOne();
    if (!found) throw new CustomerNotFoundException();
  }
}

/** Bỏ khoá bị ẩn khỏi ảnh chụp khách (không sửa object gốc). */
export function stripHiddenSnapshot(snapshot: unknown, hiddenKeys: Set<string>): unknown {
  if (!snapshot || typeof snapshot !== 'object' || Array.isArray(snapshot) || hiddenKeys.size === 0) return snapshot;
  const keys = [...hiddenKeys].flatMap((k) => HIDDEN_FIELD_SNAPSHOT_KEYS[k] ?? []);
  if (!keys.length) return snapshot;
  const copy: Record<string, unknown> = { ...(snapshot as Record<string, unknown>) };
  for (const key of keys) delete copy[key];
  return copy;
}
