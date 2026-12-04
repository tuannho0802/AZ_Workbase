import { MigrationInterface, QueryRunner } from 'typeorm';
import { planChecklistTickRelabel, type ChecklistLogRow } from '../../modules/periodic-tasks/helpers/relabel-checklist-tick-logs';

/**
 * Lịch sử Công việc: tick / bỏ tick checklist trước đây bị log là "Sửa Checklist item" (kèm lỗi hiện "Nội dung →
 * Trống"). Từ bản này BE log đúng `checklist_item_checked` / `checklist_item_unchecked`; migration này đổi các dòng CŨ
 * chỉ-tick sang action mới (newData = { itemId, content, isDone }, oldData = NULL). Dòng sửa nội dung thật giữ nguyên.
 * Lô 500 dòng, chạy lại không đổi gì. down(): đổi ngược về `checklist_item_updated` (dạng isDone cũ -> mới).
 */
export class RelabelChecklistTickLogs1786529000000 implements MigrationInterface {
  name = 'RelabelChecklistTickLogs1786529000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    let lastId = 0;
    let changed = 0;
    for (;;) {
      const raw: { id: number; old_data: unknown; new_data: unknown }[] = await queryRunner.query(
        "SELECT id, old_data, new_data FROM periodic_task_audit_logs WHERE action = 'checklist_item_updated' AND id > ? ORDER BY id LIMIT 500",
        [lastId],
      );
      if (!raw.length) break;
      lastId = Number(raw[raw.length - 1].id);
      const rows: ChecklistLogRow[] = raw.map((r) => ({ id: Number(r.id), oldData: r.old_data, newData: r.new_data }));
      for (const p of planChecklistTickRelabel(rows)) {
        await queryRunner.query('UPDATE periodic_task_audit_logs SET action = ?, old_data = NULL, new_data = ? WHERE id = ?', [
          p.action,
          JSON.stringify(p.newData),
          p.id,
        ]);
        changed++;
      }
    }
    console.log(`[RelabelChecklistTickLogs] Đã đổi ${changed} dòng "Sửa Checklist item" (chỉ tick) sang Tick / Bỏ tick.`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    const rows: { id: number; new_data: unknown }[] = await queryRunner.query(
      "SELECT id, new_data FROM periodic_task_audit_logs WHERE action IN ('checklist_item_checked', 'checklist_item_unchecked')",
    );
    for (const r of rows) {
      let n: { itemId?: unknown; content?: unknown; isDone?: boolean } = {};
      try {
        n = typeof r.new_data === 'string' ? JSON.parse(r.new_data) : ((r.new_data as typeof n) ?? {});
      } catch {
        continue;
      }
      await queryRunner.query("UPDATE periodic_task_audit_logs SET action = 'checklist_item_updated', old_data = ?, new_data = ? WHERE id = ?", [
        JSON.stringify({ itemId: n.itemId ?? null, content: n.content ?? null, isDone: !n.isDone }),
        JSON.stringify({ itemId: n.itemId ?? null, content: n.content ?? null, isDone: !!n.isDone }),
        r.id,
      ]);
    }
  }
}
