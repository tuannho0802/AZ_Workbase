import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BARE_COUNT_RE, finalDatesToSend, kpiDateOf, kpiWindow, msUntilStartToday, parseCount, reelsTabUrl, videoIdFromUrl, videosTabUrl } from './kpi-time.mjs';

test('khung 9:00 -> 9:00', () => {
  assert.equal(kpiWindow('2026-11-26').start.toISOString(), '2026-11-26T02:00:00.000Z');
  assert.equal(kpiDateOf(new Date('2026-11-27T01:59:00Z')), '2026-11-26');
});
test('ngày cần gửi + chạy bù', () => {
  const now = new Date('2026-11-27T03:00:00Z'); // 10:00 VN 27/11
  assert.deepEqual(finalDatesToSend(now, null), ['2026-11-26']);
  assert.deepEqual(finalDatesToSend(now, '2026-11-26'), []);
  assert.deepEqual(finalDatesToSend(now, '2026-11-23'), ['2026-11-24', '2026-11-25', '2026-11-26']);
  assert.equal(finalDatesToSend(now, '2026-10-01', 7).length, 7);
});
test('chờ tới 9:00', () => {
  assert.equal(msUntilStartToday(new Date('2026-11-27T00:30:00Z')), 90 * 60 * 1000); // 7:30 VN
  assert.equal(msUntilStartToday(new Date('2026-11-27T05:00:00Z')), 0);
});
test('đọc số view', () => {
  assert.equal(parseCount('1,8K lượt xem'), 1800);
  assert.equal(parseCount('806 lượt xem'), 806);
  assert.equal(parseCount('1,2 Tr lượt xem'), 1200000);
  assert.equal(parseCount('3.2K views'), 3200);
  assert.equal(parseCount('1.234 người theo dõi'), 1234);
  assert.equal(parseCount('849 người theo dõi • 1 đang theo dõi'), 849);
  assert.equal(parseCount('12,5 N người theo dõi'), 12500);
});
test('id video + link tab video', () => {
  assert.equal(videoIdFromUrl('https://www.facebook.com/61595827100074/videos/c%E1%BA%ADp-nh%E1%BA%ADt/1712374920486450/'), '1712374920486450');
  assert.equal(videoIdFromUrl('https://www.facebook.com/reel/2029329564424855/'), '2029329564424855');
  assert.equal(videosTabUrl('https://www.facebook.com/profile.php?id=61595827100074&mibextid=wwXIfr'), 'https://www.facebook.com/profile.php?id=61595827100074&sk=videos');
  assert.equal(videosTabUrl('https://www.facebook.com/giavang.vn/'), 'https://www.facebook.com/giavang.vn/videos');
});
test('link tab Reels (Page đăng Reels thì tab Video có thể trống) + link /people/ của Page kiểu mới', () => {
  assert.equal(reelsTabUrl('https://www.facebook.com/profile.php?id=61595827100074&mibextid=wwXIfr'), 'https://www.facebook.com/profile.php?id=61595827100074&sk=reels_tab');
  assert.equal(reelsTabUrl('https://www.facebook.com/giavang.vn/'), 'https://www.facebook.com/giavang.vn/reels/');
  assert.equal(videosTabUrl('https://www.facebook.com/people/Mach-Ngam-Vang/61580000000000/'), 'https://www.facebook.com/profile.php?id=61580000000000&sk=videos');
  assert.equal(reelsTabUrl('https://www.facebook.com/people/Mach-Ngam-Vang/61580000000000/?mibextid=x'), 'https://www.facebook.com/profile.php?id=61580000000000&sk=reels_tab');
  assert.ok(BARE_COUNT_RE.test('1,2K') && BARE_COUNT_RE.test('806') && BARE_COUNT_RE.test('3,4 Tr'));
  assert.ok(!BARE_COUNT_RE.test('0:15') && !BARE_COUNT_RE.test('Giá vàng hôm nay'));
});
