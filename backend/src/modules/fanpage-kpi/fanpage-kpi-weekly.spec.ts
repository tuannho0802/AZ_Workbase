import { buildWeekly, dedupeWeekItems, weeklyRunUpdates } from './fanpage-kpi-weekly';
import { weekDates, weekStartOf } from './fanpage-kpi-window';
import { emptyRunDetails } from './fanpage-kpi-run-details';
import { queueScan, supportsWeeklyScan, emptyBotState } from './fanpage-kpi-bot-state';

const reel = (id: string, views: number, over: Record<string, unknown> = {}) => ({ kind: 'clip', externalId: id, url: `https://www.facebook.com/reel/${id}/`, views, likes: 1, comments: 0, shares: 0, ...over });
const post = (id: string, likes: number) => ({ kind: 'post', externalId: id, url: `https://www.facebook.com/a/posts/${id}`, views: 0, likes, comments: 2, shares: 1 });

describe('Tuần tổng kết: T2 -> T7', () => {
  it('weekStartOf / weekDates: Chủ nhật thuộc tuần kết thúc hôm đó', () => {
    expect(weekStartOf('2026-12-06')).toBe('2026-11-30'); // CN
    expect(weekStartOf('2026-11-30')).toBe('2026-11-30'); // T2
    expect(weekStartOf('2026-12-03')).toBe('2026-11-30'); // T5
    expect(weekDates('2026-12-06')).toEqual(['2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05']);
  });
});

describe('buildWeekly', () => {
  const days = weekDates('2026-12-06');

  it('bỏ trùng mục nằm ở 2 ngày (giữ lần đọc ngày muộn hơn)', () => {
    const m = dedupeWeekItems([
      { fanpageId: 1, date: '2026-12-01', isFinal: true, scannedAt: null, items: [reel('r1', 100)] },
      { fanpageId: 1, date: '2026-12-02', isFinal: true, scannedAt: null, items: [reel('r1', 300), reel('r2', 50)] },
    ]);
    expect(m.get(1)!.map((x) => [x.externalId, x.views])).toEqual([
      ['r1', 300],
      ['r2', 50],
    ]);
  });

  it('tách reel / bài viết theo Page, từng ngày + tổng tuần, kèm reel/bài viết được cập nhật trong lượt tổng kết', () => {
    const run = emptyRunDetails();
    run.ingests = [
      {
        date: '2026-12-01',
        isFinal: true,
        at: 'x',
        pages: [
          {
            fanpageId: 1,
            pageName: 'A',
            before: null,
            after: { clipCount: 1, totalViews: 1, totalLikes: 0, totalComments: 0, followers: null },
            newFollowers: null,
            clipsAdded: 0,
            clipsRemoved: 0,
            skippedOutsideWindow: 0,
            sync: { postsCreated: 0, postsUpdated: 0, postsSkipped: 0, followers: 'none' },
            updates: { clips: { added: 0, updated: 2, unchanged: 1 }, posts: { added: 1, updated: 0, unchanged: 0 } },
          },
        ],
      },
      // Ngày ngoài tuần -> không tính
      { date: '2026-12-08', isFinal: true, at: 'x', pages: [] },
    ];
    run.botPages = [
      { fanpageId: 2, name: 'B', ok: false, error: 'Link Page lỗi' },
      { fanpageId: 1, name: 'A', ok: true, urlFixed: { from: 'https://www.facebook.com/share/x/', to: 'https://www.facebook.com/a', saved: true } },
    ];
    const w = buildWeekly({
      pageIds: [1, 2],
      days,
      dailies: [
        { fanpageId: 1, date: '2026-12-01', isFinal: true, scannedAt: null, items: [reel('r1', 1000), post('p1', 5)] },
        { fanpageId: 1, date: '2026-12-02', isFinal: true, scannedAt: null, items: [reel('r2', 500)] },
      ],
      run,
    });
    const a = w.rows[0];
    expect(a.days[0]).toEqual({ date: '2026-11-30', scanned: false, isFinal: false, clips: 0, posts: 0, views: 0 });
    expect(a.days[1]).toEqual({ date: '2026-12-01', scanned: true, isFinal: true, clips: 1, posts: 1, views: 1000 });
    expect(a.scannedDays).toBe(2);
    expect(a.reels).toEqual({ count: 2, views: 1500, likes: 2, comments: 0, shares: 0 });
    expect(a.posts).toEqual({ count: 1, views: 0, likes: 5, comments: 2, shares: 1 });
    expect(a.updates).toEqual({ clips: { added: 0, updated: 2, unchanged: 1 }, posts: { added: 1, updated: 0, unchanged: 0 } });
    expect(a.urlFixed?.saved).toBe(true);
    expect(w.rows[1]).toMatchObject({ fanpageId: 2, scannedDays: 0, updates: null, scanError: 'Link Page lỗi' });
    expect(w.summary).toMatchObject({ pages: 2, fullPages: 0, updatedPages: 1, errorPages: 1 });
    expect(w.summary.reels.count).toBe(2);
    expect(w.summary.posts.likes).toBe(5);
    expect(w.summary.updates).toEqual({ clips: { added: 0, updated: 2, unchanged: 1 }, posts: { added: 1, updated: 0, unchanged: 0 } });
  });

  it('chưa có lượt tổng kết -> updates null', () => {
    expect(weeklyRunUpdates(null, days).byPage.size).toBe(0);
    expect(buildWeekly({ pageIds: [1], days, dailies: [], run: null }).summary.updates).toBeNull();
  });
});

describe('Quét ngay: Tổng kết tuần', () => {
  it('bot cũ (< 1.1.4) không nhận Tổng kết tuần; bot mới nhận kèm các ngày T2-T7 đã bắt đầu', () => {
    expect(supportsWeeklyScan('1.1.3')).toBe(false);
    expect(supportsWeeklyScan('1.0.9')).toBe(false);
    // Tổng kết tuần phát hành ở bản 1.1.4 -> 1.1.4 / 1.1.5 phải nhận được (trước đây chặn nhầm ở 1.2.0).
    expect(supportsWeeklyScan('1.1.4')).toBe(true);
    expect(supportsWeeklyScan('1.1.5')).toBe(true);
    expect(supportsWeeklyScan('1.2.0')).toBe(true);
    expect(supportsWeeklyScan('2.0.0')).toBe(true);
    const old = emptyBotState();
    old.heartbeat = { status: 'idle', at: 'x', version: '1.1.3' } as never;
    expect(() => queueScan(old, { mode: 'weekly', requestedBy: null }, new Date())).toThrow(/v1\.1\.4/);
    const s = emptyBotState();
    s.heartbeat = { status: 'idle', at: 'x', version: '1.2.0' } as never;
    // 23:59 CN 06/12/2026 giờ VN = 16:59 UTC: ngày KPI hiện tại là CN -> T2..T7 đều đã chốt.
    const req = queueScan(s, { mode: 'weekly', date: '2026-12-06', requestedBy: null }, new Date('2026-12-06T16:59:00Z'))[0];
    expect(req).toMatchObject({ mode: 'weekly', date: '2026-12-06', dates: weekDates('2026-12-06') });
    // Giữa tuần: chỉ các ngày đã qua
    const s2 = emptyBotState();
    s2.heartbeat = { status: 'idle', at: 'x', version: '1.2.0' } as never;
    const mid = queueScan(s2, { mode: 'weekly', requestedBy: null }, new Date('2026-12-03T05:00:00Z'))[0]; // T5 12:00 VN
    expect(mid.dates).toEqual(['2026-11-30', '2026-12-01', '2026-12-02']);
  });
});
