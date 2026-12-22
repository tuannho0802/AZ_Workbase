import { Injectable, Logger, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, UpdateQueryBuilder } from 'typeorm';
import { PeriodicTask } from '../../database/entities/periodic-task.entity';
import { todayVnStr } from '../../common/utils/date-vn.util';
import { addDaysToDateString } from './helpers/list-window.helper';
import { AUTO_LOCK_NOTE, COMPLETED_STATUS_CODES, OVERDUE_AFTER_DAYS } from './helpers/overdue.helper';
import { LATE_GRACE_DAYS } from './periodic-task-performance.service';
import { PeriodicTaskBulkNotifyService } from './periodic-task-bulk-notify.service';
import { rawDateToYmd } from './helpers/raw-date.helper';

export interface AutoOverdueSweepResult {
  todayVn: string;
  /** Task có `period_end_date` < mốc này là đã QUÁ ÂN HẠN. */
  cutoffPeriodEnd: string;
  /** Task có `period_end_date` <= mốc này (hôm nay - OVERDUE_AFTER_DAYS) bị đánh dấu quá hạn. */
  overdueCutoffPeriodEnd: string;
  dryRun: boolean;
  candidates: number;
  markedOverdue: number;
  locked: number;
  markedTaskIds: number[];
  lockedTaskIds: number[];
  /** Số Task vừa hết hạn (chưa tới mốc Quá hạn) được báo `task.deadline_passed` trong đợt này. */
  deadlinePassedNotified: number;
}

const CHUNK = 500;

/**
 * Tự động xử lý Task chưa đạt in_review/done (giờ VN):
 *  1. QUA deadline kỳ (hôm nay > `period_end_date`): set `overdue_marked_at` (nếu đang null) -
 *     `overdue_marked_by_id` để null = do hệ thống. Khớp cờ "Quá hạn" trên UI.
 *  2. QUÁ ÂN HẠN (hôm nay > `period_end_date` + `LATE_GRACE_DAYS` ngày): khoá Task (`is_locked`) nếu chưa khoá - `locked_by_id` null + `lock_note = AUTO_LOCK_NOTE`.
 *     Task đã khoá tay được GIỮ NGUYÊN (không ghi đè người khoá/ghi chú).
 *
 * ⚠️ Vercel serverless -> KHÔNG có cron nội bộ; method này phải được gọi định kỳ từ bên ngoài, xem
 * `PeriodicTaskRemindersCronController` (endpoint `auto-overdue`, đồng thời được gọi kèm mỗi lần Uptime
 * ping `deadline-reminders`). Idempotent: chạy lại không đổi gì thêm. Task đã xong KHÔNG bị đụng tới.
 *
 * Không ghi `periodic_task_audit_logs` vì bảng đó bắt buộc `user_id` (không có "người dùng hệ thống");
 * kết quả được ghi Logger + trả về danh sách id.
 */
@Injectable()
export class PeriodicTaskAutoOverdueService {
  private readonly logger = new Logger(PeriodicTaskAutoOverdueService.name);

  constructor(
    @InjectRepository(PeriodicTask)
    private readonly taskRepo: Repository<PeriodicTask>,
    // Thông báo quá hạn / tự khoá gộp theo người nhận (tuỳ chọn để test cũ khởi tạo không cần truyền).
    @Optional() private readonly bulkNotify?: PeriodicTaskBulkNotifyService,
  ) {}

  async runSweep(options: { dryRun?: boolean } = {}): Promise<AutoOverdueSweepResult> {
    const dryRun = options.dryRun === true;
    const todayVn = todayVnStr();
    // hôm nay > end + grace  <=>  end < hôm nay - grace
    const cutoffPeriodEnd = addDaysToDateString(todayVn, -LATE_GRACE_DAYS);
    // hôm nay >= end + OVERDUE_AFTER_DAYS  <=>  end <= hôm nay - OVERDUE_AFTER_DAYS
    const overdueCutoffPeriodEnd = addDaysToDateString(todayVn, -OVERDUE_AFTER_DAYS);

    // Đánh dấu quá hạn ngay khi QUA deadline kỳ (khớp cờ "Quá hạn" trên UI: period_end_date < hôm nay);
    // chỉ KHOÁ khi đã quá thêm ân hạn (period_end_date < cutoffPeriodEnd).
    const candidates = await this.taskRepo
      .createQueryBuilder('task')
      .leftJoin('task.status', 'status')
      .select(['task.id', 'task.periodEndDate', 'task.overdueMarkedAt', 'task.isLocked'])
      .where('task.deletedAt IS NULL')
      // [AGENT] OLD: .andWhere('task.periodEndDate < :today', { today: todayVn }) (quá hạn sau 1 ngày)
      .andWhere('task.periodEndDate <= :overdueCutoff', { overdueCutoff: overdueCutoffPeriodEnd })
      // [AGENT] OLD: chỉ loại theo code in_review/done -> Task status `completed` (is_done_state=1) bị đánh dấu quá hạn nhầm.
      .andWhere('(status.code IS NULL OR status.code NOT IN (:...doneCodes))', { doneCodes: [...COMPLETED_STATUS_CODES] })
      .andWhere('(status.isDoneState IS NULL OR status.isDoneState = :notDone)', { notDone: 0 })
      // Chỉ trạng thái được bật toggle "Tính là hết hạn nếu quá Deadline" (mặc định in_progress, not_started).
      .andWhere('status.isOverdueTracked = :overdueTracked', { overdueTracked: 1 })
      .andWhere('(task.overdueMarkedAt IS NULL OR (task.isLocked = :notLocked AND task.periodEndDate < :cutoff))', {
        notLocked: 0,
        cutoff: cutoffPeriodEnd,
      })
      .getMany();

    const toMark = candidates.filter((t) => t.overdueMarkedAt == null).map((t) => t.id);
    const toLock = candidates
      .filter((t) => !t.isLocked && String(t.periodEndDate).slice(0, 10) < cutoffPeriodEnd)
      .map((t) => t.id);

    let deadlinePassedNotified = 0;
    if (!dryRun) {
      const now = new Date();
      // C-TASK-2: SELECT ứng viên và UPDATE là 2 bước tách rời (không khoá dòng). Giữa 2 bước người dùng có thể đã bấm
      // Hoàn thành / xoá Task / Quản lý khoá tay / gia hạn kỳ, hoặc 1 instance cron khác (Vercel Cron + gọi tay) vừa chạy.
      // [AGENT] OLD CODE: UPDATE chỉ `whereInIds(...)` -> Task vừa Hoàn thành vẫn bị đánh dấu quá hạn + KHOÁ, khoá tay
      // vừa đặt bị ghi đè `locked_by_id = NULL` + ghi chú tự động. Nay lặp lại điều kiện ngay trong câu UPDATE.
      const stillEligible = (qb: UpdateQueryBuilder<PeriodicTask>) => {
        qb.andWhere('deleted_at IS NULL');
        qb.andWhere(
          'status_id IN (SELECT s.id FROM periodic_task_statuses s WHERE s.is_overdue_tracked = 1 AND s.is_done_state = 0 AND s.code NOT IN (:...doneCodes))',
          { doneCodes: [...COMPLETED_STATUS_CODES] },
        );
      };
      for (let i = 0; i < toMark.length; i += CHUNK) {
        const qb = this.taskRepo
          .createQueryBuilder()
          .update(PeriodicTask)
          .set({ overdueMarkedAt: now, overdueMarkedById: null })
          .whereInIds(toMark.slice(i, i + CHUNK))
          .andWhere('overdue_marked_at IS NULL')
          .andWhere('period_end_date <= :overdueCutoff', { overdueCutoff: overdueCutoffPeriodEnd });
        stillEligible(qb);
        await qb.execute();
      }
      for (let i = 0; i < toLock.length; i += CHUNK) {
        const qb = this.taskRepo
          .createQueryBuilder()
          .update(PeriodicTask)
          .set({ isLocked: true, lockedAt: now, lockedById: null, lockNote: AUTO_LOCK_NOTE })
          .whereInIds(toLock.slice(i, i + CHUNK))
          .andWhere('is_locked = :notLocked', { notLocked: 0 })
          .andWhere('period_end_date < :cutoff', { cutoff: cutoffPeriodEnd });
        stillEligible(qb);
        await qb.execute();
      }
      // Báo người phụ trách + người giám sát (gộp "N công việc" theo người nhận). Task vừa bị KHOÁ trong cùng đợt chỉ
      // nhận thông báo khoá (khoá đã ngầm là quá hạn) - tránh 2 thông báo cho cùng 1 Task.
      if (this.bulkNotify) {
        const locking = new Set(toLock);
        await this.bulkNotify.notifyGrouped('task.overdue', toMark.filter((id) => !locking.has(id)), todayVn);
        await this.bulkNotify.notifyGrouped('task.locked', toLock, todayVn);
      }
      // Task VỪA HẾT HẠN (trước mốc "Quá hạn" = hết hạn + OVERDUE_AFTER_DAYS ngày) mà chưa xong -> báo người phụ trách +
      // người giám sát ngay sáng hôm sau, không đợi 3 ngày. Mỗi Task 1 lần / kỳ hạn.
      if (this.bulkNotify) {
        const passed = await this.taskRepo
          .createQueryBuilder('task')
          .leftJoin('task.status', 'status')
          .select(['task.id', 'task.periodEndDate'])
          .where('task.deletedAt IS NULL')
          .andWhere('task.periodEndDate < :today', { today: todayVn })
          .andWhere('task.periodEndDate > :overdueCutoff', { overdueCutoff: overdueCutoffPeriodEnd })
          .andWhere('task.overdueMarkedAt IS NULL')
          .andWhere('(status.code IS NULL OR status.code NOT IN (:...doneCodes))', { doneCodes: [...COMPLETED_STATUS_CODES] })
          .andWhere('(status.isDoneState IS NULL OR status.isDoneState = :notDone)', { notDone: 0 })
          .andWhere('status.isOverdueTracked = :overdueTracked', { overdueTracked: 1 })
          .getMany();
        const marking = new Set(toMark);
        deadlinePassedNotified = await this.bulkNotify.notifyDeadlinePassed(
          passed.filter((t) => !marking.has(t.id)).map((t) => ({ id: t.id, periodEnd: rawDateToYmd(t.periodEndDate as unknown as string | Date) })),
        );
      }
      if (toMark.length || toLock.length) {
        this.logger.log(`[AutoOverdue] ${todayVn}: đánh dấu quá hạn ${toMark.length}, khoá ${toLock.length} Task (quá ân hạn ${LATE_GRACE_DAYS} ngày).`);
      }
    }

    return {
      todayVn,
      cutoffPeriodEnd,
      overdueCutoffPeriodEnd,
      dryRun,
      candidates: candidates.length,
      markedOverdue: toMark.length,
      locked: toLock.length,
      markedTaskIds: toMark,
      deadlinePassedNotified,
      lockedTaskIds: toLock,
    };
  }
}
