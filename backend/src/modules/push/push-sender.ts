import { Injectable, Logger } from '@nestjs/common';
import * as webpush from 'web-push';

export interface PushTarget {
  endpoint: string;
  p256dh: string;
  auth: string;
}

export interface PushSendOptions {
  ttl?: number;
  urgency?: 'very-low' | 'low' | 'normal' | 'high';
  topic?: string;
}

/** Kết quả 1 lần gửi: `gone` = thiết bị đã gỡ / hết hạn (404/410) -> xoá đăng ký. */
export type PushSendResult =
  | { ok: true }
  | { ok: false; gone: boolean; status?: number; message: string };

/**
 * Bọc thư viện `web-push` (VAPID + mã hoá aes128gcm). Đọc khoá từ biến môi trường MỘT lần:
 *   VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT (mailto:… hoặc https://… thật - Safari từ chối localhost).
 * Thiếu biến -> `isConfigured() = false`: không gửi gì, FE tự ẩn tính năng (không lỗi).
 * Tạo khoá 1 lần: `npx web-push generate-vapid-keys` - KHÔNG đổi về sau (đổi = mọi thiết bị phải bật lại).
 */
@Injectable()
export class PushSender {
  private readonly logger = new Logger(PushSender.name);
  private readonly publicKey = process.env.VAPID_PUBLIC_KEY?.trim() || '';
  private readonly configured: boolean;

  constructor() {
    const priv = process.env.VAPID_PRIVATE_KEY?.trim();
    const subject = process.env.VAPID_SUBJECT?.trim();
    this.configured = false;
    if (this.publicKey && priv && subject) {
      try {
        webpush.setVapidDetails(subject, this.publicKey, priv);
        this.configured = true;
      } catch (error) {
        this.logger.error(
          `Cấu hình VAPID sai - tắt thông báo đẩy: ${(error as Error).message}`,
        );
      }
    }
  }

  isConfigured(): boolean {
    return this.configured;
  }

  getPublicKey(): string | null {
    return this.configured ? this.publicKey : null;
  }

  async send(
    target: PushTarget,
    payload: unknown,
    opts: PushSendOptions = {},
  ): Promise<PushSendResult> {
    if (!this.configured)
      return { ok: false, gone: false, message: 'Chưa cấu hình VAPID' };
    try {
      await webpush.sendNotification(
        {
          endpoint: target.endpoint,
          keys: { p256dh: target.p256dh, auth: target.auth },
        },
        JSON.stringify(payload),
        {
          TTL: opts.ttl ?? 24 * 3600,
          urgency: opts.urgency ?? 'normal',
          ...(opts.topic ? { topic: opts.topic } : {}),
          timeout: 10_000,
        },
      );
      return { ok: true };
    } catch (error) {
      const e = error as { statusCode?: number; message?: string };
      const status = e.statusCode;
      return {
        ok: false,
        gone: status === 404 || status === 410,
        status,
        message: e.message ?? 'Gửi thất bại',
      };
    }
  }
}
