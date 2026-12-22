// v1.2.3 - HÀNG ĐỢI QUÉT BÙ PAGE BỊ BỎ QUA VÌ TRÌNH DUYỆT SẬP / TREO.
// Lượt quét (run.mjs) tạm bỏ qua Page làm Chromium sập / treo nhiều lần thay vì dừng cả lượt. Agent xếp các Page đó vào hàng
// đợi này (state.json `crashRetry`) và quét bù RIÊNG từng Page bằng 1 tab, đúng chế độ + các ngày của lượt gốc (Tổng kết tuần
// vẫn gửi chế độ cập nhật). Mỗi Page thử tối đa `CRASH_RETRY_MAX` lần, cách nhau tăng dần; hết lượt thử thì bỏ khỏi hàng đợi
// (lượt lịch / độ phủ ngày đã chốt sau đó vẫn tự bù các ngày còn thiếu).

export const CRASH_RETRY_MAX = 3;
/** Chờ trước lần thử thứ n (1-based): 15, 30, 45 phút - cho máy nhả RAM, tránh lặp sập ngay. */
export const crashRetryDelayMs = (attempt) => 15 * 60_000 * Math.max(1, attempt);

/** Chế độ dùng khi quét bù: Tổng kết tuần giữ "weekly" (cập nhật, không ghi đè); còn lại quét riêng Page ("page"). */
export const retryModeOf = (mode) => (mode === 'weekly' ? 'weekly' : 'page');

/**
 * Thêm các Page bị bỏ qua của 1 lượt vào hàng đợi. `attempt` = số lần thử của lượt vừa chạy (lượt gốc = 0).
 * Page đã có trong hàng đợi -> gộp ngày, giữ số lần thử lớn hơn. Quá CRASH_RETRY_MAX -> trả trong `givenUp`.
 */
export function enqueueCrashRetry(queue, deferred, { mode, dates = [], attempt = 0, now = Date.now() } = {}) {
  const next = [...(queue ?? [])];
  const givenUp = [];
  for (const d of deferred ?? []) {
    const id = Number(d.id);
    if (!Number.isFinite(id)) continue;
    const attempts = attempt + 1;
    if (attempts > CRASH_RETRY_MAX) {
      givenUp.push({ id, name: d.name });
      continue;
    }
    const idx = next.findIndex((q) => q.id === id && q.mode === retryModeOf(mode));
    const item = {
      id,
      name: String(d.name ?? id).slice(0, 200),
      mode: retryModeOf(mode),
      dates: [...new Set([...(idx >= 0 ? next[idx].dates : []), ...dates])].sort(),
      attempts: Math.max(attempts, idx >= 0 ? next[idx].attempts : 0),
      notBefore: now + crashRetryDelayMs(attempts),
      reason: String(d.reason ?? '').slice(0, 200),
    };
    if (idx >= 0) next[idx] = item;
    else next.push(item);
  }
  return { queue: next, givenUp };
}

/** Mục tới hạn sớm nhất (hoặc null). */
export function nextCrashRetry(queue, now = Date.now()) {
  return [...(queue ?? [])].filter((q) => q.notBefore <= now).sort((a, b) => a.notBefore - b.notBefore)[0] ?? null;
}

/** Bỏ 1 mục (vừa lấy ra để chạy). */
export const removeCrashRetry = (queue, item) => (queue ?? []).filter((q) => !(q.id === item.id && q.mode === item.mode));
