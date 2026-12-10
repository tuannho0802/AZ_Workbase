import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lastWeeklyAt, nextWeeklyAt, weekDatesOf, weeklyDue, weeklyScanDates, weekStartOf } from './schedule.mjs';

// Giờ VN = UTC+7. 06/12/2026 là Chủ nhật.
const vn = (s) => new Date(`${s}+07:00`);
const cfg = { enabled: true, weekly: '23:59', weeklyDay: 0 };

test('tuần T2 -> T7, Chủ nhật thuộc tuần kết thúc hôm đó', () => {
  assert.equal(weekStartOf('2026-12-06'), '2026-11-30');
  assert.equal(weekStartOf('2026-12-07'), '2026-12-07');
  assert.deepEqual(weekDatesOf('2026-12-06'), ['2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05']);
});

test('mặc định 23:59 Chủ nhật: chưa tới giờ -> chưa chạy; tới giờ -> chạy đúng tuần; xong rồi thì thôi', () => {
  assert.equal(weeklyDue(vn('2026-12-06T23:58:00'), cfg), null);
  assert.equal(weeklyDue(vn('2026-12-06T23:59:00'), cfg), '2026-12-06');
  assert.equal(weeklyDue(vn('2026-12-06T23:59:30'), cfg, '2026-12-06'), null);
  // Ngày KPI hiện tại lúc 23:59 CN là CN -> T2..T7 đã chốt hết
  assert.deepEqual(weeklyScanDates('2026-12-06', '2026-12-06'), weekDatesOf('2026-12-06'));
});

test('lỡ giờ (máy tắt / đang bận): chạy bù trong 36 giờ, quá hạn thì bỏ; lỗi -> 60 phút sau thử lại', () => {
  assert.equal(weeklyDue(vn('2026-12-07T10:00:00'), cfg), '2026-12-06');
  assert.equal(weeklyDue(vn('2026-12-08T13:00:00'), cfg), null);
  const failAt = vn('2026-12-07T00:10:00').getTime();
  assert.equal(weeklyDue(vn('2026-12-07T00:30:00'), cfg, null, failAt), null);
  assert.equal(weeklyDue(vn('2026-12-07T01:11:00'), cfg, null, failAt), '2026-12-06');
});

test('đổi thứ / giờ; tắt lịch / bỏ trống giờ = không chạy', () => {
  const sat = { enabled: true, weekly: '20:00', weeklyDay: 6 };
  assert.deepEqual(lastWeeklyAt(vn('2026-12-05T21:00:00'), sat)?.cycle, '2026-12-05');
  // T7 20:00: ngày KPI hiện tại là T7 -> chỉ T2..T6 đã chốt
  assert.deepEqual(weeklyScanDates('2026-12-05', '2026-12-05'), ['2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04']);
  // Đặt sáng T2 -> tổng kết tuần VỪA XONG
  assert.deepEqual(weeklyScanDates('2026-12-07', '2026-12-07'), weekDatesOf('2026-12-06'));
  assert.equal(weeklyDue(vn('2026-12-06T23:59:00'), { ...cfg, enabled: false }), null);
  assert.equal(weeklyDue(vn('2026-12-06T23:59:00'), { ...cfg, weekly: '' }), null);
});

test('nextWeeklyAt: mốc kế tiếp', () => {
  assert.equal(nextWeeklyAt(vn('2026-12-03T10:00:00'), cfg).toISOString(), vn('2026-12-06T23:59:00').toISOString());
  assert.equal(nextWeeklyAt(vn('2026-12-07T10:00:00'), cfg, '2026-12-06').toISOString(), vn('2026-12-13T23:59:00').toISOString());
  assert.equal(nextWeeklyAt(vn('2026-12-03T10:00:00'), { ...cfg, weekly: '' }), null);
});
