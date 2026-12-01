import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Báo cáo KPI Fanpage: bảng `fanpage_kpi_bot_runs` lưu LỊCH SỬ các lượt bot quét để web phân trang (20 lượt/trang)
 * và giữ được lâu (trước đây chỉ giữ 30 lượt gần nhất trong 1 dòng `settings`). Cron dọn log (mặc định TẮT) xoá lượt
 * cũ hơn số ngày giữ (mặc định 30) ở bảng này + `fanpage_kpi_run_details`.
 * Chép sẵn các lượt đang có trong `settings.fanpage_kpi.bot_state` sang bảng mới. Idempotent; down() chỉ xoá bảng.
 */
export class CreateFanpageKpiBotRuns1786514000000 implements MigrationInterface {
  name = 'CreateFanpageKpiBotRuns1786514000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    if (!(await queryRunner.hasTable('fanpage_kpi_bot_runs'))) {
      await queryRunner.query(`
        CREATE TABLE \`fanpage_kpi_bot_runs\` (
          \`id\` VARCHAR(32) NOT NULL,
          \`source\` VARCHAR(10) NOT NULL,
          \`mode\` VARCHAR(10) NOT NULL,
          \`report_date\` VARCHAR(10) NULL DEFAULT NULL,
          \`status\` VARCHAR(10) NOT NULL,
          \`requested_by_id\` INT NULL DEFAULT NULL,
          \`requested_by_name\` VARCHAR(100) NULL DEFAULT NULL,
          \`started_at\` DATETIME(3) NOT NULL,
          \`finished_at\` DATETIME(3) NULL DEFAULT NULL,
          \`dates\` TEXT NULL,
          \`pages_ok\` INT NULL DEFAULT NULL,
          \`pages_failed\` TEXT NULL,
          \`message\` TEXT NULL,
          \`created_at\` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
          \`updated_at\` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
          PRIMARY KEY (\`id\`),
          INDEX \`IDX_fanpage_kpi_bot_runs_started\` (\`started_at\`)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
      `);
    }

    // Chép lịch sử đang có trong settings (tối đa 30 lượt) sang bảng mới.
    const rows = (await queryRunner.query(
      "SELECT value FROM settings WHERE `key` = 'fanpage_kpi.bot_state' LIMIT 1",
    )) as Array<{ value: string }>;
    let runs: Array<Record<string, unknown>> = [];
    try {
      const state = JSON.parse(rows?.[0]?.value ?? '{}') as {
        runs?: Array<Record<string, unknown>>;
      };
      runs = Array.isArray(state.runs) ? state.runs : [];
    } catch {
      runs = [];
    }
    for (const r of runs) {
      if (typeof r.id !== 'string' || typeof r.startedAt !== 'string') continue;
      const by = r.requestedBy as
        | { id?: number; name?: string }
        | null
        | undefined;
      const str = (v: unknown, def: string) =>
        (typeof v === 'string' ? v : def).slice(0, 10);
      await queryRunner.query(
        `INSERT IGNORE INTO fanpage_kpi_bot_runs
           (id, source, mode, report_date, status, requested_by_id, requested_by_name, started_at, finished_at, dates, pages_ok, pages_failed, message)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          r.id,
          str(r.source, 'web'),
          str(r.mode, 'catchup'),
          typeof r.date === 'string' ? r.date : null,
          str(r.status, 'success'),
          by?.id ?? null,
          by?.name ? by.name.slice(0, 100) : null,
          new Date(r.startedAt),
          typeof r.finishedAt === 'string' ? new Date(r.finishedAt) : null,
          Array.isArray(r.dates) ? JSON.stringify(r.dates) : null,
          typeof r.pagesOk === 'number' ? r.pagesOk : null,
          Array.isArray(r.pagesFailed) ? JSON.stringify(r.pagesFailed) : null,
          typeof r.message === 'string' ? r.message : null,
        ],
      );
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE IF EXISTS `fanpage_kpi_bot_runs`');
  }
}
