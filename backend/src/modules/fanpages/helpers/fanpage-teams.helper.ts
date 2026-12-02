/**
 * Phần THUẦN của Team Fanpage (không DB) - có test: fanpage-teams.helper.spec.ts.
 *  - Page thuộc team của người phụ trách CHÍNH (`ownerId`); người chưa vào team -> nhóm "Chưa có team".
 *  - So sánh team: follower (cuối kỳ, tăng trong kỳ, % tăng), số bài kỳ này vs kỳ trước, lượt xem / tương tác bài, chuỗi
 *    follower theo tuần / tháng để vẽ biểu đồ.
 */
import {
  DatedValue,
  GrowthBucket,
  buildGrowthSeries,
  carryForward,
  windowGain,
} from './fanpage-metrics.helper';

export const NO_TEAM_ID = 0;

export interface TeamRef {
  id: number;
  name: string;
  color: string;
  sortOrder: number;
  memberCount: number;
}

export interface TeamPageInput {
  id: number;
  ownerId: number | null;
  followers: DatedValue[];
  posts: number;
  postsPrev: number;
  views: number;
  likes: number;
  comments: number;
  shares: number;
}

export interface TeamCompareRow {
  teamId: number;
  name: string;
  color: string;
  members: number;
  pages: number;
  followers: number;
  /** Follower tăng trong kỳ (chỉ cộng Page đủ dữ liệu so sánh). */
  gain: number;
  /** % tăng follower = gain / follower đầu kỳ của các Page đó; null = chưa đủ dữ liệu. */
  gainPct: number | null;
  pagesWithGain: number;
  posts: number;
  postsPrev: number;
  /** % thay đổi số bài so với kỳ trước cùng độ dài; null = kỳ trước 0 bài. */
  postsChangePct: number | null;
  postsPerPage: number | null;
  views: number;
  likes: number;
  comments: number;
  shares: number;
  viewsPerPost: number | null;
  /** Follower cộng dồn theo từng bucket (carry-forward). */
  series: number[];
  /** Hạng theo follower tăng (1 = tăng nhiều nhất). */
  rank: number;
}

const pct = (num: number, den: number): number | null =>
  den > 0 ? Math.round((num / den) * 1000) / 10 : null;

/** Map userId -> teamId từ danh sách (teamId, userId). */
export const teamOfUser = (
  members: ReadonlyArray<{ teamId: number; userId: number }>,
): Map<number, number> => new Map(members.map((m) => [m.userId, m.teamId]));

export function compareTeams(
  teams: ReadonlyArray<TeamRef>,
  userTeam: ReadonlyMap<number, number>,
  pages: ReadonlyArray<TeamPageInput>,
  from: string,
  to: string,
  buckets: ReadonlyArray<GrowthBucket>,
): TeamCompareRow[] {
  const groups = new Map<number, TeamPageInput[]>(teams.map((t) => [t.id, []]));
  for (const p of pages) {
    const tid =
      (p.ownerId != null ? userTeam.get(p.ownerId) : undefined) ?? NO_TEAM_ID;
    const key = groups.has(tid) ? tid : NO_TEAM_ID;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(p);
  }
  const refs: TeamRef[] = [...teams].sort(
    (a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name, 'vi'),
  );
  if ((groups.get(NO_TEAM_ID)?.length ?? 0) > 0)
    refs.push({
      id: NO_TEAM_ID,
      name: 'Chưa có team',
      color: '#8c8c8c',
      sortOrder: 9999,
      memberCount: 0,
    });

  const rows: TeamCompareRow[] = refs.map((t) => {
    const list = groups.get(t.id) ?? [];
    let followers = 0;
    let gain = 0;
    let base = 0;
    let pagesWithGain = 0;
    for (const p of list) {
      followers += carryForward(p.followers, to)?.value ?? 0;
      const g = windowGain(p.followers, from, to);
      if (!g) continue;
      gain += g.gain;
      base += (carryForward(p.followers, to)?.value ?? 0) - g.gain;
      pagesWithGain++;
    }
    const sum = (
      k: 'posts' | 'postsPrev' | 'views' | 'likes' | 'comments' | 'shares',
    ) => list.reduce((a, p) => a + p[k], 0);
    const posts = sum('posts');
    const postsPrev = sum('postsPrev');
    const views = sum('views');
    const series = buildGrowthSeries(
      list.map((p) => ({ id: p.id, rows: p.followers })),
      buckets,
    ).points.map((pt) => pt.total);
    return {
      teamId: t.id,
      name: t.name,
      color: t.color,
      members: t.memberCount,
      pages: list.length,
      followers,
      gain,
      gainPct: pagesWithGain ? pct(gain, base) : null,
      pagesWithGain,
      posts,
      postsPrev,
      postsChangePct: postsPrev > 0 ? pct(posts - postsPrev, postsPrev) : null,
      postsPerPage: list.length
        ? Math.round((posts / list.length) * 10) / 10
        : null,
      views,
      likes: sum('likes'),
      comments: sum('comments'),
      shares: sum('shares'),
      viewsPerPost: posts ? Math.round(views / posts) : null,
      series,
      rank: 0,
    };
  });
  // Hạng theo follower tăng, rồi % tăng, rồi số bài (team chưa có Page nào xếp cuối).
  const ordered = [...rows].sort(
    (a, b) =>
      Number(b.pages > 0) - Number(a.pages > 0) ||
      b.gain - a.gain ||
      (b.gainPct ?? -1e9) - (a.gainPct ?? -1e9) ||
      b.posts - a.posts,
  );
  ordered.forEach((r, i) => (r.rank = i + 1));
  return rows;
}

/** Team phải còn ≥ 1 người sau khi chuyển người đi: trả tên các team sẽ bị trống (để báo lỗi). */
export function teamsLeftEmpty(
  current: ReadonlyArray<{ teamId: number; userId: number }>,
  targetTeamId: number,
  newMemberIds: ReadonlyArray<number>,
): number[] {
  const moving = new Set(newMemberIds);
  const remain = new Map<number, number>();
  for (const m of current) {
    if (m.teamId === targetTeamId) continue;
    remain.set(
      m.teamId,
      (remain.get(m.teamId) ?? 0) + (moving.has(m.userId) ? 0 : 1),
    );
  }
  return [...remain].filter(([, n]) => n === 0).map(([id]) => id);
}
