import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CRASH_RETRY_MAX, crashRetryDelayMs, enqueueCrashRetry, nextCrashRetry, removeCrashRetry, retryModeOf } from './crash-retry.mjs';

const NOW = 1_800_000_000_000;

test('v1.2.3: Page bị bỏ qua vì trình duyệt sập -> xếp quét bù riêng, Tổng kết tuần giữ chế độ weekly (cập nhật)', () => {
  const { queue, givenUp } = enqueueCrashRetry([], [{ id: 7, name: 'Cô Huyền', reason: 'trình duyệt sập 2 lần khi quét' }], {
    mode: 'weekly',
    dates: ['2026-12-15', '2026-12-14'],
    now: NOW,
  });
  assert.deepEqual(givenUp, []);
  assert.deepEqual(queue, [
    { id: 7, name: 'Cô Huyền', mode: 'weekly', dates: ['2026-12-14', '2026-12-15'], attempts: 1, notBefore: NOW + 15 * 60_000, reason: 'trình duyệt sập 2 lần khi quét' },
  ]);
  assert.equal(retryModeOf('morning'), 'page');
  assert.equal(retryModeOf('evening'), 'page');
});

test('v1.2.3: chưa tới giờ -> không chạy; tới giờ -> lấy mục sớm nhất; chạy xong bỏ khỏi hàng đợi', () => {
  let { queue } = enqueueCrashRetry([], [{ id: 1, name: 'A' }], { mode: 'morning', dates: ['2026-12-20'], now: NOW });
  ({ queue } = enqueueCrashRetry(queue, [{ id: 2, name: 'B' }], { mode: 'weekly', dates: ['2026-12-14'], now: NOW - 60_000 }));
  assert.equal(nextCrashRetry(queue, NOW), null);
  const first = nextCrashRetry(queue, NOW + 16 * 60_000);
  assert.equal(first.id, 2, 'mục xếp trước tới hạn trước');
  queue = removeCrashRetry(queue, first);
  assert.deepEqual(queue.map((q) => q.id), [1]);
});

test('v1.2.3: sập tiếp khi quét bù -> chờ lâu hơn; quá 3 lần thì bỏ (không lặp mãi)', () => {
  assert.equal(crashRetryDelayMs(2), 30 * 60_000);
  let { queue } = enqueueCrashRetry([], [{ id: 1, name: 'A' }], { mode: 'page', dates: ['2026-12-20'], attempt: 1, now: NOW });
  assert.equal(queue[0].attempts, 2);
  assert.equal(queue[0].notBefore, NOW + 30 * 60_000);
  const r = enqueueCrashRetry([], [{ id: 1, name: 'A' }], { mode: 'page', dates: ['2026-12-20'], attempt: CRASH_RETRY_MAX, now: NOW });
  assert.deepEqual(r.queue, []);
  assert.deepEqual(r.givenUp, [{ id: 1, name: 'A' }]);
});

test('v1.2.3: cùng Page bị bỏ qua 2 lượt -> gộp ngày, không tạo 2 mục', () => {
  let { queue } = enqueueCrashRetry([], [{ id: 1, name: 'A' }], { mode: 'morning', dates: ['2026-12-20'], now: NOW });
  ({ queue } = enqueueCrashRetry(queue, [{ id: 1, name: 'A' }], { mode: 'evening', dates: ['2026-12-21'], now: NOW }));
  assert.equal(queue.length, 1);
  assert.deepEqual(queue[0].dates, ['2026-12-20', '2026-12-21']);
});
