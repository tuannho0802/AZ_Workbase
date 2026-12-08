import { test } from 'node:test';
import assert from 'node:assert/strict';
import { NotLoggedInError } from './facebook.mjs';
import { runFollowerWatch, WATCH_BATCH } from './follower-watch.mjs';

const item = (id, reason = 'age') => ({ id, name: `P${id}`, url: `https://www.facebook.com/p${id}`, reason });
const setup = (readPageInfo) => {
  const sent = [];
  const closed = [];
  return {
    sent,
    closed,
    run: (items, extra = {}) =>
      runFollowerWatch({
        api: { sendFollowers: async (b) => (sent.push(b), { flagged: false }) },
        items,
        delay: async () => {},
        log: () => {},
        deps: { open: async () => ({ page: {}, close: async () => closed.push(1) }), readPageInfo },
        ...extra,
      }),
  };
};

test('đọc lại follower + ngày tạo; Page có cờ thì đọc 2 lần (confirm); tối đa mỗi đợt', async () => {
  const opts = [];
  const t = setup(async (_p, _u, o) => (opts.push(o.confirm), { followers: 0, createdDate: '2026-12-04' }));
  assert.equal(await t.run([item(1, 'flag'), item(2), item(3), item(4)]), WATCH_BATCH);
  assert.deepEqual(opts, [true, false, false]);
  assert.deepEqual(t.sent[0], { fanpageId: 1, recheck: true, followers: 0, pageCreatedDate: '2026-12-04' });
  assert.equal(t.closed.length, 1);
});

test('1 Page lỗi -> Page khác vẫn chạy; không đọc được số -> không gửi follower', async () => {
  let n = 0;
  const t = setup(async () => {
    if (n++ === 0) throw new Error('timeout');
    return { followers: null, createdDate: null };
  });
  assert.equal(await t.run([item(1), item(2)]), 1);
  assert.deepEqual(t.sent, [{ fanpageId: 2, recheck: true }]);
});

test('phiên Facebook hỏng -> dừng cả đợt, vẫn đóng trình duyệt; bấm dừng -> không quét tiếp', async () => {
  const t = setup(async () => {
    throw new NotLoggedInError('out');
  });
  await assert.rejects(t.run([item(1), item(2)]), NotLoggedInError);
  assert.equal(t.closed.length, 1);
  const s = setup(async () => ({ followers: 1, createdDate: null }));
  assert.equal(await s.run([item(1)], { shouldStop: () => true }), 0);
});
