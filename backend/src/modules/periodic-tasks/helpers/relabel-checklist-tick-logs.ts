/**
 * Đổi log CŨ "Sửa checklist item" (`checklist_item_updated`) mà thực chất chỉ là TICK / BỎ TICK sang đúng action mới
 * (`checklist_item_checked` / `checklist_item_unchecked`) - dùng cho migration `RelabelChecklistTickLogs`. Logic thuần.
 *
 * Nhận diện "chỉ tick": `isDone` đổi VÀ nội dung không đổi (hoặc bị ghi thiếu/undefined do lỗi cũ - log hiện
 * "Nội dung → Trống" dù DB không đổi). Dòng vừa đổi nội dung vừa tick -> giữ nguyên (không đoán).
 */
export interface ChecklistLogRow {
  id: number;
  oldData: unknown;
  newData: unknown;
}

export interface RelabelPlan {
  id: number;
  action: 'checklist_item_checked' | 'checklist_item_unchecked';
  newData: { itemId: unknown; content: unknown; isDone: boolean };
}

const obj = (v: unknown): Record<string, unknown> | null => {
  if (typeof v === 'string') {
    try {
      v = JSON.parse(v);
    } catch {
      return null;
    }
  }
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
};

export function planChecklistTickRelabel(rows: ChecklistLogRow[]): RelabelPlan[] {
  const out: RelabelPlan[] = [];
  for (const r of rows) {
    const o = obj(r.oldData);
    const n = obj(r.newData);
    if (!o || !n) continue;
    if (typeof o.isDone !== 'boolean' || typeof n.isDone !== 'boolean' || o.isDone === n.isDone) continue;
    const contentSame = n.content === undefined || n.content === null || n.content === o.content;
    if (!contentSame) continue;
    out.push({
      id: r.id,
      action: n.isDone ? 'checklist_item_checked' : 'checklist_item_unchecked',
      newData: { itemId: n.itemId ?? o.itemId ?? null, content: o.content ?? null, isDone: n.isDone },
    });
  }
  return out;
}
