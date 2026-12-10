import { describe, expect, it } from 'vitest';
import { botRunTypeLabel, isPostItem, postsSuffix, splitKinds, updatesText } from './kpi-format';

describe('kpi-format: bài viết (post)', () => {
  it('isPostItem: chỉ kind = post; backend cũ (không có kind) là clip', () => {
    expect(isPostItem({ kind: 'post' })).toBe(true);
    expect(isPostItem({ kind: 'clip' })).toBe(false);
    expect(isPostItem({})).toBe(false);
    expect(isPostItem({ kind: null })).toBe(false);
  });

  it('postsSuffix: ẩn khi 0 / không có, hiện "+N bài viết" khi có', () => {
    expect(postsSuffix(undefined)).toBe('');
    expect(postsSuffix(null)).toBe('');
    expect(postsSuffix(0)).toBe('');
    expect(postsSuffix(3)).toBe('+3 bài viết');
  });
});

describe('kpi-format: thống kê riêng bài viết + tổng kết tuần', () => {
  const clip = (over: Record<string, unknown>) => ({ externalId: 'x', url: null, title: null, publishedAt: '2026-12-01T03:00:00Z', views: 0, viewsText: null, likes: 0, comments: 0, shares: 0, meetsViews: false, ...over });

  it('splitKinds: backend cũ -> tự tách từ clips; bài viết không cộng lượt xem', () => {
    const r = splitKinds({ clips: [clip({ views: 500, likes: 2, comments: 1, shares: 1 }), clip({ kind: 'post', views: 0, likes: 7, comments: 3, shares: null })] as never });
    expect(r.reels).toEqual({ count: 1, views: 500, likes: 2, comments: 1, shares: 1 });
    expect(r.posts).toEqual({ count: 1, views: 0, likes: 7, comments: 3, shares: 0 });
    const ready = { count: 9, views: 0, likes: 0, comments: 0, shares: 0 };
    expect(splitKinds({ reels: ready, posts: ready, clips: [] }).reels.count).toBe(9);
  });

  it('updatesText + nhãn lượt Tổng kết tuần', () => {
    expect(updatesText(null)).toBe('—');
    expect(updatesText({ added: 1, updated: 4, unchanged: 2 })).toBe('+1 mới · 4 cập nhật · 2 không đổi');
    expect(botRunTypeLabel({ mode: 'weekly', dates: ['2026-11-30', '2026-12-05'] })).toBe('Tổng kết tuần 30/11 – 05/12');
    expect(botRunTypeLabel({ mode: 'weekly' })).toBe('Tổng kết tuần');
  });
});
