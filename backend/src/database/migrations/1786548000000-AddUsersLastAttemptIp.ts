import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * USERS-IP-03: lưu IP của LẦN THỬ ĐĂNG NHẬP gần nhất lên chính tài khoản (`users.last_attempt_ip/_at/_outcome`), để
 * trang Nhân viên đọc từ `users` (nhỏ) thay vì quét `ip_access_logs` (rất lớn, luôn bận).
 *
 * Chống kẹt prod:
 *  - Thêm cột: `lock_wait_timeout = 5` giây, thử tối đa 6 lần (nghỉ 3 s giữa các lần). Thất bại -> in ra các phiên đang
 *    giữ bảng để KILL, rồi báo lỗi (chưa đổi gì, chạy lại được).
 *  - Backfill từ `ip_access_logs` + `audit_logs`: chỉ ĐỌC (không khoá ghi), trần 60 s mỗi câu. Lỗi/bận -> BỎ QUA backfill,
 *    in cảnh báo, migration vẫn THÀNH CÔNG (tài khoản chưa có dữ liệu sẽ hiện "Chưa xác nhận IP", và tự có IP từ lần thử
 *    đăng nhập kế tiếp). KILL phiên kẹt xong thì chạy lại riêng backfill: `npm run backfill:login-ip`.
 * Idempotent: cột có rồi thì bỏ qua; backfill chỉ ghi vào tài khoản còn trống.
 */
export class AddUsersLastAttemptIp1786548000000 implements MigrationInterface {
  name = 'AddUsersLastAttemptIp1786548000000';

  private readonly columns: Array<[string, string]> = [
    ['last_attempt_ip', 'VARCHAR(45) NULL'],
    ['last_attempt_at', 'DATETIME NULL'],
    ['last_attempt_outcome', 'VARCHAR(32) NULL'],
  ];

  private async hasColumn(q: QueryRunner, name: string): Promise<boolean> {
    const rows: unknown[] = await q.query(
      `SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = ? LIMIT 1`,
      [name],
    );
    return rows.length > 0;
  }

  /** Các phiên đang chạy lâu / chờ khoá - in ra để người chạy migration biết cần KILL phiên nào. */
  private async describeBlockers(q: QueryRunner): Promise<string> {
    try {
      const rows: Array<{ id: number; time: number; state: string | null; info: string | null }> = await q.query(
        `SELECT ID AS id, TIME AS time, STATE AS state, LEFT(INFO, 140) AS info FROM information_schema.PROCESSLIST
          WHERE ID <> CONNECTION_ID() AND COMMAND <> 'Sleep' AND (TIME > 3 OR STATE LIKE '%lock%') ORDER BY TIME DESC LIMIT 10`,
      );
      if (!rows.length) return '(không thấy phiên nào đang chạy lâu)';
      return rows.map((r) => `  KILL ${r.id};  -- ${r.time}s | ${r.state ?? ''} | ${(r.info ?? '').replace(/\s+/g, ' ')}`).join('\n');
    } catch {
      return '(không đọc được PROCESSLIST)';
    }
  }

  private async setLockWait(q: QueryRunner, seconds: number): Promise<void> {
    await q.query(`SET SESSION lock_wait_timeout = ${Math.trunc(seconds)}`);
  }

  public async up(q: QueryRunner): Promise<void> {
    const rows: Array<{ v: unknown }> = await q.query(`SELECT @@SESSION.lock_wait_timeout AS v`);
    const original = Number(rows?.[0]?.v) || 31536000;
    try {
      await this.addColumns(q);
      await this.backfill(q);
    } finally {
      await this.setLockWait(q, original);
    }
  }

  private async addColumns(q: QueryRunner): Promise<void> {
    const missing: string[] = [];
    for (const [name, def] of this.columns) if (!(await this.hasColumn(q, name))) missing.push(`ADD COLUMN \`${name}\` ${def}`);
    if (!missing.length) return;

    await this.setLockWait(q, 5);
    for (let attempt = 1; ; attempt++) {
      try {
        await q.query(`ALTER TABLE \`users\` ${missing.join(', ')}`);
        return;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (!/lock wait timeout/i.test(msg)) throw err;
        if (attempt >= 6) {
          throw new Error(
            `Bảng users đang bị phiên khác giữ khoá nên chưa thêm được cột (đã thử 6 lần, mỗi lần chờ 5 s; chưa đổi gì).\n` +
            `Chạy các lệnh KILL dưới đây trên DB rồi chạy lại "npm run migration:run":\n${await this.describeBlockers(q)}`,
          );
        }
        console.warn(`[USERS-IP-03] bảng users đang bận, thử lại (${attempt}/6)...`);
        await new Promise((r) => setTimeout(r, 3000));
      }
    }
  }

  /** Public để `npm run backfill:login-ip` chạy lại riêng phần này (vd. sau khi KILL phiên kẹt). */
  async backfill(q: QueryRunner): Promise<void> {
    try {
      await this.setLockWait(q, 10);
      const users: Array<{ id: number; email: string | null }> = await q.query(
        `SELECT id, email FROM users WHERE last_attempt_ip IS NULL OR last_login_ip IS NULL`,
      );
      if (!users.length) return;
      const byEmail = new Map<string, number>();
      for (const u of users) if (u.email) byEmail.set(String(u.email).trim().toLowerCase(), Number(u.id));
      const wanted = new Set(users.map((u) => Number(u.id)));

      // 1 lượt quét gom MAX(id) (mọi kết quả) và MAX(id) thành công, theo user_id lẫn email. Chỉ đọc.
      const groups: Array<{ uid: number | null; em: string | null; last_id: number | null; ok_id: number | null }> = await q.query(
        `SELECT /*+ MAX_EXECUTION_TIME(60000) */ user_id AS uid, NULL AS em, MAX(id) AS last_id,
                MAX(CASE WHEN outcome = 'success' THEN id END) AS ok_id
           FROM ip_access_logs WHERE endpoint = 'auth/login' AND user_id IS NOT NULL GROUP BY user_id
         UNION ALL
         SELECT /*+ MAX_EXECUTION_TIME(60000) */ NULL, LOWER(email), MAX(id), MAX(CASE WHEN outcome = 'success' THEN id END)
           FROM ip_access_logs WHERE endpoint = 'auth/login' AND user_id IS NULL AND email IS NOT NULL GROUP BY LOWER(email)`,
      );

      const best = new Map<number, { last: number; ok: number }>();
      for (const g of groups) {
        const id = g.uid != null ? Number(g.uid) : byEmail.get(String(g.em ?? ''));
        if (id == null || !wanted.has(id)) continue;
        const cur = best.get(id) ?? { last: 0, ok: 0 };
        cur.last = Math.max(cur.last, Number(g.last_id) || 0);
        cur.ok = Math.max(cur.ok, Number(g.ok_id) || 0);
        best.set(id, cur);
      }
      const logIds = [...new Set([...best.values()].flatMap((b) => [b.last, b.ok]).filter((x) => x > 0))];
      const logs = new Map<number, { ip: string; outcome: string; created_at: Date }>();
      for (let i = 0; i < logIds.length; i += 500) {
        const chunk = logIds.slice(i, i + 500);
        const rows: Array<{ id: number; ip: string; outcome: string; created_at: Date }> = await q.query(
          `SELECT id, ip, outcome, created_at FROM ip_access_logs WHERE id IN (${chunk.map(() => '?').join(',')})`,
          chunk,
        );
        for (const r of rows) logs.set(Number(r.id), r);
      }

      let attempts = 0;
      let logins = 0;
      for (const [userId, b] of best) {
        const last = logs.get(b.last);
        if (last?.ip) {
          const res: unknown = await q.query(
            `UPDATE users SET last_attempt_ip = ?, last_attempt_at = ?, last_attempt_outcome = ? WHERE id = ? AND last_attempt_ip IS NULL`,
            [String(last.ip).slice(0, 45), last.created_at, String(last.outcome).slice(0, 32), userId],
          );
          if (this.affected(res)) attempts++;
        }
        const ok = logs.get(b.ok);
        if (ok?.ip) {
          const res: unknown = await q.query(
            `UPDATE users SET last_login_ip = ?, last_login_at = COALESCE(last_login_at, ?) WHERE id = ? AND last_login_ip IS NULL`,
            [String(ok.ip).slice(0, 45), ok.created_at, userId],
          );
          if (this.affected(res)) logins++;
        }
      }
      console.log(`[USERS-IP-03] backfill: ${attempts} tài khoản có IP thử đăng nhập, ${logins} tài khoản được bổ sung IP đăng nhập.`);
    } catch (err) {
      console.warn(
        `[USERS-IP-03] BỎ QUA backfill (cột đã thêm xong, migration vẫn thành công; tài khoản chưa có dữ liệu hiện "Chưa xác nhận IP"). ` +
        `Lý do: ${err instanceof Error ? err.message : String(err)}\nPhiên đang chạy lâu:\n${await this.describeBlockers(q)}`,
      );
    }
  }

  private affected(res: unknown): boolean {
    const r = res as { affectedRows?: number } | undefined;
    return Number(r?.affectedRows ?? 0) > 0;
  }

  public async down(q: QueryRunner): Promise<void> {
    for (const [name] of this.columns) {
      if (await this.hasColumn(q, name)) await q.query(`ALTER TABLE \`users\` DROP COLUMN \`${name}\``);
    }
  }
}
