import {
  clipTotals,
  diffItemsByKind,
  diffUpdatesByKind,
  kindTotals,
  isClipMissingEngagement,
  kindOf,
  KpiClipRow,
  mergeKpiClips,
} from './fanpage-kpi-clips';

const row = (id: string, over: Partial<KpiClipRow> = {}): KpiClipRow => ({
  kind: 'clip',
  externalId: id,
  url: `https://www.facebook.com/reel/${id}/`,
  title: `Clip ${id}`,
  publishedAt: new Date('2026-12-01T03:00:00.000Z'),
  views: 100,
  viewsText: '100',
  likes: 1,
  comments: 0,
  shares: null,
  ...over,
});
const inc = (id: string, over: Record<string, unknown> = {}) => ({
  externalId: id,
  publishedAt: '2026-12-01T03:00:00.000Z',
  views: 200,
  likes: 5,
  comments: 2,
  ...over,
});

describe('fanpage-kpi-clips: gộp clip khi bot gửi số liệu', () => {
  it('replace: danh sách mới là toàn bộ clip (clip cũ không có bị bỏ), số không đọc được giữ số cũ', () => {
    const { clips } = mergeKpiClips(
      [row('1', { shares: 3 }), row('2')],
      [inc('1')],
      'replace',
    );
    expect(clips.map((c) => c.externalId)).toEqual(['1']);
    expect(clips[0]).toMatchObject({
      views: 200,
      likes: 5,
      comments: 2,
      shares: 3,
      title: 'Clip 1',
      url: 'https://www.facebook.com/reel/1/',
    });
  });

  it('merge (quét bù): cập nhật clip gửi lên, giữ clip khác, thêm clip mới; sắp theo giờ đăng', () => {
    const existing = [
      row('1'),
      row('2', { publishedAt: new Date('2026-12-01T05:00:00.000Z') }),
    ];
    const { clips, touched } = mergeKpiClips(
      existing,
      [
        inc('2', { shares: 4 }),
        inc('3', { publishedAt: '2026-12-01T02:00:00.000Z', shares: 0 }),
      ],
      'merge',
    );
    expect(clips.map((c) => c.externalId)).toEqual(['3', '1', '2']);
    expect(clips.find((c) => c.externalId === '2')).toMatchObject({
      views: 200,
      shares: 4,
    });
    expect(clips.find((c) => c.externalId === '1')).toMatchObject({
      views: 100,
      shares: null,
    });
    expect(touched.map((c) => c.externalId)).toEqual(['2', '3']);
    expect(clipTotals(clips)).toEqual({
      clipCount: 3,
      postCount: 0,
      totalViews: 500,
      totalLikes: 11,
      totalComments: 4,
      totalShares: 4,
    });
  });

  it('thiếu số liệu = chưa có số chia sẻ (0 chia sẻ vẫn là đủ)', () => {
    expect(isClipMissingEngagement({ shares: null })).toBe(true);
    expect(isClipMissingEngagement({ shares: 0 })).toBe(false);
  });
});

describe('fanpage-kpi-clips: bài viết (post) tách khỏi clip', () => {
  it('kindOf: ưu tiên kind bot gửi, không có thì suy từ link /posts/ hoặc permalink.php', () => {
    expect(kindOf({ kind: 'post', url: 'https://www.facebook.com/reel/123456789/' })).toBe('post');
    expect(kindOf({ kind: 'clip', url: 'https://www.facebook.com/page/posts/123' })).toBe('clip');
    expect(kindOf({ url: 'https://www.facebook.com/page/posts/pfbid0abc' })).toBe('post');
    expect(kindOf({ url: 'https://www.facebook.com/permalink.php?story_fbid=1&id=2' })).toBe('post');
    expect(kindOf({ url: 'https://www.facebook.com/reel/1712374920486450/' })).toBe('clip');
    expect(kindOf({ url: 'https://www.facebook.com/page/videos/99887766/' })).toBe('clip');
    expect(kindOf({})).toBe('clip');
  });

  it('bot v1.1.1 (không gửi kind): bài viết gửi như clip vẫn được gắn post qua link', () => {
    const { clips } = mergeKpiClips([], [inc('p1', { url: 'https://www.facebook.com/page/posts/111', views: 0 }), inc('r1', { url: 'https://www.facebook.com/reel/222222/' })]);
    expect(clips.map((c) => [c.externalId, c.kind]).sort()).toEqual([['p1', 'post'], ['r1', 'clip']]);
  });

  it('merge: bài viết giữ kind lần trước khi lần này không có link / kind', () => {
    const { clips } = mergeKpiClips([row('p1', { kind: 'post', url: 'https://www.facebook.com/page/posts/111' })], [inc('p1', { url: undefined })], 'merge');
    expect(clips[0].kind).toBe('post');
  });

  it('clipTotals: clipCount / totalViews chỉ tính clip, cảm xúc-bình luận-chia sẻ tính cả bài viết, postCount tách riêng', () => {
    const t = clipTotals([
      row('r1', { views: 500, likes: 3, comments: 1, shares: 2 }),
      row('p1', { kind: 'post', views: 0, likes: 10, comments: 4, shares: 5 }),
      row('p2', { kind: 'post', views: 99, likes: 1, comments: 0, shares: null }),
    ]);
    expect(t).toEqual({ clipCount: 1, postCount: 2, totalViews: 500, totalLikes: 14, totalComments: 5, totalShares: 7 });
  });

  it('isClipMissingEngagement: bài viết không bị coi là thiếu số liệu (không có Quét bù cho bài viết)', () => {
    expect(isClipMissingEngagement({ kind: 'post', shares: null })).toBe(false);
    expect(isClipMissingEngagement({ kind: 'clip', shares: null })).toBe(true);
    expect(isClipMissingEngagement({ shares: null })).toBe(true);
    expect(isClipMissingEngagement({ kind: 'clip', shares: 0 })).toBe(false);
  });
});

describe('kindOf - link bài viết (Page profile.php giao diện mới)', () => {
  it.each([
    'https://www.facebook.com/PageA/posts/pfbid02abc',
    'https://www.facebook.com/permalink.php?story_fbid=pfbid02abc&id=61500000',
    'https://www.facebook.com/profile.php?id=61500000&story_fbid=pfbid02abc',
    'https://www.facebook.com/story.php?story_fbid=123&id=456',
    'https://www.facebook.com/photo/?fbid=789&set=pcb.123',
    'https://www.facebook.com/photo.php?fbid=789',
    'https://www.facebook.com/PageA/photos/a.1/789/',
  ])('%s -> post', (url) => {
    expect(kindOf({ url })).toBe('post');
  });

  it.each([
    'https://www.facebook.com/reel/1712374920486450/',
    'https://www.facebook.com/PageA/videos/1712374920486450/',
    'https://www.facebook.com/watch/?v=1712374920486450',
    null,
  ])('%s -> clip', (url) => {
    expect(kindOf({ url })).toBe('clip');
  });

  it('kind bot gửi luôn thắng suy từ link', () => {
    expect(kindOf({ kind: 'clip', url: 'https://www.facebook.com/photo/?fbid=1' })).toBe('clip');
    expect(kindOf({ kind: 'post', url: 'https://www.facebook.com/reel/1/' })).toBe('post');
  });
});

describe('diffItemsByKind - bài viết không lẫn vào clip mới / mất', () => {
  it('tách clip và bài viết', () => {
    const before = [row('c1'), row('c2'), row('p1', { kind: 'post', url: 'https://www.facebook.com/A/posts/p1' })];
    const after = [row('c1'), row('c3'), row('p2', { kind: 'post', url: 'https://www.facebook.com/A/posts/p2' }), row('p3', { kind: 'post', url: 'https://www.facebook.com/A/posts/p3' })];
    expect(diffItemsByKind(before, after)).toEqual({ clipsAdded: 1, clipsRemoved: 1, postsAdded: 2, postsRemoved: 1 });
  });

  it('clipTotals: postCount riêng, clipCount / totalViews chỉ tính clip', () => {
    const t = clipTotals([row('c1', { views: 500 }), row('p1', { kind: 'post', views: 0, likes: 7 })]);
    expect([t.clipCount, t.postCount, t.totalViews, t.totalLikes]).toEqual([1, 1, 500, 8]);
  });
});

describe('diffUpdatesByKind / kindTotals (Tổng kết tuần + thống kê riêng bài viết)', () => {
  it('đếm mục mới / được cập nhật / không đổi, tách reel và bài viết', () => {
    const before = [row('c1', { views: 100 }), row('c2', { views: 50 }), row('p1', { kind: 'post', likes: 3 })];
    const touched = [
      row('c1', { views: 180 }), // cập nhật
      row('c2', { views: 50 }), // không đổi
      row('c9'), // mới
      row('p1', { kind: 'post', likes: 5 }), // bài viết cập nhật
      row('p2', { kind: 'post' }), // bài viết mới
    ];
    expect(diffUpdatesByKind(before, touched)).toEqual({ clips: { added: 1, updated: 1, unchanged: 1 }, posts: { added: 1, updated: 1, unchanged: 0 } });
  });

  it('chia sẻ chưa đọc được (null) không tính là đổi', () => {
    expect(diffUpdatesByKind([row('c1', { shares: 4 })], [row('c1', { shares: null })]).clips).toEqual({ added: 0, updated: 0, unchanged: 1 });
  });

  it('kindTotals: bài viết tính riêng, không cộng lượt xem', () => {
    const t = kindTotals([row('c1', { views: 500, likes: 2, comments: 1, shares: 1 }), row('p1', { kind: 'post', views: 0, likes: 7, comments: 3, shares: null })]);
    expect(t.reels).toEqual({ count: 1, views: 500, likes: 2, comments: 1, shares: 1 });
    expect(t.posts).toEqual({ count: 1, views: 0, likes: 7, comments: 3, shares: 0 });
  });
});
