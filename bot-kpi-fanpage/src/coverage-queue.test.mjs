import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildQueue, describeDates, mergeQueue, nextItem } from './coverage-queue.mjs';
import { dueSlot, nextSlotAt, parseHHMM } from './schedule.mjs';

const cov = {
  anchor: '2026-12-01',
  end: '2026-12-06',
  pages: [
    { id: 2, name: 'B (lỡ 1 ngày)', haveDays: 5, missingDates: ['2026-12-03'] },
    { id: 9, name: 'Page mới', haveDays: 0, missingDates: ['2026-12-06', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05'] },
    { id: 5, name: 'C', haveDays: 3, missingDates: ['2026-12-01', '2026-12-02', '2026-12-03'] },
  ],
};

test('hàng đợi bù từng Page: Page mới trước, rồi Page thiếu nhiều ngày; ngày tính từ mốc cũ nhất', () => {
  const q = buildQueue(cov);
  assert.deepEqual(q.map((x) => x.id), [9, 5, 2]);
  assert.deepEqual(q[0].dates, ['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06']);
  assert.deepEqual(buildQueue(cov, { attempted: { 9: '2026-12-06' } }).map((x) => x.id), [5, 2]);
  assert.deepEqual(buildQueue(cov, { attempted: { 9: '2026-12-06' }, force: true }).map((x) => x.id), [9, 5, 2]);
});

test('người bấm (manual / web) đứng trước tự động; mục lỗi chờ 60 phút; tắt tự bù thì chỉ chạy mục người bấm', () => {
  let q = mergeQueue([], buildQueue(cov));
  q = mergeQueue(q, [{ id: 5, name: 'C', dates: ['2026-12-02'], end: '2026-12-02', source: 'manual' }]);
  assert.deepEqual(q.map((x) => `${x.id}:${x.source}`), ['5:manual', '9:auto', '2:auto']);
  q[0].failAt = 1000;
  assert.equal(nextItem(q, { now: 2000 }).id, 9);
  assert.equal(nextItem(q, { now: 2000, autoEnabled: false }), null);
  assert.equal(nextItem(q, { now: 1000 + 3600_000 }).id, 5);
  assert.equal(describeDates(['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-05']), '01/12 -> 03/12, 05/12');
});

test('lịch 2 lượt sáng / tối theo giờ VN: lỡ giờ chạy bù trong ngày, xong rồi thì sang ngày mai', () => {
  const cfg = { enabled: true, morning: '09:00', evening: '18:00' };
  const at = (h, m = 0) => new Date(Date.UTC(2026, 11, 8, h - 7, m)); // giờ VN ngày 08/12
  assert.equal(parseHHMM('9:05'), 545);
  assert.equal(parseHHMM('25:00'), null);
  assert.equal(dueSlot(at(8, 59), cfg), null);
  assert.equal(dueSlot(at(9, 0), cfg), 'morning');
  assert.equal(dueSlot(at(19), cfg), 'morning'); // máy tắt cả sáng -> tối bật lên vẫn chốt hôm qua trước
  assert.equal(dueSlot(at(19), cfg, { morning: '2026-12-08' }), 'evening');
  assert.equal(dueSlot(at(19), cfg, { morning: '2026-12-08', evening: '2026-12-08' }), null);
  assert.equal(dueSlot(at(19), cfg, { morning: '2026-12-08' }, { evening: at(18, 30).getTime() }), null); // lỗi -> chờ 60'
  assert.equal(dueSlot(at(19), { ...cfg, evening: '' }, { morning: '2026-12-08' }), null);
  assert.equal(dueSlot(at(10), { ...cfg, enabled: false }), null);
  assert.equal(nextSlotAt(at(10), cfg, { morning: '2026-12-08' }).toISOString(), at(18).toISOString());
  assert.equal(nextSlotAt(at(19), cfg, { morning: '2026-12-08', evening: '2026-12-08' }).toISOString(), new Date(at(9).getTime() + 86_400_000).toISOString());
  assert.equal(nextSlotAt(at(8), cfg).toISOString(), at(9).toISOString());
});
