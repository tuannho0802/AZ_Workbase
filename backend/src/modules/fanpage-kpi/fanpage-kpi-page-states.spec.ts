import { classifyMissing, datesFromFirstReel, nextPageStates, PageStateLike } from './fanpage-kpi-page-states';

const NOW = new Date('2026-12-08T11:00:00Z');
const page = (over: Record<string, unknown>) => ({ fanpageId: 1, name: 'P', ok: true, ...over }) as never;

describe('nextPageStates', () => {
  it('Page chưa có reel -> đánh dấu (giữ mốc lần đầu), bỏ ngày reel đầu tiên', () => {
    expect(nextPageStates(new Map(), [page({ ok: false, noReels: true })], NOW)).toMatchObject([
      { fanpageId: 1, noReelsAt: NOW, firstReelDate: null, checkedAt: NOW },
    ]);
    const first = new Date('2026-12-01T00:00:00Z');
    const prev = new Map<number, PageStateLike>([[1, { fanpageId: 1, noReelsAt: first, firstReelDate: null, checkedAt: first }]]);
    expect(nextPageStates(prev, [page({ ok: false, noReels: true })], NOW)).toEqual([]); // đã đánh dấu từ trước -> giữ mốc lần đầu, không ghi lại
  });

  it('có reel -> xoá dấu chưa có reel, ghi ngày reel đầu tiên (giữ ngày sớm hơn)', () => {
    const prev = new Map<number, PageStateLike>([[1, { fanpageId: 1, noReelsAt: NOW, firstReelDate: null, checkedAt: NOW }]]);
    expect(nextPageStates(prev, [page({ firstReelDate: '2026-12-05' })], NOW)).toMatchObject([
      { fanpageId: 1, noReelsAt: null, firstReelDate: '2026-12-05', checkedAt: NOW },
    ]);
    const had = new Map<number, PageStateLike>([[1, { fanpageId: 1, noReelsAt: null, firstReelDate: '2026-12-03', checkedAt: NOW }]]);
    expect(nextPageStates(had, [page({ firstReelDate: '2026-12-05' })], NOW)).toEqual([]);
    expect(nextPageStates(had, [page({ firstReelDate: '2026-12-01' })], NOW)[0].firstReelDate).toBe('2026-12-01');
  });

  it('Page bình thường chưa từng đánh dấu -> không ghi gì; Page lỗi -> ghi lỗi gần nhất', () => {
    expect(nextPageStates(new Map(), [page({ clipsFound: 3 })], NOW)).toEqual([]);
    expect(nextPageStates(new Map(), [page({ fanpageId: 2, ok: false, error: 'x' })], NOW)).toMatchObject([{ fanpageId: 2, lastError: 'x', lastErrorAt: NOW }]);
  });
});

describe('datesFromFirstReel', () => {
  it('bỏ ngày trước reel đầu tiên', () => {
    expect(datesFromFirstReel(['2026-12-01', '2026-12-03', '2026-12-04'], { firstReelDate: '2026-12-03' })).toEqual(['2026-12-03', '2026-12-04']);
    expect(datesFromFirstReel(['2026-12-01'], undefined)).toEqual(['2026-12-01']);
  });
});

describe('nextPageStates: lỗi + Page chưa từng có clip', () => {
  const empty = 'Không thấy video nào ở tab Reels lẫn tab Video (phiên Facebook vẫn bình thường). KHÔNG gửi...';
  it('lỗi "không thấy video nào" ở Page CHƯA TỪNG có clip -> đánh dấu chưa có reel', () => {
    expect(nextPageStates(new Map(), [page({ ok: false, error: empty })], NOW, new Set([1]))[0]).toMatchObject({ noReelsAt: NOW, lastError: null });
  });
  it('Page đã có clip mà không thấy video -> chỉ ghi lỗi gần nhất (để web gắn Kẹt)', () => {
    expect(nextPageStates(new Map(), [page({ ok: false, error: empty })], NOW, new Set())[0]).toMatchObject({ noReelsAt: null, lastError: empty.slice(0, 300), lastErrorAt: NOW });
  });
  it('quét OK sau đó -> xoá lỗi', () => {
    const prev = new Map<number, PageStateLike>([[1, { fanpageId: 1, noReelsAt: null, firstReelDate: null, lastError: 'x', lastErrorAt: NOW, checkedAt: NOW }]]);
    expect(nextPageStates(prev, [page({})], NOW)[0]).toMatchObject({ lastError: null, lastErrorAt: null });
  });
});

describe('classifyMissing (không báo nhiễu)', () => {
  const now = new Date('2026-12-08T11:00:00Z');
  it('Page chưa có ngày nào / mọi ngày thiếu trước clip đầu tiên -> Page mới; thiếu ở giữa -> thiếu thật', () => {
    expect(classifyMissing({ haveDays: 0, missingDates: ['2026-12-01'] }, undefined, now)).toMatchObject({ category: 'new_page', status: 'filling' });
    expect(classifyMissing({ haveDays: 3, missingDates: ['2026-12-01', '2026-12-02'], firstClipDate: '2026-12-05' }, undefined, now)).toMatchObject({
      category: 'new_page',
      estimatedStart: '2026-12-05',
    });
    expect(classifyMissing({ haveDays: 3, missingDates: ['2026-12-06'], firstClipDate: '2026-12-01' }, undefined, now).category).toBe('gap');
  });
  it('Kẹt CHỈ khi bot báo lỗi Page trong 24 giờ qua', () => {
    const err = { lastError: 'Không thấy video', lastErrorAt: new Date('2026-12-08T05:00:00Z') };
    expect(classifyMissing({ haveDays: 3, missingDates: ['2026-12-06'] }, err, now)).toMatchObject({ status: 'stuck', reason: 'Không thấy video' });
    expect(classifyMissing({ haveDays: 3, missingDates: ['2026-12-06'] }, { ...err, lastErrorAt: new Date('2026-12-06T05:00:00Z') }, now).status).toBe('filling');
  });
});
