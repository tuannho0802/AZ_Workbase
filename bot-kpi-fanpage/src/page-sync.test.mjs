import assert from 'node:assert/strict';
import { test } from 'node:test';
import { planPageBackfill } from './page-sync.mjs';

const end = '2026-12-06';

test('Page mới chưa có số liệu -> kéo N ngày gần nhất tới mốc chung; Page cũ đủ số liệu -> bỏ qua', () => {
  const r = planPageBackfill({ ids: [1, 2, 9], lastDates: { 1: '2026-12-06', 2: '2026-12-06', 9: null } }, { known: [1, 2], end, days: 3 });
  assert.deepEqual(r.pageIds, [9]);
  assert.deepEqual(r.dates, ['2026-12-04', '2026-12-05', '2026-12-06']);
  assert.deepEqual(r.newIds, [9]);
});

test('Page còn thiếu vài ngày (lỡ quét) -> chỉ kéo từ sau ngày có số liệu gần nhất', () => {
  const r = planPageBackfill({ ids: [1, 2], lastDates: { 1: '2026-12-06', 2: '2026-12-04' } }, { known: [1, 2], end, days: 7 });
  assert.deepEqual(r.pageIds, [2]);
  assert.deepEqual(r.dates, ['2026-12-05', '2026-12-06']);
});

test('đã thử kéo tới mốc này (vd Page không có video) -> không thử lại; mốc mới thì thử lại', () => {
  const info = { ids: [9], lastDates: { 9: null } };
  assert.deepEqual(planPageBackfill(info, { known: [], end, days: 2, attempted: { 9: end } }).pageIds, []);
  assert.deepEqual(planPageBackfill(info, { known: [], end: '2026-12-07', days: 2, attempted: { 9: end } }).dates, ['2026-12-06', '2026-12-07']);
});

test('backend cũ (không có lastDates): chỉ Page có id mới mới được kéo; lần đồng bộ đầu (chưa biết Page nào) không kéo', () => {
  assert.deepEqual(planPageBackfill({ ids: [1, 9] }, { known: [1], end, days: 2 }).pageIds, [9]);
  assert.deepEqual(planPageBackfill({ ids: [1, 9] }, { known: undefined, end, days: 2 }).pageIds, []);
  const r = planPageBackfill({ ids: [1] }, { known: [1, 5], end, days: 2 });
  assert.deepEqual(r.removedIds, [5]);
});
