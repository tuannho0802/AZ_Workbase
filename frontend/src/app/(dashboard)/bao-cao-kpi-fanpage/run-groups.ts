import type { BotRun } from '@/lib/api/fanpage-kpi.api';

export type RunRow = BotRun & { hasDetails: boolean };
/** Nhóm các lượt bot bù từng Page liền nhau thành 1 dòng (giống thông báo gộp); bấm mở rộng để xem từng lượt. */
export type RunGroup = {
  id: string;
  group: true;
  runs: RunRow[];
  startedAt: string;
  finishedAt?: string;
  status: BotRun['status'];
  failed: number;
};
export type HistoryRow = (RunRow & { group?: false }) | RunGroup;

/** 2 lượt cách nhau tối đa bấy nhiêu thì vẫn cùng 1 đợt bù. */
export const RUN_GROUP_GAP_MS = 15 * 60 * 1000;

/** Lượt bot tự bù 1 Page (hàng đợi kéo số liệu Page mới) - loại được gộp. Lệnh "Kéo số liệu Page mới" từ web giữ riêng. */
const isFillRun = (r: RunRow) => r.mode === 'newpages' && r.source !== 'web';

/**
 * Gộp các lượt bù Page LIỀN NHAU (danh sách mới nhất trước, cách nhau <= 15 phút) thành 1 dòng nhóm. Nhóm chỉ có 1 lượt -> giữ
 * nguyên dòng đó. Trạng thái nhóm: đang chạy nếu có lượt đang chạy, lỗi nếu có lượt lỗi, còn lại thành công.
 */
export function groupRuns(rows: RunRow[]): HistoryRow[] {
  const out: HistoryRow[] = [];
  let cur: RunRow[] = [];
  const flush = () => {
    if (cur.length === 1) out.push(cur[0]);
    else if (cur.length > 1) {
      const failed = cur.filter((r) => r.status === 'failed').length;
      out.push({
        id: `group:${cur[0].id}`,
        group: true,
        runs: cur,
        startedAt: cur[cur.length - 1].startedAt,
        finishedAt: cur[0].finishedAt,
        status: cur.some((r) => r.status === 'running') ? 'running' : failed ? 'failed' : 'success',
        failed,
      });
    }
    cur = [];
  };
  for (const r of rows) {
    const prev = cur[cur.length - 1];
    if (isFillRun(r) && (!prev || new Date(prev.startedAt).getTime() - new Date(r.finishedAt ?? r.startedAt).getTime() <= RUN_GROUP_GAP_MS)) {
      cur.push(r);
      continue;
    }
    flush();
    if (isFillRun(r)) cur.push(r);
    else out.push(r);
  }
  flush();
  return out;
}

/** Tóm tắt 1 dòng nhóm: "10 Page: 7 OK, 3 chưa có reel" + vài tên Page. */
export function groupSummary(g: RunGroup): string {
  const n = g.runs.length;
  // Tóm tắt ngắn kiểu "Tên Page: 3 clip / chưa có reel / lỗi - ..." (lượt cũ ghi lời nhắn dài của bot -> lấy tên Page ở cuối).
  const names = g.runs
    .map((r) => {
      const m = r.message ?? '';
      const short = /^(.{1,80}?): (?:\d+ clip|chưa có reel|lỗi)/.exec(m);
      if (short) return short[1];
      const old = /giữ số cũ\):\s*([^·]+?)\s*(?:·|$)/.exec(m);
      return old ? old[1] : '';
    })
    .filter(Boolean);
  const noReels = g.runs.filter((r) => /chưa có reel/i.test(r.message ?? '')).length;
  const parts = [
    `${n} Page`,
    `${n - g.failed - noReels} OK`,
    noReels ? `${noReels} chưa có reel` : '',
    g.failed ? `${g.failed} lỗi` : '',
  ].filter(Boolean);
  const list = names.length ? ` - ${names.slice(0, 4).join(', ')}${names.length > 4 ? ` (+${names.length - 4})` : ''}` : '';
  return `${parts[0]}: ${parts.slice(1).join(', ')}${list}`;
}
