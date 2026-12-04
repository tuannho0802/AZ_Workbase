import {
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleInit,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { PushSubscription } from '../../database/entities/push-subscription.entity';
import { PushSetting } from '../../database/entities/push-setting.entity';
import { NotificationsService } from '../notifications/notifications.service';
import { PushSender } from './push-sender';
import {
  buildPushPayload,
  DeliveredNotification,
  PushContentMode,
  PushPayload,
  pushTopic,
} from './push-payload';

/** Lỗi liên tiếp quá ngưỡng -> coi thiết bị đã chết, xoá. */
export const PUSH_FAIL_LIMIT = 10;
/** Gửi song song tối đa (tránh dồn quá nhiều kết nối trong 1 function serverless). */
const CONCURRENCY = 10;
/** Gửi thử: tối đa 5 lần / 10 phút / người. */
const TEST_LIMIT = { max: 5, windowMs: 10 * 60 * 1000 };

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

/**
 * GỬI thông báo đẩy (PLAN_PUSH_NOTIFICATIONS mục 6): đăng ký làm "kênh giao thêm" của `NotificationsService` lúc khởi
 * động -> mọi thông báo vừa vào hộp thư (tự động + thủ công) được đẩy tới thiết bị đang bật của người nhận.
 * Không ai có thiết bị -> 1 query rồi thoát. 404/410 -> xoá thiết bị; lỗi khác -> tăng `fail_count` (≥ 10 -> xoá).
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
    private readonly sender: PushSender,
    private readonly notifications: NotificationsService,
  ) {}

  onModuleInit() {
    this.notifications.registerDeliveryListener((items) =>
      this.dispatch(items),
    );
  }

  async dispatch(items: DeliveredNotification[]): Promise<void> {
    if (!items.length || !this.sender.isConfigured()) return;
    const userIds = [...new Set(items.map((i) => i.userId))];
    const subs = await this.subRepo.find({
      where: { userId: In(userIds), isActive: true },
    });
    if (!subs.length) return;
    const owners = [...new Set(subs.map((s) => s.userId))];
    const settings = await this.settingRepo.find({
      where: { userId: In(owners) },
    });
    const settingOf = new Map(settings.map((s) => [s.userId, s]));

    const jobs: {
      sub: PushSubscription;
      payload: PushPayload;
      item: DeliveredNotification;
    }[] = [];
    for (const item of items) {
      const st = settingOf.get(item.userId);
      if (st && !st.enabled) continue; // công tắc tổng TẮT
      const mode: PushContentMode =
        st?.contentMode === 'compact' ? 'compact' : 'detailed';
      const payload = buildPushPayload(item, mode);
      for (const sub of subs)
        if (sub.userId === item.userId) jobs.push({ sub, payload, item });
    }
    await runPool(jobs, CONCURRENCY, async ({ sub, payload, item }) => {
      await this.sendOne(sub, payload, {
        urgency: item.important ? 'high' : 'normal',
        topic: pushTopic(payload.tag),
      });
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

  /** Gửi thử tới 1 / mọi thiết bị đang bật của CHÍNH người gọi. */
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
