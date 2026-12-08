import { datesFromFirstReel, fillStatus, nextPageStates, PageStateLike } from './fanpage-kpi-page-states';

const NOW = new Date('2026-12-08T11:00:00Z');
const page = (over: Record<string, unknown>) => ({ fanpageId: 1, name: 'P', ok: true, ...over }) as never;

describe('nextPageStates', () => {
  it('Page chưa có reel -> đánh dấu (giữ mốc lần đầu), bỏ ngày reel đầu tiên', () => {
    expect(nextPageStates(new Map(), [page({ ok: false, noReels: true })], NOW)).toEqual([
      { fanpageId: 1, noReelsAt: NOW, firstReelDate: null, checkedAt: NOW },
    ]);
    const first = new Date('2026-12-01T00:00:00Z');
    const prev = new Map<number, PageStateLike>([[1, { fanpageId: 1, noReelsAt: first, firstReelDate: null, checkedAt: first }]]);
    expect(nextPageStates(prev, [page({ ok: false, noReels: true })], NOW)[0].noReelsAt).toBe(first);
  });

  it('có reel -> xoá dấu chưa có reel, ghi ngày reel đầu tiên (giữ ngày sớm hơn)', () => {
    const prev = new Map<number, PageStateLike>([[1, { fanpageId: 1, noReelsAt: NOW, firstReelDate: null, checkedAt: NOW }]]);
    expect(nextPageStates(prev, [page({ firstReelDate: '2026-12-05' })], NOW)).toEqual([
      { fanpageId: 1, noReelsAt: null, firstReelDate: '2026-12-05', checkedAt: NOW },
    ]);
    const had = new Map<number, PageStateLike>([[1, { fanpageId: 1, noReelsAt: null, firstReelDate: '2026-12-03', checkedAt: NOW }]]);
    expect(nextPageStates(had, [page({ firstReelDate: '2026-12-05' })], NOW)).toEqual([]);
    expect(nextPageStates(had, [page({ firstReelDate: '2026-12-01' })], NOW)[0].firstReelDate).toBe('2026-12-01');
  });

  it('Page bình thường chưa từng đánh dấu / Page lỗi -> không ghi gì', () => {
    expect(nextPageStates(new Map(), [page({ clipsFound: 3 }), page({ fanpageId: 2, ok: false, error: 'x' })], NOW)).toEqual([]);
  });
});

describe('datesFromFirstReel', () => {
  it('bỏ ngày trước reel đầu tiên', () => {
    expect(datesFromFirstReel(['2026-12-01', '2026-12-03', '2026-12-04'], { firstReelDate: '2026-12-03' })).toEqual(['2026-12-03', '2026-12-04']);
    expect(datesFromFirstReel(['2026-12-01'], undefined)).toEqual(['2026-12-01']);
  });
});

describe('fillStatus (huy hiệu Đang kéo bù / Kẹt)', () => {
  const now = new Date('2026-12-08T11:00:00Z');
  it('Page mới thêm < 24 giờ -> đang kéo bù; > 24 giờ -> kẹt', () => {
    expect(fillStatus({ name: 'A', addedAt: new Date('2026-12-08T01:00:00Z') }, [], now)).toEqual({ status: 'filling' });
    expect(fillStatus({ name: 'A', addedAt: new Date('2026-12-06T01:00:00Z') }, [], now).status).toBe('stuck');
  });
  it('lượt quét gần đây báo Page lỗi -> kẹt kèm giờ (VN)', () => {
    const r = fillStatus({ name: 'A', addedAt: new Date('2026-12-08T09:00:00Z') }, [{ startedAt: '2026-12-08T10:00:00Z', pagesFailed: ['A'] }], now);
    expect(r).toMatchObject({ status: 'stuck' });
    expect(r.reason).toMatch(/17:00 08\/12/);
  });
});
