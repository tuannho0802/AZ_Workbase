// ĐỒNG BỘ PAGE với web (v1.0.5). Mỗi lần liên lạc (heartbeat / chờ tín hiệu) web gửi kèm danh sách Page cần quét + NGÀY KPI
// GẦN NHẤT đã có số liệu của từng Page. Bot so với các ngày đã gửi cho mọi Page (mốc `lastSentFinal`) để tìm Page MỚI THÊM
// hoặc Page còn THIẾU số liệu, rồi tự kéo số liệu những ngày gần nhất cho riêng các Page đó -> Page mới có số liệu chung
// khung ngày với các Page cũ, không phải đợi tới ngày mai hay ai bấm quét.
import { addDays } from './kpi-time.mjs';

/**
 * Lên kế hoạch kéo số liệu cho Page mới / còn thiếu.
 *  - info: { ids, lastDates? } từ web (lastDates[id] = ngày gần nhất có số liệu, null = chưa có). Backend cũ không có
 *    lastDates -> chỉ coi Page có id MỚI (không có trong `known`) là cần kéo.
 *  - end: ngày KPI đã chốt mới nhất mà bot đã gửi cho mọi Page (lastSentFinal).
 *  - days: kéo tối đa bao nhiêu ngày gần nhất (tính tới `end`).
 *  - attempted: { [id]: end } - Page đã thử kéo tới mốc `end` này (vd Page không có video nào) -> không thử lại tới khi mốc đổi.
 * Trả { pageIds, dates, perPage: { [id]: from }, newIds, removedIds }.
 */
export function planPageBackfill(info, { known, end, days = 7, attempted = {} } = {}) {
  const ids = (info?.ids ?? []).map(Number).filter(Number.isInteger);
  const knownSet = Array.isArray(known) ? new Set(known.map(Number)) : null;
  const newIds = knownSet ? ids.filter((id) => !knownSet.has(id)) : [];
  const removedIds = knownSet ? [...knownSet].filter((id) => !ids.includes(id)) : [];
  const out = { pageIds: [], dates: [], perPage: {}, newIds, removedIds };
  if (!end || days < 1) return out;
  const windowStart = addDays(end, -(days - 1));
  const dateSet = new Set();
  for (const id of ids) {
    if (attempted[id] === end) continue;
    const hasLast = info?.lastDates && Object.prototype.hasOwnProperty.call(info.lastDates, String(id));
    const last = hasLast ? info.lastDates[String(id)] : undefined;
    let from;
    if (hasLast) {
      if (last && last >= end) continue; // đã đủ tới mốc chung
      from = last ? (addDays(last, 1) > windowStart ? addDays(last, 1) : windowStart) : windowStart;
    } else {
      if (!newIds.includes(id)) continue; // backend cũ: chỉ biết Page mới theo id
      from = windowStart;
    }
    out.pageIds.push(id);
    out.perPage[id] = from;
    for (let d = from; d <= end; d = addDays(d, 1)) dateSet.add(d);
  }
  out.dates = [...dateSet].sort();
  return out;
}
