import {
  clipTotals,
  isClipMissingEngagement,
  KpiClipRow,
  mergeKpiClips,
} from './fanpage-kpi-clips';

const row = (id: string, over: Partial<KpiClipRow> = {}): KpiClipRow => ({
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
