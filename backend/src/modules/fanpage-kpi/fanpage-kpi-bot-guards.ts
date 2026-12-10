// Kiểm tra dữ liệu bot gửi lên (ngoài class-validator của DTO) - hàm thuần, có test riêng (fanpage-kpi-bot-guards.spec.ts).
// Mục tiêu: bot gửi sai thì trả 400 RÕ LÝ DO thay vì ghi dữ liệu lạ vào DB (đã thử với backend thật 10/12/2026:
// ingest cho Page TikTok vẫn tạo số liệu 0 clip, 1 Page 2 lần trong 1 lần gửi bị ghi đè lẫn nhau, quét bù ngày tương lai vẫn
// trả danh sách, coverage from > to trả rỗng không báo).
import { kpiWindow } from './fanpage-kpi-window';

/** Lỗi dữ liệu bot gửi (controller / service đổi thành 400). */
export class BotInputError extends Error {}

/** Page thuộc Facebook (giống điều kiện danh sách Page cho bot - không xét tình trạng / lưu trữ). */
export function isFacebookFanpage(p: { url?: string | null; platformName?: string | null }): boolean {
  const platform = (p.platformName ?? '').toLowerCase();
  const url = (p.url ?? '').toLowerCase();
  return platform.includes('facebook') || url.includes('facebook.com') || url.includes('fb.com') || url.includes('fb.me/');
}

/** 1 Page xuất hiện 2 lần trong 1 lần gửi -> lần sau ghi đè lần trước (chế độ ghi đè) -> từ chối. */
export function assertUniquePages(pages: { fanpageId: number }[]): void {
  const seen = new Set<number>();
  const dup = new Set<number>();
  for (const p of pages) (seen.has(p.fanpageId) ? dup : seen).add(p.fanpageId);
  if (dup.size) throw new BotInputError(`Page id ${[...dup].join(', ')} gửi 2 lần trong cùng 1 lần gửi - mỗi Page chỉ gửi 1 lần / ngày KPI.`);
}

/** Page không phải Facebook (TikTok / YouTube / Zalo...) -> bot không quét được, không nhận số liệu. */
export function assertFacebookPages(pages: { id: number; name?: string | null; url?: string | null; platformName?: string | null }[]): void {
  const bad = pages.filter((p) => !isFacebookFanpage(p));
  if (bad.length)
    throw new BotInputError(`Page không phải Facebook, bot không gửi số liệu cho Page này: ${bad.map((p) => `${p.name ?? ''} (id ${p.id})`).join(', ')}`);
}

/** Ngày KPI chưa bắt đầu (khung 9:00 ngày đó chưa tới). */
export function assertDateStarted(date: string, now: Date = new Date()): void {
  if (kpiWindow(date).start.getTime() > now.getTime()) throw new BotInputError(`Ngày KPI ${date} chưa bắt đầu`);
}

/** Khoảng ngày coverage: from phải <= to. */
export function assertDateRange(from?: string, to?: string): void {
  if (from && to && from > to) throw new BotInputError(`Khoảng ngày không hợp lệ: từ ${from} sau ${to}`);
}
