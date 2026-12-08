import { classifyMissing, conciseRunMessage, datesFromFirstReel, nextPageStates, PageStateLike, pageLifecycle, resolveEmptyPages } from './fanpage-kpi-page-states';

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

describe('resolveEmptyPages (0 reel trong khoảng quét khi phiên tốt = không phải lỗi)', () => {
  const empty = 'Không thấy video nào ở tab Reels lẫn tab Video (phiên Facebook vẫn bình thường). KHÔNG gửi...';
  const run = (pages: unknown[], over = {}) => ({
    status: 'failed' as const,
    message: 'Đã gửi (không có): 0/1 Page OK, bỏ qua (không thấy video, giữ số cũ): A',
    dates: ['2026-12-06', '2026-12-07'],
    pagesOk: 0,
    pagesFailed: [],
    pages: pages as never,
    ...over,
  });
  it('Page đã có clip -> ghi 0 clip, Page OK, lượt thành công', () => {
    const r = resolveEmptyPages(run([{ fanpageId: 1, name: 'A', ok: false, error: empty }]), new Set());
    expect(r.zeroFill).toEqual([1]);
    expect(r.result).toMatchObject({ status: 'success', pagesOk: 1, pagesFailed: [] });
    expect(r.result.pages![0]).toMatchObject({ ok: true, clipsFound: 0 });
    expect(r.result.message).toMatch(/1 Page không có reel trong khoảng quét/);
  });
  it('Page chưa từng có clip -> đánh dấu chưa có reel, không ghi 0', () => {
    const r = resolveEmptyPages(run([{ fanpageId: 2, name: 'B', ok: false, error: empty }]), new Set([2]));
    expect(r.zeroFill).toEqual([]);
    expect(r.result.pages![0]).toMatchObject({ ok: false, noReels: true });
    expect(r.result.status).toBe('success');
  });
  it('còn Page lỗi thật khác -> lượt vẫn lỗi', () => {
    const r = resolveEmptyPages(
      run([{ fanpageId: 1, name: 'A', ok: false, error: empty }, { fanpageId: 3, name: 'C', ok: false, error: 'timeout' }], { pagesFailed: ['C'] }),
      new Set(),
    );
    expect(r.result.status).toBe('failed');
    expect(r.result.pagesFailed).toEqual(['C']);
  });
});

describe('conciseRunMessage (Lịch sử chạy: chỉ hành động)', () => {
  const base = { status: 'success' as const, message: 'Đã gửi (không có): 0/1 Page OK, 0 bài đăng mới, bỏ qua (không thấy video, giữ số cũ): X · Web: ...' };
  it('1 Page', () => {
    expect(conciseRunMessage({ ...base, pages: [{ fanpageId: 1, name: 'GIÁ VÀNG HÔM NAY', ok: false, noReels: true }] })).toBe('GIÁ VÀNG HÔM NAY: chưa có reel');
    expect(conciseRunMessage({ ...base, pages: [{ fanpageId: 1, name: 'A', ok: true, clipsFound: 3 }] })).toBe('A: 3 clip');
    expect(conciseRunMessage({ ...base, pages: [{ fanpageId: 1, name: 'A', ok: false, error: 'Timeout 60000ms. Chi tiết dài' }] })).toBe('A: lỗi - Timeout 60000ms');
  });
  it('nhiều Page', () => {
    const pages = [
      { fanpageId: 1, name: 'A', ok: true, clipsFound: 3 },
      { fanpageId: 2, name: 'B', ok: true, clipsFound: 2 },
      { fanpageId: 3, name: 'C', ok: false, noReels: true },
      { fanpageId: 4, name: 'D', ok: false, error: 'x' },
    ];
    expect(conciseRunMessage({ ...base, pages })).toBe('2/4 Page OK · 5 clip · 1 Page chưa có reel · lỗi: D');
  });
  it('không có kết quả từng Page / dừng bằng tay -> giữ lời nhắn bot', () => {
    expect(conciseRunMessage({ ...base, message: 'Đã xếp 10 Page' })).toBe('Đã xếp 10 Page');
  });
});

describe('Nghi bị ẩn + vòng đời Page', () => {
  const empty = 'Không thấy video nào ở tab Reels lẫn tab Video (phiên Facebook vẫn bình thường).';
  it('2 lượt liền không thấy video (Page có clip) -> Nghi bị ẩn; quét OK có clip -> bỏ nhãn', () => {
    const r1 = nextPageStates(new Map(), [page({ ok: false, error: empty })], NOW)[0];
    expect(r1).toMatchObject({ emptyStreak: 1, suspectHiddenAt: null });
    const later = new Date(NOW.getTime() + 3600_000);
    const r2 = nextPageStates(new Map([[1, r1]]), [page({ ok: false, error: empty })], later)[0];
    expect(r2).toMatchObject({ emptyStreak: 2, suspectHiddenAt: later });
    expect(nextPageStates(new Map([[1, r2]]), [page({ clipsFound: 2 })], later)[0]).toMatchObject({ emptyStreak: 0, suspectHiddenAt: null });
  });
  it('Page có clip gần đây -> không ghi 0 (để phát hiện bị ẩn)', () => {
    const r = resolveEmptyPages({ status: 'failed', pages: [{ fanpageId: 1, name: 'A', ok: false, error: empty }] }, new Set(), new Set([1]));
    expect(r.zeroFill).toEqual([]);
    expect(r.result.status).toBe('failed');
  });
  it('vòng đời', () => {
    const today = '2026-12-08';
    expect(pageLifecycle({ firstClipDate: '2026-12-05', lastClipDate: '2026-12-08' }, today)).toMatchObject({ status: 'starting' });
    expect(pageLifecycle({ firstClipDate: '2026-11-01', lastClipDate: '2026-12-07' }, today)).toEqual({ status: 'active' });
    expect(pageLifecycle({ firstClipDate: '2026-10-01', lastClipDate: '2026-11-25' }, today)).toMatchObject({ status: 'silent', since: '2026-11-25' });
    expect(pageLifecycle({ firstClipDate: '2026-09-01', lastClipDate: '2026-10-01' }, today)).toMatchObject({ suggestInactive: true });
    expect(pageLifecycle({ state: { noReelsAt: NOW, suspectHiddenAt: null, firstReelDate: null } }, today)).toMatchObject({ status: 'no_reels' });
    expect(pageLifecycle({ state: { noReelsAt: null, suspectHiddenAt: NOW, firstReelDate: null }, firstClipDate: '2026-10-01' }, today, NOW)).toMatchObject({ status: 'suspect_hidden' });
    expect(pageLifecycle({}, today)).toBeNull();
  });
});
