import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { createHash } from 'crypto';
import { In, Repository } from 'typeorm';
import { PeriodicTask } from '../../database/entities/periodic-task.entity';
import { PeriodicTaskSecondaryAssignee } from '../../database/entities/periodic-task-secondary-assignee.entity';
import { NotificationsService } from '../notifications/notifications.service';

/** Sự kiện Task được gửi GỘP theo người nhận (đợt tự động hằng ngày). */
export type GroupedTaskEvent = 'task.overdue' | 'task.locked';

interface TaskRow {
  id: number;
  title: string;
  primaryAssigneeId: number | null;
}

/** Tối đa id gửi kèm thông báo gộp (`params.entityIds`, khớp `sanitizeParams`). */
const MAX_ENTITY_IDS = 50;

/**
 * Thông báo cho NHIỀU Task một lúc (luồng không có người bấm từng Task):
 *  - `notifyGrouped`: đợt TỰ ĐỘNG hằng ngày (đánh dấu quá hạn / tự khoá) - mỗi người nhận đúng 1 thông báo:
 *    "N công việc của bạn..." (phụ trách chính/phụ) và RIÊNG 1 thông báo "[Giám sát] ... N công việc" (người giám sát,
 *    nếu không phải người phụ trách của Task đó). 1 Task -> mở thẳng Task; nhiều Task -> mở trang Công việc định kỳ.
 *  - `notifyEach`: mỗi Task 1 thông báo (khôi phục từ thùng rác) - người phụ trách + người giám sát như thường.
 * Không bao giờ throw (lỗi thông báo không được làm hỏng nghiệp vụ đã ghi xong).
 */
@Injectable()
export class PeriodicTaskBulkNotifyService {
  private readonly logger = new Logger(PeriodicTaskBulkNotifyService.name);

  constructor(
    @InjectRepository(PeriodicTask)
    private readonly taskRepo: Repository<PeriodicTask>,
    @InjectRepository(PeriodicTaskSecondaryAssignee)
    private readonly secondaryRepo: Repository<PeriodicTaskSecondaryAssignee>,
    private readonly notifications: NotificationsService,
  ) {}

  private async load(
    taskIds: number[],
  ): Promise<{ tasks: TaskRow[]; secondariesOf: Map<number, number[]> }> {
    const ids = [...new Set(taskIds)];
    if (!ids.length) return { tasks: [], secondariesOf: new Map() };
    const [tasks, secondaries] = await Promise.all([
      this.taskRepo.find({
        where: { id: In(ids) },
        withDeleted: true,
        select: ['id', 'title', 'primaryAssigneeId'],
      }),
      this.secondaryRepo.find({
        where: { taskId: In(ids) },
        select: ['taskId', 'userId'],
      }),
    ]);
    const secondariesOf = new Map<number, number[]>();
    for (const s of secondaries)
      secondariesOf.set(s.taskId, [
        ...(secondariesOf.get(s.taskId) ?? []),
        s.userId,
      ]);
    return {
      tasks: tasks.map((t) => ({
        id: t.id,
        title: t.title,
        primaryAssigneeId: t.primaryAssigneeId ?? null,
      })),
      secondariesOf,
    };
  }

  /**
   * Gửi gộp theo người nhận. `dayKey` (vd ngày VN) + danh sách Task vào khoá chống trùng -> cron gọi lặp trong ngày với
   * CÙNG tập Task không gửi lại; tập Task khác (đợt sau) vẫn gửi bình thường.
   */
  async notifyGrouped(
    type: GroupedTaskEvent,
    taskIds: number[],
    dayKey: string,
  ): Promise<{ recipients: number }> {
    try {
      if (!this.notifications.isEnabled() || !taskIds.length)
        return { recipients: 0 };
      const { tasks, secondariesOf } = await this.load(taskIds);
      const own = new Map<number, TaskRow[]>();
      const supervised = new Map<number, TaskRow[]>();
      const push = (m: Map<number, TaskRow[]>, uid: number, t: TaskRow) =>
        m.set(uid, [...(m.get(uid) ?? []), t]);

      for (const t of tasks) {
        const assignees = [
          ...new Set(
            [t.primaryAssigneeId, ...(secondariesOf.get(t.id) ?? [])].filter(
              (v): v is number => typeof v === 'number',
            ),
          ),
        ];
        for (const uid of assignees) push(own, uid, t);
        const ctx = await this.notifications.enrichRecipients({
          type,
          actorId: null,
          entity: { type: 'periodic_task', id: t.id },
          entityName: t.title,
          recipients: {
            task: {
              primaryAssigneeId: t.primaryAssigneeId,
              secondaryAssigneeIds: secondariesOf.get(t.id) ?? [],
            },
          },
        });
        for (const uid of ctx.task?.supervisorIds ?? [])
          if (!assignees.includes(uid)) push(supervised, uid, t);
      }

      const send = async (
        uid: number,
        list: TaskRow[],
        kind: 'own' | 'sup',
      ) => {
        const single = list.length === 1;
        const ids = list.map((t) => t.id).sort((a, b) => a - b);
        const digest = createHash('sha1')
          .update(ids.join(','))
          .digest('hex')
          .slice(0, 12);
        await this.notifications.emitNow({
          type,
          actorId: null,
          entity: { type: 'periodic_task', id: single ? list[0].id : null },
          entityName: single ? list[0].title : '',
          count: list.length,
          recipients:
            kind === 'own'
              ? { task: { primaryAssigneeId: uid } }
              : { task: { supervisorIds: [uid] } },
          params: {
            auto: true,
            ...(single ? {} : { entityIds: ids.slice(0, MAX_ENTITY_IDS) }),
          },
          dedupeSuffix: `${dayKey}:${kind}:${uid}:${digest}`,
          // Người nhận đã được chia sẵn (ai là phụ trách / ai là giám sát) - không bổ sung thêm.
          skipEnrichment: true,
        });
      };
      for (const [uid, list] of own) await send(uid, list, 'own');
      for (const [uid, list] of supervised) await send(uid, list, 'sup');
      return { recipients: own.size + supervised.size };
    } catch (error) {
      const err = error as Error;
      this.logger.error(
        `Gửi thông báo gộp ${type} thất bại: ${err?.message}`,
        err?.stack,
      );
      return { recipients: 0 };
    }
  }

  /**
   * Task VỪA HẾT HẠN mà chưa xong (`task.deadline_passed`): mỗi Task 1 thông báo tới người phụ trách chính + phụ (+ người
   * giám sát qua bộ bổ sung). Khoá chống trùng `passed:<ngày hết hạn>` -> mỗi kỳ hạn chỉ báo 1 lần dù cron chạy lại /
   * nhiều ngày liên tiếp; Task được gia hạn rồi lại trễ thì báo lần nữa. Trả số Task đã báo.
   */
  async notifyDeadlinePassed(items: { id: number; periodEnd: string }[]): Promise<number> {
    try {
      if (!this.notifications.isEnabled() || !items.length) return 0;
      const byEnd = new Map<string, number[]>();
      for (const it of items) byEnd.set(it.periodEnd, [...(byEnd.get(it.periodEnd) ?? []), it.id]);
      const pending: { id: number; periodEnd: string }[] = [];
      for (const [periodEnd, ids] of byEnd) {
        const done = await this.notifications.findEmittedEntityIds('task.deadline_passed', 'periodic_task', ids, `passed:${periodEnd}`);
        for (const id of ids) if (!done.has(id)) pending.push({ id, periodEnd });
      }
      if (!pending.length) return 0;
      const { tasks, secondariesOf } = await this.load(pending.map((p) => p.id));
      const titleOf = new Map(tasks.map((t) => [t.id, t]));
      let sent = 0;
      for (const p of pending) {
        const t = titleOf.get(p.id);
        if (!t) continue;
        const [y, m, d] = p.periodEnd.split('-');
        await this.notifications.emitNow({
          type: 'task.deadline_passed',
          actorId: null,
          entity: { type: 'periodic_task', id: t.id },
          entityName: t.title,
          recipients: { task: { primaryAssigneeId: t.primaryAssigneeId, secondaryAssigneeIds: secondariesOf.get(t.id) ?? [] } },
          params: { deadline: `${d}/${m}/${y}` },
          dedupeSuffix: `passed:${p.periodEnd}`,
        });
        sent++;
      }
      return sent;
    } catch (error) {
      const err = error as Error;
      this.logger.error(`Gửi thông báo vượt deadline thất bại: ${err?.message}`, err?.stack);
      return 0;
    }
  }

  /** Mỗi Task 1 thông báo (vd `task.restored`) tới người phụ trách chính + phụ (+ người giám sát qua bộ bổ sung). */
  async notifyEach(
    type: 'task.restored',
    taskIds: number[],
    actorId: number,
  ): Promise<void> {
    try {
      if (!this.notifications.isEnabled() || !taskIds.length) return;
      const { tasks, secondariesOf } = await this.load(taskIds);
      for (const t of tasks) {
        await this.notifications.emitNow({
          type,
          actorId,
          entity: { type: 'periodic_task', id: t.id },
          entityName: t.title,
          recipients: {
            task: {
              primaryAssigneeId: t.primaryAssigneeId,
              secondaryAssigneeIds: secondariesOf.get(t.id) ?? [],
            },
          },
        });
      }
    } catch (error) {
      const err = error as Error;
      this.logger.error(
        `Gửi thông báo ${type} thất bại: ${err?.message}`,
        err?.stack,
      );
    }
  }
}
