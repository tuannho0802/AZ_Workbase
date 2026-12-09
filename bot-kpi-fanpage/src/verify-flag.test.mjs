import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readVerifiedInfo, sendVerified, VERIFY_ATTEMPTS } from './verify-flag.mjs';

test('đọc ổn định ngay lần đầu -> không thử lại, luôn đọc kiểu confirm (2 lần)', async () => {
  const calls = [];
  const info = await readVerifiedInfo(async (_p, _u, o) => (calls.push(o), { followers: 12, createdDate: '2026-12-04' }), {}, 'u');
  assert.deepEqual(info, { followers: 12, createdDate: '2026-12-04' });
  assert.deepEqual(calls, [{ confirm: true }]);
});

test('lần 1 hai lần đọc lệch (null) -> thử lại; hết lượt vẫn lệch -> followers null', async () => {
  let n = 0;
  const ok = await readVerifiedInfo(async () => (n++ === 0 ? { followers: null, createdDate: '2026-12-04' } : { followers: 0, createdDate: null }), {}, 'u');
  assert.deepEqual(ok, { followers: 0, createdDate: '2026-12-04' });
  n = 0;
  const bad = await readVerifiedInfo(async () => (n++, { followers: null, createdDate: null }), {}, 'u');
  assert.equal(bad.followers, null);
  assert.equal(n, VERIFY_ATTEMPTS);
});

test('lỗi khi đọc (vd đăng xuất) ném ra cho người gọi', async () => {
  await assert.rejects(readVerifiedInfo(async () => { throw new Error('out'); }, {}, 'u'), /out/);
});

test('sendVerified: web xác nhận -> ok; kèm verify + recheck', async () => {
  const sent = [];
  const r = await sendVerified({ sendFollowers: async (b) => (sent.push(b), { verified: true, cleared: true, corrected: 3 }) }, { fanpageId: 5, followers: 0, createdDate: '2026-12-04' });
  assert.equal(r.ok, true);
  assert.match(r.note, /gỡ cờ Nghi ngờ.*sửa 3 mốc/);
  assert.deepEqual(sent, [{ fanpageId: 5, recheck: true, verify: true, followers: 0, pageCreatedDate: '2026-12-04' }]);
});

test('sendVerified: không đọc được số -> vẫn báo web (ghi mốc kiểm tra) nhưng ok = false', async () => {
  const sent = [];
  const r = await sendVerified({ sendFollowers: async (b) => (sent.push(b), { verified: false }) }, { fanpageId: 5, followers: null, createdDate: null });
  assert.equal(r.ok, false);
  assert.match(r.note, /giữ nguyên cờ/);
  assert.equal('followers' in sent[0], false);
});

test('sendVerified: backend cũ (400 / không có verified) hoặc lỗi mạng -> ok = false, không ném lỗi', async () => {
  const old = await sendVerified({ sendFollowers: async () => ({ followers: 'saved' }) }, { fanpageId: 5, followers: 3 });
  assert.equal(old.ok, false);
  const err = await sendVerified({ sendFollowers: async () => { throw new Error('400 verify should not exist'); } }, { fanpageId: 5, followers: 3 });
  assert.equal(err.ok, false);
  assert.match(err.note, /cập nhật backend/);
});
