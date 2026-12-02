import assert from 'node:assert/strict';
import { test } from 'node:test';
import { harvestTexts, harvestVideos, mayHaveVideoData, nearestEngagement, parseFbPayload } from './fb-data.mjs';

test('tách phản hồi: tiền tố for (;;); và nhiều object nối theo dòng (GraphQL streaming)', () => {
  assert.deepEqual(parseFbPayload('for (;;);{"a":1}'), [{ a: 1 }]);
  assert.deepEqual(parseFbPayload('{"a":1}\n{"b":2}\nrác'), [{ a: 1 }, { b: 2 }]);
  assert.deepEqual(parseFbPayload(''), []);
});

test('node Reel kiểu GraphQL: id trong video, giờ đăng + view + like + bình luận lồng nhau', () => {
  const payload = {
    data: {
      node: {
        reels_tab: {
          edges: [
            {
              node: {
                __typename: 'ReelCard',
                creation_time: 1764565200,
                video: { id: '1712374920486450', play_count: 1834, __typename: 'Video' },
                feedback: { reaction_count: { count: 12 }, total_comment_count: 3 },
              },
            },
            {
              node: {
                post_id: '9',
                short_form_video_context: { video: { id: '2029329564424855' }, playback_video: { id: '2029329564424855' } },
                video_id: '2029329564424855',
                publish_time: 1764568800,
                play_count_reduced: '2,3K',
                unified_reactors: { count: 40 },
                comments: { total_count: 5 },
              },
            },
          ],
        },
      },
    },
  };
  const m = harvestVideos(payload);
  assert.deepEqual(m.get('1712374920486450'), { id: '1712374920486450', publishTime: 1764565200, views: 1834, likes: 12, comments: 3 });
  const b = m.get('2029329564424855');
  assert.equal(b.publishTime, 1764568800);
  assert.equal(b.views, 2300);
  assert.equal(b.viewsText, '2,3K');
  assert.equal(b.likes, 40);
  assert.equal(b.comments, 5);
});

test('cùng 1 video ở nhiều chỗ -> gộp; không lấy nhầm số liệu của video bên cạnh', () => {
  const m = new Map();
  harvestTexts(
    [
      'for (;;);' + JSON.stringify({ x: { __typename: 'Video', id: '1111111', publish_time: 1764565200 } }),
      JSON.stringify({ y: { __typename: 'Video', id: '1111111', play_count: 900, sibling: { __typename: 'Video', id: '2222222', play_count: 5 } } }),
    ],
    m,
  );
  assert.deepEqual(m.get('1111111'), { id: '1111111', publishTime: 1764565200, views: 900 });
  assert.equal(m.get('2222222').views, 5);
});

test('id chung chung không phải video (Page, User...) -> bỏ qua; lọc nhanh chuỗi', () => {
  const m = harvestVideos({ page: { __typename: 'Page', id: '61595827100074', name: 'GIÁ VÀNG', follower_count: 849 } });
  assert.equal(m.size, 0);
  assert.equal(mayHaveVideoData('{"publish_time":1}'), true);
  assert.equal(mayHaveVideoData('{"foo":1}'), false);
});

test('số chia sẻ trong node reel: share_count object / số / chữ làm tròn', () => {
  const m = harvestVideos({
    a: { __typename: 'Video', id: '3333333', publish_time: 1764565200, feedback: { share_count: { count: 7 } } },
    b: { __typename: 'Video', id: '4444444', publish_time: 1764565200, i18n_share_count: '1,2K' },
  });
  assert.equal(m.get('3333333').shares, 7);
  assert.equal(m.get('4444444').shares, 1200);
});

test('trang reel: lấy cảm xúc / bình luận / chia sẻ GẦN id reel nhất (bỏ qua reel gợi ý), đọc được JSON bị escape', () => {
  const other = '{"video":{"id":"9999999"},"feedback":{"reaction_count":{"count":500},"share_count":{"count":90},"total_comment_count":80}}';
  const mine = '{"video":{"id":"1712374920486450"},"publish_time":1764565200,"feedback":{"reaction_count":{"count":12},"share_count":{"count":3},"total_comment_count":4}}';
  const r = nearestEngagement(other + 'x'.repeat(5000) + mine, '1712374920486450');
  assert.deepEqual(r, { likes: 12, comments: 4, shares: 3, publishTime: 1764565200 });
  const escaped = mine.replace(/"/g, '\\"');
  assert.deepEqual(nearestEngagement(escaped, '1712374920486450'), r);
  assert.equal(nearestEngagement('{"i18n_share_count":"1,5K"} 1712374920486450', '1712374920486450').shares, 1500);
  assert.deepEqual(nearestEngagement('không có gì', '123456'), { likes: null, comments: null, shares: null, publishTime: null });
});
