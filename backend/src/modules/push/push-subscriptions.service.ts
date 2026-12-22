import {
  BadRequestException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { PushSubscription } from '../../database/entities/push-subscription.entity';
import { PushSetting } from '../../database/entities/push-setting.entity';
import { PeriodicTaskSupervisor } from '../../database/entities/periodic-task-supervisor.entity';
import { PushSender } from './push-sender';
import { PushPermissions } from './push-permissions';
import { effectiveSetting } from './push-dispatch.service';
import { activeQuietWindow, isValidTimezone } from './push-quiet';
import {
  PushModuleDef,
  sanitizeDisabledKeys,
  visiblePushModules,
} from '../notifications/catalog/push-catalog';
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

const isDuplicateEntry = (error: unknown): boolean => {
  const e = error as { code?: string; driverError?: { code?: string } } | null;
  return e?.code === 'ER_DUP_ENTRY' || e?.driverError?.code === 'ER_DUP_ENTRY';
};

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

export interface PushSettingsView {
  enabled: boolean;
  contentMode: 'detailed' | 'compact';
  disabledKeys: string[];
  quietEnabled: boolean;
  quietStart: string;
  quietEnd: string;
  quietDays: number[];
  quietAllowManual: boolean;
  timezone: string;
  catchupMode: 'summary' | 'each' | 'off';
  /** Đang trong giờ yên lặng thì tới lúc nào (ISO) - null = không. */
  quietUntil: string | null;
}

export interface PushConfigView {
  /** Máy chủ đã cấu hình VAPID chưa - chưa thì FE ẩn tính năng. */
  available: boolean;
  vapidPublicKey: string | null;
  settings: PushSettingsView;
  devices: PushDeviceView[];
  /** Module + nhóm + khoá đẩy người này được thấy (theo quyền). */
  modules: Omit<PushModuleDef, 'permission'>[];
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
    private readonly perms: PushPermissions,
    // Có cấu hình giám sát đang bật -> hiện module "Giám sát Công việc" (tuỳ chọn để test cũ khởi tạo không cần truyền).
    @Optional()
    @InjectRepository(PeriodicTaskSupervisor)
    private readonly supervisorRepo?: Repository<PeriodicTaskSupervisor>,
  ) {}

  private async isSupervisor(userId: number): Promise<boolean> {
    if (!this.supervisorRepo) return false;
    try {
      return (await this.supervisorRepo.count({ where: { userId, isActive: true } })) > 0;
    } catch {
      return false;
    }
  }

  async getConfig(userId: number): Promise<PushConfigView> {
    const [settings, devices, can] = await Promise.all([
      this.getSettings(userId),
      this.listDevices(userId),
      this.perms.checkerFor(userId),
    ]);
    const modules = visiblePushModules(can, {
      isSupervisor: await this.isSupervisor(userId),
    }).map((m) => ({
      key: m.key,
      label: m.label,
      warnOff: m.warnOff,
      groups: m.groups,
    }));
    return {
      available: this.sender.isConfigured(),
      vapidPublicKey: this.sender.getPublicKey(),
      settings,
      devices,
      modules,
    };
  }

  async listDevices(userId: number): Promise<PushDeviceView[]> {
    const rows = await this.subRepo.find({
      where: { userId },
      order: { createdAt: 'ASC' },
    });
    return rows.map(view);
  }

  async getSettings(
    userId: number,
    nowMs = Date.now(),
  ): Promise<PushSettingsView> {
    const st = effectiveSetting(
      userId,
      await this.settingRepo.findOne({ where: { userId } }),
    );
    const w = st.quietEnabled ? activeQuietWindow(st, nowMs) : null;
    return {
      enabled: st.enabled,
      contentMode: st.contentMode === 'compact' ? 'compact' : 'detailed',
      disabledKeys: st.disabledKeys ?? [],
      quietEnabled: st.quietEnabled,
      quietStart: st.quietStart,
      quietEnd: st.quietEnd,
      quietDays: st.quietDays ?? [],
      quietAllowManual: st.quietAllowManual,
      timezone: st.timezone,
      catchupMode: (['summary', 'each', 'off'].includes(st.catchupMode)
        ? st.catchupMode
        : 'summary') as PushSettingsView['catchupMode'],
      quietUntil: w ? new Date(w.end).toISOString() : null,
    };
  }

  /** Lưu cài đặt (chỉ trường được gửi). Khoá lạ bị bỏ; giờ bắt đầu = kết thúc / múi giờ sai -> 400. */
  async updateSettings(
    userId: number,
    dto: UpdatePushSettingsDto,
  ): Promise<PushSettingsView> {
    const patch: Partial<PushSetting> = {};
    if (dto.enabled !== undefined) patch.enabled = dto.enabled;
    if (dto.contentMode !== undefined) patch.contentMode = dto.contentMode;
    if (dto.disabledKeys !== undefined)
      patch.disabledKeys = sanitizeDisabledKeys(dto.disabledKeys);
    if (dto.quietEnabled !== undefined) patch.quietEnabled = dto.quietEnabled;
    if (dto.quietStart !== undefined) patch.quietStart = dto.quietStart;
    if (dto.quietEnd !== undefined) patch.quietEnd = dto.quietEnd;
    if (dto.quietDays !== undefined)
      patch.quietDays = [...new Set(dto.quietDays)].sort((a, b) => a - b);
    if (dto.quietAllowManual !== undefined)
      patch.quietAllowManual = dto.quietAllowManual;
    if (dto.catchupMode !== undefined) patch.catchupMode = dto.catchupMode;
    if (dto.timezone !== undefined) {
      if (!isValidTimezone(dto.timezone))
        throw new BadRequestException('Múi giờ không hợp lệ');
      patch.timezone = dto.timezone;
    }
    if (patch.quietStart !== undefined || patch.quietEnd !== undefined) {
      const cur = await this.getSettings(userId);
      if (
        (patch.quietStart ?? cur.quietStart) ===
        (patch.quietEnd ?? cur.quietEnd)
      ) {
        throw new BadRequestException(
          'Giờ bắt đầu và kết thúc giờ yên lặng phải khác nhau',
        );
      }
    }
    // Vừa BẬT giờ yên lặng -> không gửi bù những khoảng yên lặng trước lúc bật.
    if (patch.quietEnabled === true) patch.lastCatchupAt = new Date();
    if (Object.keys(patch).length)
      await this.settingRepo.upsert({ userId, ...patch }, ['userId']);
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
    try {
      return await this.upsertDevice(userId, dto, endpointHash, userAgent);
    } catch (error) {
      // [AUDIT C-PUSH-1] 2 lần đăng ký CÙNG endpoint chạy song song (mở app + trang Cài đặt cùng làm mới thiết bị, bấm
      // "Bật" 2 lần, SW báo đổi khoá...) đều thấy "chưa có" rồi cùng INSERT -> lần sau dính UNIQUE `endpoint_hash`
      // -> 500 dù thiết bị đã được đăng ký. Bản kia đã ghi xong -> chạy lại đúng 1 lần, lần này đi nhánh cập nhật.
      if (!isDuplicateEntry(error)) throw error;
      return this.upsertDevice(userId, dto, endpointHash, userAgent);
    }
  }

  private async upsertDevice(
    userId: number,
    dto: RegisterPushSubscriptionDto,
    endpointHash: string,
    userAgent?: string,
  ): Promise<PushDeviceView> {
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
