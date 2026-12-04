import {
  buildPushPayload,
  moduleLabel,
  type PushContentMode,
  type PushPayload,
} from './push-payload';
import type { DeliveredNotification } from '../notifications/notifications.service';

/** Gửi bù kiểu "từng thông báo": tối đa ngần này cái mới nhất, còn lại gom 1 dòng. */
export const CATCHUP_EACH_MAX = 10;

export type CatchupMode = 'summary' | 'each' | 'off';

/** "Công việc 5 · Khách hàng 2" - Module nhiều thông báo nhất đứng trước. */
export function moduleBreakdown(
  items: Pick<DeliveredNotification, 'category' | 'entityType'>[],
): string {
  const counts = new Map<string, number>();
  for (const i of items)
    counts.set(moduleLabel(i), (counts.get(moduleLabel(i)) ?? 0) + 1);
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([m, c]) => `${m} ${c}`)
    .join(' · ');
}

const summaryPayload = (userId: number, body: string): PushPayload => ({
  title: 'AZWorkbase · Gửi bù',
  body,
  url: '/thong-bao',
  tag: `catchup:${userId}`,
});

/**
 * Nội dung gửi bù sau giờ yên lặng (PLAN_PUSH mục 7). `items` = thông báo CHƯA ĐỌC trong khoảng yên lặng, đã lọc theo
 * khoá/quyền, MỚI NHẤT TRƯỚC. Tóm gọn (content_mode) -> không lộ chi tiết kể cả kiểu "từng thông báo".
 */
export function buildCatchupPayloads(
  userId: number,
  items: DeliveredNotification[],
  mode: CatchupMode,
  contentMode: PushContentMode = 'detailed',
): PushPayload[] {
  if (!items.length || mode === 'off') return [];
  if (mode === 'summary' || contentMode === 'compact') {
    const head = `Trong giờ yên lặng bạn có ${items.length} thông báo mới`;
    return [
      summaryPayload(
        userId,
        contentMode === 'compact'
          ? `${head}.`
          : `${head}: ${moduleBreakdown(items)}`,
      ),
    ];
  }
  const shown = items.slice(0, CATCHUP_EACH_MAX);
  const rest = items.slice(CATCHUP_EACH_MAX);
  // Gửi cũ -> mới để thông báo mới nhất nằm trên cùng màn hình.
  const out = shown.reverse().map((n) => buildPushPayload(n, contentMode));
  if (rest.length)
    out.unshift(
      summaryPayload(
        userId,
        `Và ${rest.length} thông báo khác trong giờ yên lặng: ${moduleBreakdown(rest)}`,
      ),
    );
  return out;
}
