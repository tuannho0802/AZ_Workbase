// HÀNG ĐỢI BÙ SỐ LIỆU TỪNG PAGE (v1.0.6) - "poll bổ sung", tách khỏi 2 lượt quét chính sáng / tối.
// Web trả ĐỘ PHỦ (GET /fanpage-kpi-bot/coverage): khung ngày đã chốt [mốc = ngày cũ nhất trong Workbase, ngày đã chốt mới
// nhất] và các Page còn THIẾU ngày (Page mới thêm, Page lỡ quét). Bot xếp mỗi Page 1 mục, quét LẦN LƯỢT TỪNG PAGE cho đúng
// các ngày nó thiếu (ngày không có reel vẫn được ghi 0 clip = đã chốt), để Page mới khớp khung ngày với các Page cũ.

/**
 * Từ kết quả độ phủ -> danh sách mục cần bù. Page mới (chưa có ngày nào) lên trước, rồi Page thiếu nhiều ngày.
 * attempted[id] === mốc cuối `end` -> đã thử bù tới mốc này rồi (vd Page không có video nào) -> bỏ qua (trừ khi force).
 */
export function buildQueue(cov, { attempted = {}, force = false, source = 'auto' } = {}) {
  if (!cov?.pages?.length || !cov.end) return [];
  return cov.pages
    .filter((p) => p.missingDates?.length && (force || attempted[p.id] !== cov.end))
    .sort((a, b) => Number(b.haveDays === 0) - Number(a.haveDays === 0) || b.missingDates.length - a.missingDates.length || a.id - b.id)
    .map((p) => ({ id: p.id, name: p.name, dates: [...p.missingDates].sort(), end: cov.end, source }));
}

/** Gộp hàng đợi: mục mới thay mục cùng Page; mục người bấm (manual / web) đứng trước mục tự động. */
export function mergeQueue(queue, items) {
  const byId = new Map(queue.map((q) => [q.id, q]));
  for (const it of items) byId.set(it.id, { ...byId.get(it.id), ...it, failAt: 0 });
  const all = [...byId.values()];
  const manual = all.filter((q) => q.source !== 'auto');
  const auto = all.filter((q) => q.source === 'auto');
  return [...manual, ...auto];
}

/** Mục kế tiếp chạy được (bỏ qua mục vừa lỗi chưa đủ 60 phút; mục tự động chỉ khi bật tự bù). */
export function nextItem(queue, { now = Date.now(), autoEnabled = true, retryMs = 60 * 60_000 } = {}) {
  return queue.find((q) => (q.source !== 'auto' || autoEnabled) && (!q.failAt || now - q.failAt >= retryMs)) ?? null;
}

/** Chia các ngày thành các đoạn liên tiếp để hiện gọn: 01/12 -> 05/12, 07/12. */
export function describeDates(dates) {
  if (!dates?.length) return '';
  const dmy = (d) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;
  const runs = [];
  let start = dates[0];
  let prev = dates[0];
  const next = (d) => new Date(Date.parse(`${d}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
  for (const d of dates.slice(1)) {
    if (d === next(prev)) prev = d;
    else {
      runs.push(start === prev ? dmy(start) : `${dmy(start)} -> ${dmy(prev)}`);
      start = prev = d;
    }
  }
  runs.push(start === prev ? dmy(start) : `${dmy(start)} -> ${dmy(prev)}`);
  return runs.join(', ');
}
