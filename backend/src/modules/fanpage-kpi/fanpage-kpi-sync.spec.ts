import { ExistingPost, planPostMetrics, planPostSync, videoIdOf, vnDateOf } from './fanpage-kpi-sync.plan';

const post = (p: Partial<ExistingPost> & { id: number; url: string }): ExistingPost => ({
  title: null,
  postedDate: null,
  views: null,
  source: 'manual',
  externalId: null,
  ...p,
});
// 04:57 UTC = 11:57 giờ VN ngày 26/11
const clip = (id: string, views = 1000, extra: Record<string, unknown> = {}) => ({
  externalId: id,
  url: `https://www.facebook.com/reel/${id}/`,
  title: `Clip ${id}`,
  publishedAt: '2026-11-26T04:57:12.000Z',
  views,
  ...extra,
});

describe('fanpage-kpi-sync: đồng bộ clip bot -> bài đăng Fanpage', () => {
  it('vnDateOf theo giờ VN (23:30 UTC là ngày hôm sau ở VN)', () => {
    expect(vnDateOf('2026-11-26T04:57:12.000Z')).toBe('2026-11-26');
    expect(vnDateOf('2026-11-26T23:30:00.000Z')).toBe('2026-11-27');
  });

  it('videoIdOf nhận reel / videos / watch?v=', () => {
    expect(videoIdOf('https://www.facebook.com/reel/1712374920486450/')).toBe('1712374920486450');
    expect(videoIdOf('https://www.facebook.com/GiaVang/videos/my-slug/1712374920486450')).toBe('1712374920486450');
    expect(videoIdOf('https://www.facebook.com/watch/?v=1712374920486450')).toBe('1712374920486450');
    expect(videoIdOf('https://www.facebook.com/GiaVang')).toBeNull();
  });

  it('chưa có bài -> tạo bài mới với ngày đăng giờ VN, lượt xem, tiêu đề', () => {
    const plan = planPostSync([], [clip('1111111', 1800)]);
    expect(plan.create).toEqual([
      { externalId: '1111111', url: 'https://www.facebook.com/reel/1111111/', title: 'Clip 1111111', postedDate: '2026-11-26', views: 1800, likes: null, comments: null, shares: null },
    ]);
  });

  it('bài NHẬP TAY đã có (khác dạng link: m.facebook, tham số theo dõi, link watch), bot không có số mới -> bỏ qua, không đụng', () => {
    const existing = [
      post({ id: 1, url: 'https://m.facebook.com/reel/1111111?mibextid=abc', views: 10 }),
      post({ id: 2, url: 'https://www.facebook.com/watch/?v=2222222', views: 20 }),
    ];
    const plan = planPostSync(existing, [clip('1111111'), clip('2222222')]);
    expect(plan.create).toHaveLength(0);
    expect(plan.update).toHaveLength(0);
    expect(plan.skipped).toEqual([
      { id: 1, externalId: '1111111' },
      { id: 2, externalId: '2222222' },
    ]);
  });

  it('bài DO BOT tạo -> cập nhật lượt xem/tiêu đề/ngày nếu khác, không đổi thì đếm unchanged', () => {
    const existing = [
      post({ id: 5, url: 'https://www.facebook.com/reel/1111111', source: 'bot', externalId: '1111111', views: 500, title: 'Clip 1111111', postedDate: '2026-11-26' }),
      post({ id: 6, url: 'https://www.facebook.com/reel/3333333', source: 'bot', externalId: '3333333', views: 900, title: 'Clip 3333333', postedDate: '2026-11-26' }),
    ];
    const plan = planPostSync(existing, [clip('1111111', 1800), clip('3333333', 900)]);
    expect(plan.update).toEqual([
      { id: 5, patch: { views: 1800 }, before: { title: 'Clip 1111111', postedDate: '2026-11-26', views: 500, likes: null, comments: null, shares: null } },
    ]);
    expect(plan.unchanged).toBe(1);
  });

  it('clip trùng trong 1 lần gửi chỉ tạo 1 bài; clip không có url dùng link reel từ id', () => {
    const plan = planPostSync([], [clip('4444444'), clip('4444444'), { externalId: '5555555', publishedAt: '2026-11-26T04:57:12.000Z', views: 1 }]);
    expect(plan.create.map((c) => c.url)).toEqual(['https://www.facebook.com/reel/4444444/', 'https://www.facebook.com/reel/5555555/']);
    expect(plan.create[1].title).toBeNull();
  });

  it('bài DO BOT: cập nhật cảm xúc / bình luận / chia sẻ khi reel đổi; số không đọc được (null) thì giữ nguyên', () => {
    const existing = [post({ id: 5, url: 'https://www.facebook.com/reel/1111111', source: 'bot', externalId: '1111111', views: 900, title: 'Clip 1111111', postedDate: '2026-11-26', likes: 3, comments: 1, shares: 2 })];
    const plan = planPostSync(existing, [clip('1111111', 900, { likes: 10, comments: 1, shares: null })]);
    expect(plan.update[0].patch).toEqual({ likes: 10 });
  });

  it('bài NHẬP TAY trùng reel: bot bổ sung số tương tác + lượt xem khi bài chưa có số, KHÔNG ghi đè lượt xem đã nhập', () => {
    const existing = [
      post({ id: 1, url: 'https://www.facebook.com/reel/1111111' }),
      post({ id: 2, url: 'https://www.facebook.com/reel/2222222', views: 50 }),
    ];
    const plan = planPostSync(existing, [clip('1111111', 1800, { likes: 12, comments: 3, shares: 0 }), clip('2222222', 1800, { likes: 1, comments: 0, shares: 4 })]);
    expect(plan.update).toHaveLength(0);
    expect(plan.filled).toEqual([
      { id: 1, externalId: '1111111', patch: { views: 1800, likes: 12, comments: 3, shares: 0 }, before: { title: null, postedDate: null, views: null, likes: null, comments: null, shares: null } },
      { id: 2, externalId: '2222222', patch: { likes: 1, comments: 0, shares: 4 }, before: { title: null, postedDate: null, views: 50, likes: null, comments: null, shares: null } },
    ]);
  });

  it('planPostMetrics: bài bot lấy theo bot; bài nhập tay chỉ điền lượt xem khi trống; không đổi thì patch rỗng', () => {
    expect(planPostMetrics({ source: 'bot', views: 10, likes: 1, comments: 1, shares: 1 }, { views: 20, likes: 1, comments: 2, shares: 1 })).toEqual({ views: 20, comments: 2 });
    expect(planPostMetrics({ source: 'manual', views: 10, likes: null, comments: null, shares: null }, { views: 20, likes: 1, comments: 0, shares: 0 })).toEqual({ likes: 1, comments: 0, shares: 0 });
    expect(planPostMetrics({ source: 'manual', views: null }, { views: 20, likes: 1, comments: 0 })).toEqual({ views: 20, likes: 1, comments: 0 });
    expect(planPostMetrics({ source: 'bot', views: 20, likes: 1, comments: 0, shares: 0 }, { views: 20, likes: 1, comments: 0, shares: 0 })).toEqual({});
  });
});
