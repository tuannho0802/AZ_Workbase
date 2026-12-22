import { createHash } from 'crypto';

import type { DeliveredNotification } from '../notifications/notifications.service';
export type { DeliveredNotification };

export type PushContentMode = 'detailed' | 'compact';

export interface PushPayload {
  title: string;
  body: string;
  /** Trang mở khi bấm thông báo (đường dẫn tương đối trong Workbase). */
  url: string;
  /** Thông báo cùng tag thay nhau trên màn hình (không chồng nhiều cái của cùng 1 Task/khách). */
  tag: string;
  /** Số thông báo CHƯA ĐỌC - hiện trên biểu tượng app đã cài (Badging API, GĐ 5). Không có = giữ nguyên. */
  badge?: number;
}

/** Tên Module hiển thị trên thông báo. */
export function moduleLabel(
  n: Pick<DeliveredNotification, 'category' | 'entityType'>,
): string {
  if (n.category === 'manual') return 'Thông báo từ quản lý';
  if (n.entityType === 'fanpage') return 'Fanpage';
  if (n.entityType === 'periodic_task' || n.category === 'task')
    return 'Công việc';
  if (n.entityType === 'customer' || n.category === 'customer')
    return 'Khách hàng';
  return 'Thông báo';
}

/** Trang đích - khớp `frontend/src/lib/notifications/resolve-link.ts` (bấm thông báo trong app đi đâu thì đẩy đi đó). */
export function pushUrlFor(
  n: Pick<
    DeliveredNotification,
    'category' | 'eventType' | 'entityType' | 'entityId'
  >,
): string {
  if (n.category === 'manual' || n.eventType.endsWith('.deleted'))
    return '/thong-bao';
  const id = typeof n.entityId === 'number' ? n.entityId : null;
  if (n.entityType === 'customer')
    return id ? `/customers?id=${id}` : '/customers';
  if (n.entityType === 'periodic_task' && id)
    return `/cong-viec-dinh-ky?focus=${id}`;
  if (n.entityType === 'fanpage' && id) return `/fanpage?id=${id}`;
  return '/thong-bao';
}

/** Tag thông báo đẩy (cùng tag = thay nhau trên màn hình; Topic suy từ tag = máy offline chỉ nhận bản mới nhất). */
export function pushTagFor(
  n: Pick<DeliveredNotification, 'eventType' | 'entityType' | 'entityId'>,
): string {
  return `${n.eventType}:${n.entityType ?? 'none'}:${n.entityId ?? 'batch'}`;
}

const clip = (s: string, max: number) =>
  s.length > max ? `${s.slice(0, max - 1)}…` : s;

/**
 * Nội dung đẩy. Chi tiết = đúng câu thông báo; Tóm gọn = chỉ tên Module (không lộ tên người / khách / Task trên màn
 * hình khoá). Payload giữ nhỏ (< 3 KB sau mã hoá).
 */
export function buildPushPayload(
  n: DeliveredNotification,
  mode: PushContentMode = 'detailed',
): PushPayload {
  const mod = moduleLabel(n);
  const tag = pushTagFor(n);
  if (mode === 'compact') {
    return {
      title: 'AZWorkbase',
      body: `${mod}: bạn có 1 thông báo mới`,
      url: pushUrlFor(n),
      tag,
    };
  }
  const body = n.body ? `${n.title}\n${n.body}` : n.title;
  return {
    title: `AZWorkbase · ${mod}`,
    body: clip(body, 400),
    url: pushUrlFor(n),
    tag,
  };
}

/** Header `Topic` (≤ 32 ký tự base64url): máy offline chỉ nhận bản MỚI NHẤT của cùng 1 tag. */
export const pushTopic = (tag: string) =>
  createHash('sha256').update(tag).digest('hex').slice(0, 32);
