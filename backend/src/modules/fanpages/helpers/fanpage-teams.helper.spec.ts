import { buildGrowthBuckets } from './fanpage-metrics.helper';
import {
  NO_TEAM_ID,
  compareTeams,
  teamOfUser,
  teamsLeftEmpty,
} from './fanpage-teams.helper';

const teams = [
  { id: 1, name: 'Team A', color: '#1', sortOrder: 1, memberCount: 2 },
  { id: 2, name: 'Team B', color: '#2', sortOrder: 2, memberCount: 1 },
  { id: 3, name: 'Team C', color: '#3', sortOrder: 3, memberCount: 1 },
];
const page = (
  id: number,
  ownerId: number | null,
  f: Array<[string, number]>,
  posts = 0,
  postsPrev = 0,
  views = 0,
) => ({
  id,
  ownerId,
  followers: f.map(([date, value]) => ({ date, value })),
  posts,
  postsPrev,
  views,
  likes: 1,
  comments: 1,
  shares: 1,
});

describe('fanpage-teams.helper', () => {
  const from = '2026-11-01';
  const to = '2026-11-30';
  const buckets = buildGrowthBuckets(from, to, 'week');
  const userTeam = teamOfUser([
    { teamId: 1, userId: 10 },
    { teamId: 1, userId: 11 },
    { teamId: 2, userId: 20 },
  ]);

  it('Page vào team của người phụ trách chính; người chưa vào team -> "Chưa có team"; team không có Page vẫn hiện', () => {
    const rows = compareTeams(
      teams,
      userTeam,
      [
        page(
          1,
          10,
          [
            ['2026-10-31', 1000],
            ['2026-11-30', 1200],
          ],
          10,
          5,
          5000,
        ),
        page(
          2,
          11,
          [
            ['2026-10-31', 500],
            ['2026-11-30', 550],
          ],
          4,
          4,
          1000,
        ),
        page(
          3,
          20,
          [
            ['2026-10-31', 2000],
            ['2026-11-30', 2100],
          ],
          3,
          0,
          300,
        ),
        page(4, 99, [['2026-11-30', 10]], 1),
      ],
      from,
      to,
      buckets,
    );
    expect(rows.map((r) => [r.teamId, r.pages])).toEqual([
      [1, 2],
      [2, 1],
      [3, 0],
      [NO_TEAM_ID, 1],
    ]);
    const a = rows[0];
    expect(a).toMatchObject({
      followers: 1750,
      gain: 250,
      gainPct: 16.7,
      posts: 14,
      postsPrev: 9,
      postsChangePct: 55.6,
      postsPerPage: 7,
      views: 6000,
      viewsPerPost: 429,
      rank: 1,
    });
    expect(rows[1]).toMatchObject({
      gain: 100,
      gainPct: 5,
      postsChangePct: null,
      rank: 2,
    });
    expect(rows[2]).toMatchObject({
      pages: 0,
      gainPct: null,
      postsPerPage: null,
      rank: 4,
    });
    expect(rows[3]).toMatchObject({
      name: 'Chưa có team',
      gain: 0,
      pagesWithGain: 0,
    });
    expect(a.series.at(-1)).toBe(1750);
  });

  it('chuyển người sang team khác: báo team nào sẽ trống (mỗi team cần ≥ 1 người)', () => {
    const cur = [
      { teamId: 1, userId: 10 },
      { teamId: 1, userId: 11 },
      { teamId: 2, userId: 20 },
    ];
    expect(teamsLeftEmpty(cur, 3, [20])).toEqual([2]);
    expect(teamsLeftEmpty(cur, 3, [10])).toEqual([]);
    expect(teamsLeftEmpty(cur, 1, [10, 20])).toEqual([2]);
  });
});
