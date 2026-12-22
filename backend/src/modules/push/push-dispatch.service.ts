import {
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleInit,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Between, In, IsNull, Repository } from 'typeorm';
import { PushSubscription } from '../../database/entities/push-subscription.entity';
import { PushSetting } from '../../database/entities/push-setting.entity';
import { Notification } from '../../database/entities/notification.entity';
import { NotificationsService } from '../notifications/notifications.service';
import {
  isPushTargetAllowed,
  pushKeyFor,
  pushTargetFor,
  PUSH_MODULES,
} from '../notifications/catalog/push-catalog';
import { PushSender } from './push-sender';
import {
  buildPushPayload,
  DeliveredNotification,
  PushContentMode,
  PushPayload,
  pushTagFor,
  pushTopic,
} from './push-payload';
import { PermissionChecker, PushPermissions } from './push-permissions';
import { activeQuietWindow, catchupDueWindow, QuietWindow } from './push-quiet';
import { buildCatchupPayloads, CatchupMode } from './push-catchup';

/** Lỗi liên tiếp quá ngưỡng -> coi thiết bị đã chết, xoá. */
export const PUSH_FAIL_LIMIT = 10;
/** Gửi song song tối đa (tránh dồn quá nhiều kết nối trong 1 function serverless). */
const CONCURRENCY = 10;
/** Gửi thử: tối đa 5 lần / 10 phút / người. */
const TEST_LIMIT = { max: 5, windowMs: 10 * 60 * 1000 };
/** Gửi bù: tối đa ngần này thông báo chưa đọc được xét / người. */
const CATCHUP_SCAN_LIMIT = 300;

const PERMISSION_OF_MODULE = new Map(
  PUSH_MODULES.map((m) => [m.key, m.permission]),
);

async function runPool<T>(
  items: T[],
  limit: number,
  fn: (item: T) => Promise<void>,
): Promise<void> {
  let i = 0;
  const workers = Array.from(
    { length: Math.min(limit, items.length) },
    async () => {
      while (i < items.length) {
        const item = items[i++];
        await fn(item);
      }
    },
  );
  await Promise.all(workers);
}

/** Cài đặt mặc định khi người dùng chưa từng lưu (chưa có dòng `push_settings`). */
type EffectiveSetting = Pick<
  PushSetting,
  | 'userId'
  | 'enabled'
  | 'contentMode'
  | 'disabledKeys'
  | 'quietEnabled'
  | 'quietStart'
  | 'quietEnd'
  | 'quietDays'
  | 'quietAllowManual'
  | 'timezone'
  | 'catchupMode'
  | 'lastCatchupAt'
>;

const parseJsonArray = <T>(v: unknown): T[] | null => {
  if (Array.isArray(v)) return v as T[];
  if (typeof v === 'string') {
    try {
      const p: unknown = JSON.parse(v);
      return Array.isArray(p) ? (p as T[]) : null;
    } catch {
      return null;
    }
  }
  return null;
};

/** MariaDB có thể trả JSON dạng chuỗi -> chuẩn hoá. */
export function effectiveSetting(
  userId: number,
  s?: PushSetting | null,
): EffectiveSetting {
  return {
    userId,
    enabled: s?.enabled ?? true,
    contentMode: s?.contentMode === 'compact' ? 'compact' : 'detailed',
    disabledKeys: parseJsonArray<string>(s?.disabledKeys) ?? [],
    quietEnabled: !!s?.quietEnabled,
    quietStart: s?.quietStart ?? '22:00',
    quietEnd: s?.quietEnd ?? '07:00',
    quietDays: parseJsonArray<number>(s?.quietDays),
    quietAllowManual: !!s?.quietAllowManual,
    timezone: s?.timezone ?? 'Asia/Ho_Chi_Minh',
    catchupMode: s?.catchupMode ?? 'summary',
    lastCatchupAt: s?.lastCatchupAt ?? null,
  };
}

/** Người này được đẩy thông báo này không (khoá + quyền Module). Không xét giờ yên lặng. */
export function passesFilters(
  st: EffectiveSetting,
  n: Pick<DeliveredNotification, 'eventType' | 'pushKey' | 'relation'>,
  can: PermissionChecker,
): boolean {
  if (!st.enabled) return false;
  // Module + khoá theo sự kiện VÀ vai trò người nhận (người giám sát -> module "Giám sát Công việc" riêng).
  const target = pushTargetFor(n);
  if (!isPushTargetAllowed(st.disabledKeys, n.eventType, target)) return false;
  const perm = target.module ? PERMISSION_OF_MODULE.get(target.module) : null;
  return !perm || can(perm);
}

/**
 * GỬI thông báo đẩy (PLAN_PUSH_NOTIFICATIONS mục 6-7): đăng ký làm "kênh giao thêm" của `NotificationsService` ->
 * mọi thông báo vừa vào hộp thư (tự động + thủ công) được đẩy tới thiết bị đang bật của người nhận, sau khi lọc:
 * công tắc tổng -> khoá đang bật -> còn quyền xem Module -> KHÔNG trong giờ yên lặng (trừ "thông báo từ quản lý" nếu
 * người dùng cho phép). Thông báo bị giữ do giờ yên lặng vẫn nằm trong hộp thư và được GỬI BÙ khi hết giờ.
 * 404/410 -> xoá thiết bị; lỗi khác -> tăng `fail_count` (≥ 10 -> xoá).
 */
@Injectable()
export class PushDispatchService implements OnModuleInit {
  private readonly logger = new Logger(PushDispatchService.name);
  private readonly testLog = new Map<number, number[]>();

  constructor(
    @InjectRepository(PushSubscription)
    private readonly subRepo: Repository<PushSubscription>,
    @InjectRepository(PushSetting)
    private readonly settingRepo: Repository<PushSetting>,
    @InjectRepository(Notification)
    private readonly notificationRepo: Repository<Notification>,
    private readonly sender: PushSender,
    private readonly notifications: NotificationsService,
    private readonly perms: PushPermissions,
  ) {}

  onModuleInit() {
    this.notifications.registerDeliveryListener((items) =>
      this.dispatch(items),
    );
  }

  async dispatch(
    items: DeliveredNotification[],
    nowMs = Date.now(),
  ): Promise<void> {
    if (!items.length || !this.sender.isConfigured()) return;
    const userIds = [...new Set(items.map((i) => i.userId))];
    const subs = await this.subRepo.find({
      where: { userId: In(userIds), isActive: true },
    });
    if (!subs.length) return;
    const owners = [...new Set(subs.map((s) => s.userId))];
    const [settings, checkers] = await Promise.all([
      this.settingRepo.find({ where: { userId: In(owners) } }),
      this.perms.checkersFor(owners),
    ]);
    const settingOf = new Map(
      owners.map((id) => [
        id,
        effectiveSetting(
          id,
          settings.find((s) => s.userId === id),
        ),
      ]),
    );
    const subsOf = new Map<number, PushSubscription[]>();
    for (const s of subs)
      subsOf.set(s.userId, [...(subsOf.get(s.userId) ?? []), s]);

    const jobs: {
      userId: number;
      sub: PushSubscription;
      payload: PushPayload;
      urgency: 'high' | 'normal';
      topic?: string;
    }[] = [];
    const catchupUsers = new Set<number>();
    // Tag của những thông báo SẮP đẩy trực tiếp, theo người - để lượt gửi bù chạy cùng lúc không đẩy lại chúng.
    const liveTagsOf = new Map<number, Set<string>>();
    for (const item of items) {
      const st = settingOf.get(item.userId);
      const userSubs = subsOf.get(item.userId);
      if (!st || !userSubs) continue;
      if (!passesFilters(st, item, checkers.get(item.userId) ?? (() => false)))
        continue;
      if (st.quietEnabled) {
        const allowManual =
          st.quietAllowManual && item.eventType === 'manual.broadcast';
        if (activeQuietWindow(st, nowMs) && !allowManual) continue; // giữ lại - gửi bù khi hết giờ yên lặng
        catchupUsers.add(item.userId);
      }
      const payload = buildPushPayload(item, st.contentMode as PushContentMode);
      if (!liveTagsOf.has(item.userId)) liveTagsOf.set(item.userId, new Set());
      liveTagsOf.get(item.userId)!.add(pushTagFor(item));
      for (const sub of userSubs)
        jobs.push({
          userId: item.userId,
          sub,
          payload,
          urgency: item.important ? 'high' : 'normal',
          topic: pushTopic(payload.tag),
        });
    }

    // Có thông báo mới sau giờ yên lặng mà chưa gửi bù (ping cron chưa tới) -> gửi bù TRƯỚC.
    for (const uid of catchupUsers) {
      const st = settingOf.get(uid)!;
      if (activeQuietWindow(st, nowMs)) continue;
      await this.catchUpUser(
        st,
        subsOf.get(uid) ?? [],
        checkers.get(uid) ?? (() => false),
        nowMs,
        liveTagsOf.get(uid),
      );
    }

    if (!jobs.length) return;
    // Số chưa đọc cho biểu tượng app (1 truy vấn gộp cho cả lượt) - lỗi thì bỏ qua badge, vẫn đẩy.
    const counts = await this.unreadCounts([
      ...new Set(jobs.map((j) => j.userId)),
    ]);
    await runPool(
      jobs,
      CONCURRENCY,
      async ({ userId, sub, payload, urgency, topic }) => {
        const badge = counts.get(userId);
        await this.sendOne(
          sub,
          badge === undefined ? payload : { ...payload, badge },
          { urgency, topic },
        );
      },
    );
  }

  /** Số thông báo chưa đọc (chưa ẩn) theo người. Không throw - lỗi trả Map rỗng. */
  private async unreadCounts(userIds: number[]): Promise<Map<number, number>> {
    const out = new Map<number, number>();
    if (!userIds.length) return out;
    try {
      const rows: { userId: number | string; n: number | string }[] =
        await this.notificationRepo.query(
          'SELECT recipient_id AS userId, COUNT(*) AS n FROM notifications WHERE recipient_id IN (?) AND is_read = 0 AND dismissed_at IS NULL GROUP BY recipient_id',
          [userIds],
        );
      for (const r of rows ?? []) out.set(Number(r.userId), Number(r.n));
      for (const id of userIds) if (!out.has(id)) out.set(id, 0);
    } catch (error) {
      this.logger.warn(
        `Không đếm được thông báo chưa đọc (bỏ badge): ${(error as Error)?.message}`,
      );
      out.clear();
    }
    return out;
  }

  /**
   * Gửi bù cho mọi người vừa hết giờ yên lặng - gọi từ ping cron (`GET /api/push-cron/catch-up`). Idempotent:
   * `last_catchup_at` được "giành" bằng UPDATE có điều kiện trước khi gửi -> 2 lần ping trùng không gửi 2 lần.
   */
  async runCatchupDue(
    nowMs = Date.now(),
  ): Promise<{ checked: number; sent: number }> {
    if (!this.sender.isConfigured()) return { checked: 0, sent: 0 };
    const rows = await this.settingRepo.find({
      where: { quietEnabled: true, enabled: true },
    });
    const due = rows
      .map((r) => effectiveSetting(r.userId, r))
      .filter((st) => catchupDueWindow(st, nowMs));
    if (!due.length) return { checked: rows.length, sent: 0 };
    const ids = due.map((d) => d.userId);
    const [subs, checkers] = await Promise.all([
      this.subRepo.find({ where: { userId: In(ids), isActive: true } }),
      this.perms.checkersFor(ids),
    ]);
    let sent = 0;
    for (const st of due) {
      const userSubs = subs.filter((s) => s.userId === st.userId);
      sent += await this.catchUpUser(
        st,
        userSubs,
        checkers.get(st.userId) ?? (() => false),
        nowMs,
      );
    }
    return { checked: rows.length, sent };
  }

  /** Gửi bù 1 người nếu đến hạn. Trả số thông báo đẩy đã gửi thành công. Không throw. */
  private async catchUpUser(
    st: EffectiveSetting,
    subs: PushSubscription[],
    can: PermissionChecker,
    nowMs: number,
    liveTags?: Set<string>,
  ): Promise<number> {
    try {
      const w = catchupDueWindow(st, nowMs);
      if (!w || !(await this.claimCatchup(st.userId, w, nowMs))) return 0;
      if (st.catchupMode === 'off' || !subs.length) return 0;
      const items = await this.unreadInWindow(st.userId, w);
      // [AUDIT C-PUSH-2] Gửi bù kích hoạt từ 1 thông báo trực tiếp: dòng thông báo đó có thể nằm luôn trong khoảng
      // yên lặng (sự kiện GỘP vào dòng tạo lúc 23:00 - created_at giữ nguyên; hoặc tạo sát mốc kết thúc, created_at
      // làm tròn giây + Between bao cả 2 đầu) -> trước đây bị đẩy 2 lần (1 lần trong gửi bù + 1 lần trực tiếp).
      // Bỏ khỏi gửi bù mọi mục cùng tag với thông báo đang đẩy trực tiếp (cùng tag thì máy cũng chỉ giữ bản mới nhất).
      const allowed = items.filter(
        (n) => passesFilters(st, n, can) && !liveTags?.has(pushTagFor(n)),
      );
      const payloads = buildCatchupPayloads(
        st.userId,
        allowed,
        st.catchupMode as CatchupMode,
        st.contentMode as PushContentMode,
      );
      const badge = (await this.unreadCounts([st.userId])).get(st.userId);
      let ok = 0;
      for (const raw of payloads) {
        const payload = badge === undefined ? raw : { ...raw, badge };
        for (const sub of subs)
          if (await this.sendOne(sub, payload, { urgency: 'normal' })) ok++;
      }
      return ok;
    } catch (error) {
      this.logger.error(
        `Gửi bù lỗi (user #${st.userId}): ${(error as Error)?.message}`,
      );
      return 0;
    }
  }

  /** "Giành" lượt gửi bù: chỉ 1 tiến trình cập nhật được `last_catchup_at` cho khoảng yên lặng này. */
  private async claimCatchup(
    userId: number,
    w: QuietWindow,
    nowMs: number,
  ): Promise<boolean> {
    const res = await this.settingRepo
      .createQueryBuilder()
      .update(PushSetting)
      .set({ lastCatchupAt: new Date(nowMs) })
      .where('user_id = :userId', { userId })
      .andWhere('(last_catchup_at IS NULL OR last_catchup_at < :end)', {
        end: new Date(w.end),
      })
      .execute();
    return (res.affected ?? 0) > 0;
  }

  /** Thông báo CHƯA ĐỌC (chưa ẩn) tạo trong khoảng yên lặng - mới nhất trước. */
  private async unreadInWindow(
    userId: number,
    w: QuietWindow,
  ): Promise<DeliveredNotification[]> {
    const rows = await this.notificationRepo.find({
      where: {
        recipientId: userId,
        isRead: false,
        dismissedAt: IsNull(),
        createdAt: Between(new Date(w.start), new Date(w.end)),
      },
      select: [
        'id',
        'eventType',
        'category',
        'entityType',
        'entityId',
        'title',
        'params',
        'occurrences',
        'relation',
        'createdAt',
      ],
      order: { createdAt: 'DESC' },
      take: CATCHUP_SCAN_LIMIT,
    });
    return rows.map((r) => {
      let params: Record<string, unknown> | null = null;
      if (r.params && typeof r.params === 'object') params = r.params;
      else if (typeof r.params === 'string') {
        try {
          params = JSON.parse(r.params) as Record<string, unknown>;
        } catch {
          params = null;
        }
      }
      // Checklist đã GỘP nhiều lần -> không rõ từng hành động -> xét theo "còn khoá checklist nào bật".
      const pushKey =
        r.eventType === 'task.checklist_changed' && r.occurrences > 1
          ? null
          : pushKeyFor(r.eventType, params);
      return {
        userId,
        eventType: r.eventType,
        category: r.category,
        entityType: r.entityType,
        entityId: r.entityId,
        title: r.title,
        pushKey,
        relation: r.relation,
      };
    });
  }

  /** Gửi 1 thiết bị + dọn dẹp theo kết quả. Không throw. */
  private async sendOne(
    sub: PushSubscription,
    payload: PushPayload,
    opts: { urgency: 'high' | 'normal'; topic?: string },
  ): Promise<boolean> {
    try {
      const r = await this.sender.send(sub, payload, opts);
      if (r.ok) {
        await this.subRepo.update(
          { id: sub.id },
          { lastSuccessAt: new Date(), failCount: 0 },
        );
        return true;
      }
      if (r.gone || sub.failCount + 1 >= PUSH_FAIL_LIMIT) {
        await this.subRepo.delete({ id: sub.id });
      } else {
        await this.subRepo.update(
          { id: sub.id },
          { failCount: sub.failCount + 1 },
        );
      }
      this.logger.warn(
        `Đẩy thất bại (thiết bị #${sub.id}, HTTP ${r.status ?? '-'}): ${r.message}`,
      );
      return false;
    } catch (error) {
      this.logger.error(
        `Đẩy lỗi (thiết bị #${sub.id}): ${(error as Error)?.message}`,
      );
      return false;
    }
  }

  /** Gửi thử tới 1 / mọi thiết bị đang bật của CHÍNH người gọi (bỏ qua giờ yên lặng - người dùng chủ động bấm). */
  async sendTest(
    userId: number,
    subscriptionId?: number,
  ): Promise<{ sent: number; failed: number }> {
    const now = Date.now();
    const recent = (this.testLog.get(userId) ?? []).filter(
      (t) => now - t < TEST_LIMIT.windowMs,
    );
    if (recent.length >= TEST_LIMIT.max) {
      throw new HttpException(
        'Gửi thử quá nhiều - thử lại sau ít phút',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    const subs = await this.subRepo.find({
      where: subscriptionId
        ? { id: subscriptionId, userId }
        : { userId, isActive: true },
    });
    if (!subs.length)
      throw new NotFoundException(
        subscriptionId
          ? 'Không tìm thấy thiết bị'
          : 'Chưa có thiết bị nào bật thông báo',
      );
    this.testLog.set(userId, [...recent, now]);
    const payload: PushPayload = {
      title: 'AZWorkbase',
      body: 'Thông báo thử: thiết bị này đã nhận được thông báo đẩy 🎉',
      url: '/cai-dat?tab=push',
      tag: `test:${userId}`,
    };
    let sent = 0;
    for (const sub of subs)
      if (await this.sendOne(sub, payload, { urgency: 'high' })) sent++;
    return { sent, failed: subs.length - sent };
  }
}
