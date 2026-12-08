import test from 'node:test';
import assert from 'node:assert/strict';
import { notBeforeStart, POLL_LIMITS } from './common.mjs';

test('v1.0.7: giờ quét sáng sớm hơn giờ bắt đầu ngày KPI tự dời về đúng giờ đó', () => {
  assert.equal(notBeforeStart('08:00', 9), '09:00');
  assert.equal(notBeforeStart('08:59', 9), '09:00');
  assert.equal(notBeforeStart('09:00', 9), '09:00');
  assert.equal(notBeforeStart('10:15', 9), '10:15');
  assert.equal(notBeforeStart('', 9), ''); // trống = tắt lượt sáng
});

test('v1.0.7: chu kỳ liên lạc khi đang quét 10-600 giây', () => {
  assert.deepEqual(POLL_LIMITS.runningPollSeconds, [10, 600]);
});
