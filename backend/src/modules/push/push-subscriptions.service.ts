import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { PushSubscription } from '../../database/entities/push-subscription.entity';
import { PushSetting } from '../../database/entities/push-setting.entity';
import { PushSender } from './push-sender';
import {
  deviceInfoFromUserAgent,
  hashEndpoint,
  isAllowedPushEndpoint,
  isBase64UrlKey,
} from './push-endpoint';
import {
  RegisterPushSubscriptionDto,
  UpdatePushSettingsDto,
  UpdatePushSubscriptionDto,
} from './dto/push.dto';

/** Tối đa thiết bị / người - đăng ký thứ 11 thay thế thiết bị lâu không dùng nhất. */
export const MAX_PUSH_DEVICES = 10;

export interface PushDeviceView {
  id: number;
  deviceLabel: string;
  platform: string;
  isActive: boolean;
  createdAt: Date;
  lastSeenAt: Date | null;
  lastSuccessAt: Date | null;
}

export interface PushConfigView {
  /** Máy chủ đã cấu hình VAPID chưa - chưa thì FE ẩn tính năng. */
  available: boolean;
  vapidPublicKey: string | null;
  settings: { enabled: boolean };
  devices: PushDeviceView[];
}

const view = (s: PushSubscription): PushDeviceView => ({
  id: s.id,
  deviceLabel: s.deviceLabel,
  platform: s.platform,
  isActive: s.isActive,
  createdAt: s.createdAt,
  lastSeenAt: s.lastSeenAt,
  lastSuccessAt: s.lastSuccessAt,
});

/**
 * Thiết bị nhận thông báo đẩy + cài đặt đẩy của CHÍNH người gọi (userId lấy từ JWT, không nhận từ client).
 * Thiết bị/cài đặt của người khác -> 404 (không lộ là có tồn tại).
 */
@Injectable()
export class PushSubscriptionsService {
  constructor(
    @InjectRepository(PushSubscription)
    private readonly subRepo: Repository<PushSubscription>,
    @InjectRepository(PushSetting)
    private readonly settingRepo: Repository<PushSetting>,
    private readonly sender: PushSender,
  ) {}

  async getConfig(userId: number): Promise<PushConfigView> {
    const [settings, devices] = await Promise.all([
      this.getSettings(userId),
      this.listDevices(userId),
    ]);
    return {
      available: this.sender.isConfigured(),
      vapidPublicKey: this.sender.getPublicKey(),
      settings,
      devices,
    };
  }

  async listDevices(userId: number): Promise<PushDeviceView[]> {
    const rows = await this.subRepo.find({
      where: { userId },
      order: { createdAt: 'ASC' },
    });
    return rows.map(view);
  }

  async getSettings(userId: number): Promise<{ enabled: boolean }> {
    const s = await this.settingRepo.findOne({ where: { userId } });
    return { enabled: s?.enabled ?? true };
  }

  async updateSettings(
    userId: number,
    dto: UpdatePushSettingsDto,
  ): Promise<{ enabled: boolean }> {
    if (dto.enabled !== undefined)
      await this.settingRepo.upsert({ userId, enabled: dto.enabled }, [
        'userId',
      ]);
    return this.getSettings(userId);
  }

  /**
   * Đăng ký / làm mới thiết bị. Cùng endpoint (đăng ký lại, mở lại app) -> cập nhật khoá + `last_seen_at`, không nhân
   * đôi. Endpoint đang thuộc NGƯỜI KHÁC (máy dùng chung, người trước chưa đăng xuất sạch) -> chuyển sang người hiện tại.
   */
  async register(
    userId: number,
    dto: RegisterPushSubscriptionDto,
    userAgent?: string,
  ): Promise<PushDeviceView> {
    if (!this.sender.isConfigured())
      throw new BadRequestException('Máy chủ chưa cấu hình thông báo đẩy');
    if (!isAllowedPushEndpoint(dto.endpoint))
      throw new BadRequestException('Địa chỉ nhận thông báo không hợp lệ');
    if (
      !isBase64UrlKey(dto.keys?.p256dh, 40, 255) ||
      !isBase64UrlKey(dto.keys?.auth, 8, 255)
    ) {
      throw new BadRequestException('Khoá mã hoá thông báo không hợp lệ');
    }
    const endpointHash = hashEndpoint(dto.endpoint);
    const info = deviceInfoFromUserAgent(userAgent);
    const now = new Date();
    const existing = await this.subRepo.findOne({ where: { endpointHash } });
    if (existing) {
      const sameOwner = existing.userId === userId;
      existing.userId = userId;
      existing.p256dh = dto.keys.p256dh;
      existing.auth = dto.keys.auth;
      existing.lastSeenAt = now;
      existing.failCount = 0;
      if (!sameOwner) {
        existing.isActive = true;
        existing.deviceLabel = (dto.deviceLabel?.trim() || info.label).slice(
          0,
          100,
        );
        existing.platform = info.platform;
      } else if (dto.deviceLabel?.trim()) {
        existing.deviceLabel = dto.deviceLabel.trim().slice(0, 100);
      }
      existing.userAgent = userAgent?.slice(0, 255) ?? existing.userAgent;
      return view(await this.subRepo.save(existing));
    }

    const count = await this.subRepo.count({ where: { userId } });
    if (count >= MAX_PUSH_DEVICES) {
      // Thay thiết bị lâu không mở nhất.
      const oldest = await this.subRepo.find({
        where: { userId },
        order: { lastSeenAt: 'ASC', createdAt: 'ASC' },
        take: count - MAX_PUSH_DEVICES + 1,
      });
      if (oldest.length) await this.subRepo.delete(oldest.map((o) => o.id));
    }
    const saved = await this.subRepo.save(
      this.subRepo.create({
        userId,
        endpoint: dto.endpoint,
        endpointHash,
        p256dh: dto.keys.p256dh,
        auth: dto.keys.auth,
        deviceLabel: (dto.deviceLabel?.trim() || info.label).slice(0, 100),
        platform: info.platform,
        userAgent: userAgent?.slice(0, 255) ?? null,
        isActive: true,
        lastSeenAt: now,
        failCount: 0,
      }),
    );
    return view(saved);
  }

  async update(
    userId: number,
    id: number,
    dto: UpdatePushSubscriptionDto,
  ): Promise<PushDeviceView> {
    const s = await this.subRepo.findOne({ where: { id, userId } });
    if (!s) throw new NotFoundException('Không tìm thấy thiết bị');
    if (dto.deviceLabel !== undefined) {
      const label = dto.deviceLabel.trim();
      if (!label)
        throw new BadRequestException('Tên thiết bị không được để trống');
      s.deviceLabel = label.slice(0, 100);
    }
    if (dto.isActive !== undefined) s.isActive = dto.isActive;
    return view(await this.subRepo.save(s));
  }

  async remove(userId: number, id: number): Promise<{ success: true }> {
    const res = await this.subRepo.delete({ id, userId });
    if (!res.affected) throw new NotFoundException('Không tìm thấy thiết bị');
    return { success: true };
  }

  /** Gỡ theo endpoint - FE gọi khi tắt trên máy đó / khi đăng xuất (chỉ gỡ nếu thuộc người gọi). */
  async unsubscribeByEndpoint(
    userId: number,
    endpoint: string,
  ): Promise<{ success: true; removed: boolean }> {
    const res = await this.subRepo.delete({
      endpointHash: hashEndpoint(endpoint),
      userId,
    });
    return { success: true, removed: !!res.affected };
  }
}
