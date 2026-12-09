import { emptyWatch } from './fanpage-kpi-follower-watch';
import { planCorrections, recomputeNewFollowers, resolvedWatch } from './fanpage-kpi-follower-verify';

const NOW = new Date('2026-12-09T03:00:00Z');

describe('resolvedWatch', () => {
  it('gỡ cờ spike + nhớ số đã xác minh', () => {
    const w = { ...emptyWatch(7), flag: 'spike' as const, flagFrom: 0, flagTo: 1594, flaggedAt: NOW, confirmedAt: NOW, dismissedById: 3 };
    const r = resolvedWatch(w, 0, '2026-12-04', NOW);
    expect(r).toMatchObject({ flag: null, flagFrom: null, flagTo: null, flaggedAt: null, confirmedAt: null, dismissedFollowers: 0, dismissedById: null, pageCreatedDate: '2026-12-04', checkedAt: NOW });
  });

  it('không có ngày tạo mới -> giữ ngày tạo cũ', () => {
    const w = { ...emptyWatch(7), pageCreatedDate: '2026-11-01', flag: 'young' as const, flagTo: 1200 };
    expect(resolvedWatch(w, 1200, undefined, NOW).pageCreatedDate).toBe('2026-11-01');
  });
});

describe('planCorrections', () => {
  const pts = [
    { date: '2026-12-06', followers: 0 },
    { date: '2026-12-07', followers: 1594 },
    { date: '2026-12-08', followers: 1600 },
    { date: '2026-12-09', followers: 1594 },
  ];

  it('số bị nghi là đọc nhầm (xác minh ra 0): sửa mọi mốc mang số nghi + mốc hôm nay', () => {
    expect(planCorrections(pts, 1594, 0, '2026-12-09')).toEqual(['2026-12-07', '2026-12-08', '2026-12-09']);
  });

  it('số bị nghi là số thật (xác minh ra ~1.600): chỉ đồng bộ mốc hôm nay', () => {
    expect(planCorrections(pts, 1594, 1600, '2026-12-09')).toEqual(['2026-12-09']);
  });

  it('không có cờ (bad = null): chỉ mốc hôm nay', () => {
    expect(planCorrections(pts, null, 1594, '2026-12-09')).toEqual([]);
    expect(planCorrections(pts, null, 5, '2026-12-09')).toEqual(['2026-12-09']);
  });

  it('bỏ qua mốc trống và mốc đã đúng', () => {
    expect(planCorrections([{ date: '2026-12-09', followers: null }, { date: '2026-12-08', followers: 0 }], 1594, 0, '2026-12-09')).toEqual([]);
  });
});

describe('recomputeNewFollowers', () => {
  it('tính lại ngày đã sửa + ngày liền sau', () => {
    const after = new Map<string, number | null>([
      ['2026-12-06', 0],
      ['2026-12-07', 0],
      ['2026-12-08', 0],
      ['2026-12-10', 5],
    ]);
    const r = recomputeNewFollowers(after, ['2026-12-07']);
    expect(r.get('2026-12-07')).toBe(0);
    expect(r.get('2026-12-08')).toBe(0);
    expect(r.has('2026-12-06')).toBe(false);
  });

  it('ngày liền trước trống -> null', () => {
    const after = new Map<string, number | null>([['2026-12-09', 3]]);
    expect(recomputeNewFollowers(after, ['2026-12-09']).get('2026-12-09')).toBeNull();
  });
});
